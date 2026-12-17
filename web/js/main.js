// Entry point: renderer, adaptive quality, camera rig, HUD, picking and level navigation.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  BloomEffect, ChromaticAberrationEffect, DepthOfFieldEffect, Effect, EffectComposer, EffectPass, RenderPass,
  SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { time } from './shaders.js';
import { faceCamera } from './labels.js';
import { Callouts, scoreboard } from './callouts.js';
import { Profiler } from './profiler.js';
import { NO_REFLECT, PORTAL, World } from './world.js';
import { LEVELS, detection, metricsFromCounts } from './levels.js';

const $ = (id) => document.getElementById(id);
const fmt = (x) => Math.round(x).toLocaleString('es-MX');
const PAPER_ALPHA_INDEX = 20;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// no-cache: revalidate with the server, so an updated scene.json is never mixed with an older cached copy
const data = await fetch('data/scene.json', { cache: 'no-cache' }).then((r) => r.json());
data._tfidf = detection(data, 'tfidf_l2', PAPER_ALPHA_INDEX);

// ------------------------------------------------------------------ renderer and post-processing
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
renderer.toneMapping = THREE.NoToneMapping;   // tone mapping runs in the effect chain

const scene = new THREE.Scene();
scene.background = new THREE.Color('#03060c');
scene.fog = new THREE.FogExp2('#03060c', 0.0095);

// near = 0.5 (not 0.1): five times more depth precision, so stacked layers no longer flicker at a distance.
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 1500);

// Cinematic chain (pmndrs/postprocessing): ambient occlusion -> depth of field (only while focusing a
// sphere) -> mipmap bloom, vignette and PBR Neutral tone mapping -> chromatic aberration -> SMAA.
const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
composer.addPass(new RenderPass(scene, camera));
const ao = new N8AOPostPass(scene, camera, 1, 1);
Object.assign(ao.configuration, { aoRadius: 1.6, distanceFalloff: 1, intensity: 2.4, halfRes: true, gammaCorrection: false });
ao.setQualityMode('Medium');
composer.addPass(ao);
const dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 20, worldFocusRange: 10, bokehScale: 0, resolutionScale: 0.5 });
const dofPass = new EffectPass(camera, dof);
dofPass.enabled = false;
composer.addPass(dofPass);
// 6 mip levels instead of 8: measured ~0.8 ms less per frame at 2160 × 1350 with a glow that is still wide.
// Threshold above the brightness of text and panels: neon, LEDs and glass rims glow; labels stay sharp.
/** Defence in depth: any NaN or infinite pixel becomes black before the bloom, which would otherwise blur a single
 *  bad pixel over the whole frame (the periodic one-frame black flash on the cover). */
class SanitizeEffect extends Effect {
  constructor() {
    super('SanitizeEffect', `void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
      outputColor = (any(isnan(inputColor)) || any(isinf(inputColor))) ? vec4(0.0, 0.0, 0.0, 1.0) : inputColor;
    }`);
  }
}
composer.addPass(new EffectPass(camera, new SanitizeEffect()));
const bloom = new BloomEffect({ mipmapBlur: true, levels: 6, luminanceThreshold: 0.9, luminanceSmoothing: 0.08, intensity: 1.7, radius: 0.75 });
// No film grain: it changes every pixel every frame and doubled the measured per-pixel flicker (4.5 vs 1.9 / 255).
composer.addPass(new EffectPass(camera, bloom, new VignetteEffect({ offset: 0.35, darkness: 0.4 }),
  // Khronos PBR Neutral: colours up to the highlights pass unchanged, so text and annotations keep their exact
  // brightness; ACES darkened every mid-tone, titles included.
  new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL })));
const chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0006, 0.0006), radialModulation: true, modulationOffset: 0.25 });
composer.addPass(new EffectPass(camera, chroma));
composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));

const world = new World(scene, data, renderer);
camera.layers.enable(NO_REFLECT);
world.mirror.getReflectionCamera(camera).layers.set(0);   // particles, beams and text stay out of the reflection
const callouts = new Callouts(scene);
let board = null;
const controls = new OrbitControls(camera, canvas);
controls.enabled = false;
controls.enableDamping = true;

// Adaptive resolution: frame times decide the pixel ratio. Throttled frames (hidden tab) are ignored.
const quality = { ratio: Math.min(window.devicePixelRatio, 1.5), max: Math.min(window.devicePixelRatio, 2), min: 0.6, samples: [], ao: true };
function applyQuality() {
  renderer.setPixelRatio(quality.ratio);
  resize();
}
function trackFrame(dt) {
  if (dt > 0.1 || document.hidden) return;
  quality.samples.push(dt);
  if (quality.samples.length < 90) return;
  const avg = quality.samples.reduce((a, b) => a + b, 0) / quality.samples.length;
  quality.samples.length = 0;
  quality.fps = 1 / avg;
  // Every change reallocates the render targets and shows as a flash, so change rarely and only on evidence:
  // three slow windows in a row to go down, five fast ones to go up, never twice within 8 s, at most 2 raises.
  const now = performance.now();
  quality.slow = avg > 1 / 45 ? (quality.slow ?? 0) + 1 : 0;
  quality.fast = avg < 1 / 58 ? (quality.fast ?? 0) + 1 : 0;
  if (now - (quality.changedAt ?? 0) < 8000) return;
  if (quality.slow < 3 && (quality.fast < 5 || (quality.raises ?? 0) >= 2)) return;
  quality.changedAt = now;
  if (quality.fast >= 5) quality.raises = (quality.raises ?? 0) + 1;
  quality.slow = 0; quality.fast = 0;
  if (avg > 1 / 45 && quality.ratio <= quality.min && quality.ao) { quality.ao = false; }   // last resort: drop AO
  else if (avg > 1 / 45 && quality.ratio > quality.min) { quality.ratio = Math.max(quality.min, quality.ratio - 0.25); applyQuality(); }
  else if (avg < 1 / 58 && quality.ratio < quality.max) { quality.ratio = Math.min(quality.max, quality.ratio + 0.25); applyQuality(); }
}

// ------------------------------------------------------------------ camera rig
const rig = { curve: null, fromTarget: new THREE.Vector3(), toTarget: new THREE.Vector3(), t: 1, dur: 2, sway: 0, crossing: false };
const target = new THREE.Vector3();
const inGalaxy = (p) => p.z < PORTAL.z - 5;

function flyTo(pos, look, { instant = false, dur } = {}) {
  const start = camera.position.clone();
  const pts = [start];
  rig.crossing = inGalaxy(start) !== inGalaxy(pos);
  if (rig.crossing) {   // dive through the portal on the way in or out
    const dir = inGalaxy(pos) ? -1 : 1;
    pts.push(PORTAL.clone().add(new THREE.Vector3(0, 0, -dir * 14)), PORTAL.clone(), PORTAL.clone().add(new THREE.Vector3(0, 0, dir * 26)));
  }
  pts.push(pos.clone());
  rig.curve = new THREE.CatmullRomCurve3(pts);
  rig.fromTarget.copy(target);
  rig.toTarget.copy(look);
  rig.dur = dur ?? (rig.crossing ? 3.8 : 2.0);
  rig.t = instant || reducedMotion ? 1 : 0;
  if (rig.t === 1) { camera.position.copy(pos); target.copy(look); }
}

const UP = new THREE.Vector3(0, 1, 0), tmpOff = new THREE.Vector3(), tmpAhead = new THREE.Vector3();
let lastFov = 0;
function updateRig(dt) {
  let warp = 0;
  if (controls.enabled) { controls.update(); }
  else if (rig.t < 1) {
    rig.t = Math.min(1, rig.t + dt / rig.dur);
    const k = rig.t < 0.5 ? 2 * rig.t * rig.t : 1 - Math.pow(-2 * rig.t + 2, 2) / 2;
    rig.curve.getPoint(k, camera.position);
    if (rig.crossing) {   // look ahead along the path while diving
      const ahead = rig.curve.getPoint(Math.min(1, k + 0.08), tmpAhead);
      target.lerpVectors(ahead, rig.toTarget, Math.max(0, (k - 0.62) / 0.38));
      warp = Math.sin(Math.PI * k);
    } else {
      target.lerpVectors(rig.fromTarget, rig.toTarget, k);
    }
    camera.lookAt(target);
  } else {
    rig.sway += dt;   // slow drift so the scene never looks frozen
    const end = rig.curve ? rig.curve.points.at(-1) : camera.position;
    const off = tmpOff.copy(end).sub(rig.toTarget);
    // The drift is bounded in distance, not in angle: with a far target a fixed angle swung the camera several
    // units sideways, through the cabinets and ducts (the sudden flashes in the data center).
    const maxAngle = Math.min(0.12, 1.5 / Math.max(off.length(), 1));
    off.applyAxisAngle(UP, Math.sin(rig.sway * 0.12) * (reducedMotion ? 0 : maxAngle));
    camera.position.copy(rig.toTarget).add(off);
    target.copy(rig.toTarget);
    camera.lookAt(target);
  }
  // Draw only the side of the portal the camera is on (both while diving): fewer draw calls, no leaks.
  const diving = rig.t < 1 && rig.crossing;
  const there = inGalaxy(camera.position);
  world.galaxy.visible = there || diving || controls.enabled;
  world.room.visible = !there || diving || controls.enabled;
  // Ambient occlusion only where it shows: the room has contact between surfaces; floating spheres barely do
  // (measured ~1 ms per frame saved in the galaxy).
  ao.enabled = quality.ao && world.room.visible;
  // Portal dive: field-of-view kick, chromatic aberration and warp streaks.
  camera.fov = 50 + 26 * warp;
  if (camera.fov !== lastFov) { lastFov = camera.fov; camera.updateProjectionMatrix(); }   // only when it changes
  world.mirrorEveryFrame = true;   // a 30 Hz reflection shimmers while the camera drifts: stability first
  const ab = 0.0006 + 0.012 * warp;
  chroma.offset.set(ab, ab);
  world.warpMat.uniforms.uOpacity.value = warp;
  world.portalMat.uniforms.uBoost.value = warp;
}

// Keep the content clear of the side panel by shifting the projection centre.
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h, false);
  world.setResolution(w * quality.ratio, h * quality.ratio);
  camera.aspect = w / h;
  const panelVisible = !$('panel').classList.contains('hidden') && !document.body.classList.contains('nohud');
  const shift = panelVisible && w > 900 ? Math.min(0.42 * w, 470) * 0.5 : 0;
  camera.setViewOffset(w, h, -shift, 0, w, h);
  camera.updateProjectionMatrix();
  world.rainMat.uniforms.uScale.value = h / 900;
}
window.addEventListener('resize', resize);

// ------------------------------------------------------------------ animated numbers
function tweenNumber(el, to, { decimals = 0, ms = 900 } = {}) {
  cancelAnimationFrame(el._raf);   // a new target replaces the running tween instead of racing it
  const from = +(el.dataset.v ?? 0);
  el.dataset.v = to;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    const v = from + (to - from) * e;
    el.textContent = decimals ? v.toFixed(decimals) : fmt(v);
    if (k < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}
function animateCounters(root = document) {
  root.querySelectorAll('[data-count]').forEach((el) => tweenNumber(el, +el.dataset.count, { ms: 2200 }));
}

// ------------------------------------------------------------------ HUD extras
const STAT_KEYS = [['tp', 'detectadas', 'good', 0], ['fp', 'falsas alarmas', 'bad', 0], ['f', 'medida F', 'cyan', 3],
  ['precision', 'precisión', '', 3], ['recall', 'exhaustividad', '', 3], ['k', 'componentes k', '', 0]];
const statsShell = () => `<div class="stats six">${STAT_KEYS.map(([k, l, c]) =>
  `<div class="stat ${c}"><span class="v" data-key="${k}">0</span><span class="l">${l}</span></div>`).join('')}</div>`;

const LEGEND = `<div class="legend">
  <span style="--c:#ffc247">anomalía detectada</span><span style="--c:#ff5cf0">falsa alarma</span>
  <span style="--c:#ff8a3d">anomalía no detectada</span><span style="--c:#1b6a80">normal, sin alarma</span></div>`;

// ---- interactive controls: every number below is recomputed from scene.json on each change
const AXIS_NAMES = ['X', 'Z', 'Y'];
const kSliderHtml = () => `<div class="slider k"><label><span>k = <b id="k-v"></b> componentes · varianza retenida <b id="kvar-v"></b></span></label>
  <input id="kslider" type="range" min="1" max="8" step="1" value="${world.currentK()}" aria-label="Componentes del subespacio normal">
  <div class="ticks"><span>1</span><span class="paper-tick" id="k-default"></span><span>8</span></div></div>`;
const alphaSliderHtml = () => `<div class="slider"><label><span>α = <b id="alpha-v"></b></span><span>techo Q = <b id="q-v"></b></span></label>
  <input id="alpha" type="range" min="0" max="${data.alphas.length - 1}" step="1" value="${world.alphaIndex}" aria-label="Nivel de significancia">
  <div class="ticks"><span>10⁻⁵</span><span class="paper-tick">α del artículo · 0.001</span><span>10⁻¹</span></div></div>`;

const extras = {
  explore() {
    const opts = data.events.map((e) => `<option value="${e}">${e}${data.event_labels[e] ? ` · ${data.event_labels[e].slice(0, 42)}` : ''}</option>`).join('');
    return `<div class="ctl"><label for="ev-pick">Resaltar las huellas que contienen el mensaje</label>
      <select id="ev-pick"><option value="">— todas las huellas —</option>${opts}</select></div>
      <div class="seg3" id="ev-kind"><button data-k="all" class="on">Todas</button><button data-k="normal">Normales</button><button data-k="anom">Anómalas</button></div>
      <div class="stats" id="ev-live">
        <div class="stat cyan"><span class="v" data-key="fp">0</span><span class="l">huellas</span></div>
        <div class="stat"><span class="v" data-key="blocks">0</span><span class="l">bloques</span></div>
        <div class="stat bad"><span class="v" data-key="share">0</span><span class="l">% anómalos</span></div></div>`;
  },
  variance() {
    const vc = data.variants.tfidf_l2.var_cum;
    const kT = data.variants.tfidf_l2.k, kR = data.variants.raw29.k;
    const bars = vc.slice(0, 7).map((c, i) => `
      <div class="vbar ${i < kT ? 'in' : ''}"><span class="name">CP${i + 1}</span>
        <span class="track"><span class="fill" data-w="${(100 * c).toFixed(1)}" style="--d:${i * 0.18}s"></span><span class="line95"></span></span>
        <span class="val">${(100 * c).toFixed(1)} %</span></div>`).join('');
    const sel = (axis, k) => `<label>${AXIS_NAMES[k]}<select data-axis="${k}">${[0, 1, 2, 3, 4].map((c) =>
      `<option value="${c}" ${world.axisPick[k] === c ? 'selected' : ''}>CP${c + 1} · ${(100 * data.pc_var[c]).toFixed(1)} %</option>`).join('')}</select></label>`;
    return `<div class="board"><h3>Varianza acumulada · línea roja: 95 %</h3>${bars}</div>
      <p class="note">TF-IDF + L2 llega al 95 % con k = ${kT}; con conteos crudos, con k = ${kR}, como la Tabla 5 del artículo.</p>
      <div class="ctl axes"><label>Elegir qué componentes van en cada eje</label><div class="axis-pick">${[0, 1, 2].map((k) => sel(AXIS_NAMES[k], k)).join('')}</div></div>`;
  },
  kExplore() {
    return `${kSliderHtml()}<p class="note">Con el umbral del artículo (α = 0.001):</p><div id="live">${statsShell()}</div>`;
  },
  alpha() {
    return `${alphaSliderHtml()}${kSliderHtml()}<div id="live">${statsShell()}</div>${LEGEND}`;
  },
  mystery() {
    const cells = data.events.map((e) => `<div class="${e === 'E2' ? 'e2' : ''}" title="${data.event_labels[e] ?? e}">${e}</div>`).join('');
    const label = data.event_labels.E2 ? ` («${data.event_labels.E2.trim()}»)` : '';
    return `<div class="columns" id="cols">${cells}</div>
      <div class="choices">
        <button data-v="raw29" class="on"><kbd>1</kbd> 29 columnas · k = ${data.variants.raw29.k}</button>
        <button data-v="raw28"><kbd>2</kbd> Quitar E2 · k = ${data.variants.raw28.k}</button>
        <button data-v="raw29_k5"><kbd>3</kbd> 29 columnas · k = ${data.variants.raw29_k5.k}</button>
      </div>
      ${kSliderHtml()}${alphaSliderHtml()}
      <div id="live">${statsShell()}</div>
      <div class="board compact"><h3>Artículo · conteos crudos</h3>
        <div class="row"><span>detectadas / falsas alarmas</span><span>${fmt(data.paper.raw[0])} / ${fmt(data.paper.raw[1])}</span></div></div>
      <p class="note">E2${label} registra las verificaciones periódicas del escáner de bloques, un proceso ajeno a la escritura.</p>
      ${LEGEND}`;
  },
  results() {
    const t = data._tfidf;
    const raw29 = detection(data, 'raw29', PAPER_ALPHA_INDEX), raw28 = detection(data, 'raw28', PAPER_ALPHA_INDEX);
    const pT = metricsFromCounts(data.paper.tfidf[0], data.paper.tfidf[1], data.paper.actual);
    const near = (a, b, tol) => (Math.abs(a - b) <= tol ? 'ok' : 'off');
    const rows = [
      ['Componentes k (conteos)', data.paper.k_counts, data.variants.raw29.k, 'ok'],
      ['TF-IDF: detectadas', fmt(data.paper.tfidf[0]), fmt(t.tp), 'ok'],
      ['TF-IDF: falsas alarmas', fmt(data.paper.tfidf[1]), fmt(t.fp), 'ok'],
      ['TF-IDF: medida F', pT.f.toFixed(3), t.f.toFixed(3), near(t.f, pT.f, 0.002)],
      ['Conteos, 29 col.: detectadas / FA', `${fmt(data.paper.raw[0])} / ${fmt(data.paper.raw[1])}`, `${fmt(raw29.tp)} / ${fmt(raw29.fp)}`, 'off'],
      ['Conteos sin E2: detectadas / FA', `${fmt(data.paper.raw[0])} / ${fmt(data.paper.raw[1])}`, `${fmt(raw28.tp)} / ${fmt(raw28.fp)}`, 'ok'],
      ['He et al. (2016): P / R / F', data.he2016.paper.join(' / '), data.he2016.replication.join(' / '), 'ok'],
    ];
    return `<table class="compare"><tr><th></th><th>Artículo</th><th>Réplica</th></tr>
      ${rows.map(([a, b, c, cls], i) => `<tr style="--i:${i}"><td>${a}</td><td>${b}</td><td class="${cls}">${c}</td></tr>`).join('')}</table>`;
  },
};

/** One update per animation frame however fast the control fires. */
function onInput(el, fn, event = 'input') {
  let pending = null;
  el.addEventListener(event, (e) => {
    if (pending === null) requestAnimationFrame(() => { fn(pending); pending = null; });
    pending = e.target.value;
  });
}

let calloutTimer = 0;
/** Annotations follow the values: recomputed once the audience stops moving a control. */
function recallouts(delay = 0.4) {
  clearTimeout(calloutTimer);
  callouts.set([]);
  calloutTimer = setTimeout(() => { const L = LEVELS[level]; if (L.callouts) callouts.set(L.callouts(data, world), delay); }, 650);
}

function refreshK() {
  if (!$('kslider')) return;
  const k = world.currentK(), v = data.variants[world.variant];
  $('kslider').value = k;
  $('kslider').disabled = !world.canChooseK();
  $('k-v').textContent = k;
  $('kvar-v').textContent = `${(100 * v.var_cum[k - 1]).toFixed(1)} %`;
  $('k-default').textContent = `regla del 95 %: k = ${v.k}`;
}

function refreshExplore() {
  const pick = $('ev-pick').value, kind = document.querySelector('#ev-kind .on').dataset.k;
  const j = pick ? data.events.indexOf(pick) : -1;
  const { n, anomalous, counts } = data.vectors;
  const match = (i) => (j < 0 || counts[i][j] > 0)
    && (kind === 'all' || (kind === 'anom') === (anomalous[i] / n[i] >= 0.5));
  world.setHighlight(j < 0 && kind === 'all' ? null : match);
  let fps = 0, blocks = 0, anom = 0;
  for (let i = 0; i < n.length; i++) if (match(i)) { fps++; blocks += n[i]; anom += anomalous[i]; }
  const set = (key, v, dec = 0) => tweenNumber(document.querySelector(`#ev-live [data-key="${key}"]`), v, { decimals: dec, ms: 500 });
  set('fp', fps); set('blocks', blocks); set('share', blocks ? (100 * anom) / blocks : 0, 1);
  callouts.set([]);   // the guided annotations step aside while the audience explores
}

function wireExtra(name) {
  if (name === 'variance') {
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll('.fill').forEach((b) => { b.style.width = `${b.dataset.w}%`; })));
    document.querySelectorAll('[data-axis]').forEach((sel) => sel.addEventListener('change', () => {
      const k = +sel.dataset.axis, c = +sel.value, pick = [...world.axisPick];
      const other = pick.indexOf(c);
      if (other >= 0 && other !== k) pick[other] = pick[k];   // keep the three axes distinct: swap
      pick[k] = c;
      document.querySelectorAll('[data-axis]').forEach((s2) => { s2.value = pick[+s2.dataset.axis]; });
      world.setAxes(pick);
      recallouts(1.6);
    }));
  }
  if (name === 'explore') {
    $('ev-pick').addEventListener('change', refreshExplore);
    document.querySelectorAll('#ev-kind button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('#ev-kind button').forEach((x) => x.classList.toggle('on', x === b));
      refreshExplore();
    }));
    refreshExplore();
  }
  if ($('alpha')) onInput($('alpha'), (v) => { world.setAlpha(+v); refreshLive(); recallouts(); });
  if ($('kslider')) onInput($('kslider'), (v) => { world.setK(+v); refreshK(); refreshLive(); syncChoices(); recallouts(1.8); });
  refreshK();
  if ($('live')) refreshLive();
  if (name === 'mystery') document.querySelectorAll('.choices button').forEach((b) => b.addEventListener('click', () => chooseVariant(b.dataset.v)));
}

/** The three preset buttons of level 7 stay in sync with the sliders. */
function syncChoices() {
  const k = world.currentK();
  document.querySelectorAll('.choices button').forEach((b) => {
    const on = b.dataset.v === 'raw29_k5' ? world.variant === 'raw29' && k === 5 : b.dataset.v === world.variant && k === data.variants[b.dataset.v].k;
    b.classList.toggle('on', on);
  });
}

function chooseVariant(v) {
  if (v === 'raw29_k5') { world.setVariant('raw29'); world.setK(5); } else world.setVariant(v);
  document.querySelectorAll('#cols .e2').forEach((c) => c.classList.toggle('gone', world.variant === 'raw28'));
  world.ejectE2(world.variant === 'raw28');
  syncChoices();
  refreshK();
  refreshLive();
  recallouts(1.8);
}

function refreshLive() {
  if (!$('live')) return;
  const s = detection(data, world.variant, world.alphaIndex, world.currentK());
  for (const [k, , , dec] of STAT_KEYS) {
    const el = document.querySelector(`#live [data-key="${k}"]`);
    if (el) tweenNumber(el, s[k], { decimals: dec, ms: 650 });
  }
  if ($('alpha-v')) {
    const a = data.alphas[world.alphaIndex];
    const [m, e] = a.toExponential(1).split('e');
    $('alpha-v').innerHTML = `${m}·10<sup>${+e}</sup>`;
    $('q-v').textContent = s.q.toPrecision(3);
  }
}

// ------------------------------------------------------------------ timeline and timer
const timeline = $('timeline');
LEVELS.forEach((L, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.innerHTML = `<span class="seg"></span><span class="lab">${L.short}</span>`;
  b.title = `${i} · ${L.section}`;
  b.addEventListener('click', () => go(i));
  timeline.appendChild(b);
});
const timer = { start: null };
setInterval(() => {
  if (timer.start === null) return;
  const s = Math.floor((performance.now() - timer.start) / 1000);
  $('timer').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  $('timer').classList.toggle('late', s > 15 * 60);
}, 500);

// ------------------------------------------------------------------ levels
let level = -1;

/** Futuristic title reveal: random glyphs resolve into the text from left to right. */
const GLYPHS = '01<>/\\|=+*#ΣλΔ░▒';
function scramble(el, textValue, ms = 650) {
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms), n = Math.floor(textValue.length * k);
    el.textContent = textValue.slice(0, n) + [...textValue.slice(n)].map((ch) => (ch === ' ' ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join('');
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function go(i) {
  i = Math.max(0, Math.min(LEVELS.length - 1, i));
  if (i === level) return;
  const prev = level;
  level = i;
  if (i > 0 && timer.start === null) timer.start = performance.now();
  const L = LEVELS[i];
  deselect(false);
  $('section').textContent = L.section;
  $('level-count').textContent = `${String(i).padStart(2, '0')} / ${String(LEVELS.length - 1).padStart(2, '0')}`;
  $('title-card').hidden = !L.titleCard;
  const panel = $('panel');
  panel.classList.toggle('hidden', !!L.titleCard);
  $('level-title').textContent = L.title ?? '';
  $('level-body').innerHTML = L.body ? L.body(data) : '';
  $('level-extra').innerHTML = L.extra ? extras[L.extra]() : '';
  panel.classList.remove('enter'); void panel.offsetWidth; panel.classList.add('enter');
  [...panel.querySelectorAll('#level-body > *, #level-extra > *')].forEach((el, k) => el.style.setProperty('--i', k));
  [...timeline.children].forEach((d, k) => { d.classList.toggle('on', k === i); d.classList.toggle('done', k < i); });
  document.body.dataset.level = i;

  world.setRoom(L.room ?? { rain: 0.05 });
  const G = L.galaxy;
  clearTimeout(calloutTimer);
  if (G) {
    // explorations do not leak into the next level: default k, all footprints, default axes
    world.kOverride = null;
    if (world.highlight) world.setHighlight(null);
    if (L.extra !== 'variance' && world.axisPick.join() !== '0,1,2') world.setAxes([0, 1, 2]);
    world.show({ towers: !!G.towers || !!G.towersFade, towersFade: !!G.towersFade, axes: !!G.axes, floor: !!G.floor,
      threads: !!G.threads, ceiling: !!G.ceiling, strip: !!G.strip, points: G.points !== false });
    if (G.variant && G.variant !== world.variant) world.setVariant(G.variant);
    world.setAlpha(PAPER_ALPHA_INDEX);
    world.setColoring(G.coloring ?? 'anomaly');
    if (G.layout !== world.layout || G.layout === 'residual') world.setLayout(G.layout);
    if (!LEVELS[prev]?.galaxy) world.burst(prev < 0 ? 2.6 : 3.2);   // arriving from the room: burst out of the centre
  }
  world.ejectE2(false);
  if (board) { world.galaxy.remove(board); board = null; }
  if (G?.scoreboard) {
    const t = data._tfidf, r29 = detection(data, 'raw29', PAPER_ALPHA_INDEX), r28 = detection(data, 'raw28', PAPER_ALPHA_INDEX);
    const row = (name, paper, repl) => ({ name, paper, repl, paperLabel: fmt(paper), replLabel: fmt(repl), match: Math.abs(repl - paper) / paper < 0.02 });
    board = scoreboard([
      row('TF-IDF · detectadas', data.paper.tfidf[0], t.tp), row('TF-IDF · falsas alarmas', data.paper.tfidf[1], t.fp),
      row('Conteos, 29 col. · detectadas', data.paper.raw[0], r29.tp), row('Conteos sin E2 · detectadas', data.paper.raw[0], r28.tp),
      row('Conteos sin E2 · falsas alarmas', data.paper.raw[1], r28.fp),
    ]);
    board.position.set(7, 0, 16);
    world.galaxy.add(board);
  }
  if (L.extra) wireExtra(L.extra);
  animateCounters(panel);
  resize();
  if (!controls.enabled) flyTo(L.camera.pos, L.camera.target, { dur: prev < 0 ? 3.2 : undefined });
  else controls.target.copy(L.camera.target);
  const settle = Math.max(rig.t < 1 ? rig.dur : 0, world.morph < 1 ? 2.2 * (1 - world.morph) : 0);
  callouts.set(L.callouts ? L.callouts(data, world) : [], settle + 0.3);
  scramble($('level-title'), L.title ?? '');
  scramble($('section'), L.section);
}

// ------------------------------------------------------------------ hover, selection and focus
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let pointer = null, hoverFrame = 0, hovered = -1, pointerMoved = false;
const galaxyActive = () => !!LEVELS[level]?.galaxy && rig.t >= 1;

canvas.addEventListener('pointermove', (e) => { pointer = { x: e.clientX, y: e.clientY }; pointerMoved = true; });
canvas.addEventListener('pointerleave', () => { pointer = null; });

function pickAt(x, y) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  return world.pick(ray.ray);
}

function updateHover() {
  if (!pointer || !galaxyActive()) {
    if (hovered !== -1) { hovered = -1; world.setHover(-1); $('tooltip').hidden = true; }
    return;
  }
  // Pick only when the pointer moved (or, slowly, while the camera drifts): no work while nothing changes.
  if (!pointerMoved && ++hoverFrame % 12) return;
  pointerMoved = false;
  const i = pickAt(pointer.x, pointer.y);
  if (i !== hovered) { hovered = i; world.setHover(i); }
  const tip = $('tooltip');
  if (i < 0) { tip.hidden = true; canvas.style.cursor = ''; return; }
  canvas.style.cursor = 'pointer';
  const { n, anomalous } = data.vectors;
  const spe = data.variants[world.variant].spe[i];
  tip.innerHTML = `<b>${fmt(n[i])}</b> bloque${n[i] === 1 ? '' : 's'} · <span class="${anomalous[i] ? 'bad' : ''}">${fmt(anomalous[i])} anómalos</span><br>
    <span class="muted">SPE ${spe.toPrecision(3)} · clic para ver la huella</span>`;
  tip.hidden = false;
  const tx = Math.min(pointer.x + 16, innerWidth - tip.offsetWidth - 12), ty = Math.min(pointer.y + 14, innerHeight - tip.offsetHeight - 70);
  tip.style.transform = `translate(${tx}px, ${ty}px)`;
}

function inspectorHtml(i) {
  const { n, anomalous, counts } = data.vectors;
  const vv = data.variants[world.variant];
  const spe = vv.spe[i], q = world.threshold();
  const maxC = Math.max(...counts[i], 1);
  const bars = counts[i].map((c, j) => `<span class="b ${c ? '' : 'z'}" style="--h:${(c / maxC) * 100}%" title="${data.events[j]} ×${c} · ${data.event_labels[data.events[j]] ?? ''}"></span>`).join('');
  const lo = Math.log10(Math.max(Math.min(...vv.spe), 1e-7)), hi = Math.log10(Math.max(...vv.spe));
  const pos = (x) => (100 * (Math.log10(Math.max(x, 1e-7)) - lo)) / (hi - lo);
  const ev = counts[i].map((c, j) => [c, data.events[j]]).filter(([c]) => c > 0).sort((a, b) => b[0] - a[0]).slice(0, 6);
  const share = (100 * n[i]) / data.totals.blocks;
  return `<button class="close" id="close-insp" type="button" aria-label="Cerrar">✕</button>
    <p class="kicker">Huella ${i + 1} de ${data.totals.distinct_vectors}</p>
    <h3>${fmt(n[i])} bloque${n[i] === 1 ? '' : 's'} <span class="muted">(${share < 0.01 ? '< 0.01' : share.toFixed(2)} %)</span></h3>
    <p>${anomalous[i] ? `<span class="bad">${fmt(anomalous[i])} anómalos</span>` : 'ningún bloque anómalo'}</p>
    <div class="fingerprint">${bars}</div>
    <div class="axis"><span>E1</span><span>E29</span></div>
    <div class="gauge"><span class="g-q" style="left:${pos(q)}%"></span><span class="g-v ${spe > q ? 'over' : ''}" style="left:${pos(spe)}%"></span></div>
    <div class="axis"><span>SPE ${spe.toPrecision(3)}</span><span>${spe > q ? 'por encima' : 'por debajo'} de Q = ${q.toPrecision(3)}</span></div>
    <ul>${ev.map(([c, e]) => `<li><b>${e}</b> ×${c} ${data.event_labels[e] ? `<span>${data.event_labels[e]}</span>` : ''}</li>`).join('')}</ul>
    <p class="note">Esc o clic en el vacío para volver.</p>`;
}

const focus = { on: false, scale: 0 };
function select(i) {
  focus.on = true;
  dofPass.enabled = true;
  dof.target = world.positionOf(i);
  world.setSelected(i);
  world.sphereMat.uniforms.uDim.value = 1;
  $('inspector').innerHTML = inspectorHtml(i);
  $('inspector').hidden = false;
  $('close-insp').addEventListener('click', () => deselect());
  const p = world.positionOf(i);
  const dir = camera.position.clone().sub(p).setY(0).normalize();
  const dist = 16 + world.scale[i] * 10;
  flyTo(p.clone().add(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, dist * 0.7, 0)), p, { dur: 1.4 });
}

function deselect(fly = true) {
  if (world.selected < 0) return;
  focus.on = false;
  world.setSelected(-1);
  world.sphereMat.uniforms.uDim.value = 0;
  $('inspector').hidden = true;
  if (fly && !controls.enabled) flyTo(LEVELS[level].camera.pos, LEVELS[level].camera.target, { dur: 1.4 });
}

canvas.addEventListener('click', (e) => {
  if (!LEVELS[level]?.galaxy) return;
  const i = pickAt(e.clientX, e.clientY);
  if (i >= 0) select(i); else deselect();
});

// ------------------------------------------------------------------ input
function toggleFree() {
  controls.enabled = !controls.enabled;
  document.body.classList.toggle('free', controls.enabled);
  $('mode').textContent = controls.enabled ? 'exploración libre · F para volver' : '';
  if (controls.enabled) controls.target.copy(target);
  else flyTo(LEVELS[level].camera.pos, LEVELS[level].camera.target);
}

window.addEventListener('keydown', (e) => {
  if (!started) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); begin(); } return; }
  // A focused control (slider, dropdown) keeps its own keys; the presenter's clicker (PageDown / PageUp) always
  // changes level, and Escape releases the control so the arrows go back to the presentation.
  if (['INPUT', 'SELECT'].includes(e.target.tagName)) {
    if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); e.target.blur(); go(level + (e.key === 'PageDown' ? 1 : -1)); }
    else if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (['ArrowRight', ' ', 'PageDown'].includes(e.key)) { e.preventDefault(); go(level + 1); }
  else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(level - 1); }
  else if (e.key === 'Escape') deselect();
  else if (e.key === 'f' || e.key === 'F') toggleFree();
  else if (e.key === 'h' || e.key === 'H') { document.body.classList.toggle('nohud'); resize(); }
  else if (e.key === 't' || e.key === 'T') { timer.start = performance.now(); }
  else if (LEVELS[level]?.extra === 'mystery' && ['1', '2', '3'].includes(e.key)) chooseVariant(['raw29', 'raw28', 'raw29_k5'][+e.key - 1]);
  else if (/^[0-9]$/.test(e.key)) go(+e.key);
});
$('next').addEventListener('click', () => go(level + 1));
$('prev').addEventListener('click', () => go(level - 1));
$('source').textContent = `datos: Loghub HDFS_v1 · cifras: ${data.generated_by} @ ${data.commit}`;

// ------------------------------------------------------------------ start
let started = false;
const startLevel = +(new URLSearchParams(location.search).get('n') ?? 0);

// Warm-up: compile every program (room, galaxy, post-processing, annotations, scoreboard) and upload every texture
// while the start screen is showing, so no level stutters the first time it appears.
async function warmUp() {
  world.showAllForWarmUp(true);
  const probe = scoreboard([{ name: '·', paper: 1, repl: 1, paperLabel: '1', replLabel: '1', match: true }]);
  world.galaxy.add(probe);
  callouts.set([{ anchor: new THREE.Vector3(0, 0, -60), title: '·', body: '·' }], 0);
  callouts.update(1, camera);
  dofPass.enabled = true;
  try { await renderer.compileAsync(scene, camera); } catch { /* compileAsync is an optimisation, not a requirement */ }
  composer.render(0.016);
  dofPass.enabled = false;
  callouts.clear();
  world.galaxy.remove(probe);
  world.showAllForWarmUp(false);
}

function begin() {
  if (started || !ready) return;
  started = true;
  $('start').classList.add('gone');
  document.documentElement.requestFullscreen?.().catch(() => {});
  $('hud').hidden = false;
  go(startLevel);
}

applyQuality();
// Opening shot: high above the room, waiting for the presenter.
camera.position.set(0, 90, 150);
target.set(0, 0, -30);
camera.lookAt(target);
rig.toTarget.copy(target);
rig.curve = new THREE.CatmullRomCurve3([camera.position.clone(), camera.position.clone()]);
$('start-btn').addEventListener('click', begin);
$('start').classList.add('ready');
let ready = false;
const btnLabel = $('start-btn').querySelector('span');
btnLabel.textContent = 'Preparando la escena…';
warmUp().finally(() => {
  ready = true;
  btnLabel.textContent = 'Iniciar presentación';
  if (new URLSearchParams(location.search).has('n')) begin();   // deep link skips the start screen
});

const clock = new THREE.Clock();
const prof = new Profiler(renderer, new URLSearchParams(location.search).has('profile'));
function tick(dt) {
  prof.frameStart();
  time.value += dt;
  prof.begin('world'); world.update(dt); prof.end('world');
  prof.begin('rig'); updateRig(dt); prof.end('rig');
  prof.begin('hover'); updateHover(); prof.end('hover');
  focus.scale += ((focus.on ? 3.2 : 0) - focus.scale) * Math.min(1, dt * 3);
  dof.bokehScale = focus.scale;
  if (!focus.on && focus.scale < 0.02) dofPass.enabled = false;
  prof.begin('labels'); faceCamera(camera); callouts.update(dt, camera); board?.userData.update(dt, camera); prof.end('labels');
  prof.begin('render'); composer.render(dt); prof.end('render');
  prof.frameEnd();
}
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.25);   // real time, so transitions end on schedule even at low frame rates
  tick(dt);
  trackFrame(dt);
});

window.__presentation = { go, world, data, camera, quality, renderer, composer, ao, dof, callouts, prof, tick, bloom };   // handy for debugging
