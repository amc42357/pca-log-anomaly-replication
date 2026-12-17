// Entry point: renderer, camera rig, HUD and level navigation.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GALAXY, PORTAL, World } from './world.js';
import { LEVELS, detection, metricsFromCounts } from './levels.js';

const $ = (id) => document.getElementById(id);
const fmt = (x) => Math.round(x).toLocaleString('es-MX');
const PAPER_ALPHA_INDEX = 20;

const data = await fetch('data/scene.json').then((r) => r.json());
data._tfidf = detection(data, 'tfidf_l2', PAPER_ALPHA_INDEX);

// ------------------------------------------------------------------ renderer
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#04070d');
scene.fog = new THREE.FogExp2('#04070d', 0.0095);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1200);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.75, 0.5, 0.32);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const world = new World(scene, data);
const controls = new OrbitControls(camera, canvas);
controls.enabled = false;
controls.enableDamping = true;

// ------------------------------------------------------------------ camera rig
const rig = { curve: null, fromTarget: new THREE.Vector3(), toTarget: new THREE.Vector3(), t: 1, dur: 2, sway: 0 };
const target = new THREE.Vector3();
const inGalaxy = (p) => p.z < PORTAL.z - 5;

function flyTo(pos, look, instant = false) {
  const start = camera.position.clone();
  const pts = [start];
  if (inGalaxy(start) !== inGalaxy(pos)) {   // cross the portal on the way in or out
    const dir = inGalaxy(pos) ? -1 : 1;
    pts.push(PORTAL.clone().add(new THREE.Vector3(0, 0, -dir * 14)), PORTAL.clone(), PORTAL.clone().add(new THREE.Vector3(0, 0, dir * 22)));
  }
  pts.push(pos.clone());
  rig.curve = new THREE.CatmullRomCurve3(pts);
  rig.fromTarget.copy(target);
  rig.toTarget.copy(look);
  rig.dur = pts.length > 2 ? 3.6 : 2.0;
  rig.t = instant ? 1 : 0;
  rig.crossing = pts.length > 2;
  if (instant) { camera.position.copy(pos); target.copy(look); }
}

function updateRig(dt) {
  if (controls.enabled) { controls.update(); return; }
  if (rig.t < 1) {
    rig.t = Math.min(1, rig.t + dt / rig.dur);
    const k = rig.t < 0.5 ? 2 * rig.t * rig.t : 1 - Math.pow(-2 * rig.t + 2, 2) / 2;
    camera.position.copy(rig.curve.getPoint(k));
    if (rig.crossing) {   // look ahead along the path while inside the portal
      const ahead = rig.curve.getPoint(Math.min(1, k + 0.08));
      target.lerpVectors(ahead, rig.toTarget, Math.max(0, (k - 0.6) / 0.4));
    } else {
      target.lerpVectors(rig.fromTarget, rig.toTarget, k);
    }
  } else {
    rig.sway += dt;   // slow drift so the scene never looks frozen
    const end = rig.curve ? rig.curve.points.at(-1) : camera.position;
    const off = end.clone().sub(rig.toTarget);
    off.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(rig.sway * 0.12) * 0.12);
    camera.position.copy(rig.toTarget).add(off);
    target.copy(rig.toTarget);
  }
  camera.lookAt(target);
}

// Keep the content clear of the side panel by shifting the projection centre.
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  bloom.setSize(w, h);
  camera.aspect = w / h;
  const panelVisible = !$('panel').classList.contains('hidden') && !document.body.classList.contains('nohud');
  const shift = panelVisible ? Math.min(0.42 * w, 470) * 0.5 : 0;
  camera.setViewOffset(w, h, -shift, 0, w, h);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ------------------------------------------------------------------ HUD extras
function statsBlock(s) {
  return `<div class="stats">
    <div class="stat good"><span class="v">${fmt(s.tp)}</span><span class="l">detectadas</span></div>
    <div class="stat bad"><span class="v">${fmt(s.fp)}</span><span class="l">falsas alarmas</span></div>
    <div class="stat cyan"><span class="v">${s.f.toFixed(3)}</span><span class="l">medida F</span></div>
  </div>
  <div class="stats">
    <div class="stat"><span class="v">${s.precision.toFixed(3)}</span><span class="l">precisión</span></div>
    <div class="stat"><span class="v">${s.recall.toFixed(3)}</span><span class="l">exhaustividad</span></div>
    <div class="stat"><span class="v">${s.k}</span><span class="l">componentes k</span></div>
  </div>`;
}

const LEGEND = `<div class="legend">
  <span style="--c:#ffc247">anomalía detectada</span><span style="--c:#ff5cf0">falsa alarma</span>
  <span style="--c:#ff8a3d">anomalía no detectada</span><span style="--c:#1b6a80">normal, sin alarma</span></div>`;

const extras = {
  variance() {
    const vc = data.variants.tfidf_l2.var_cum;
    const kT = data.variants.tfidf_l2.k, kR = data.variants.raw29.k;
    const bars = vc.slice(0, 7).map((c, i) => `
      <div class="row"><span>CP${i + 1}</span><span style="flex:1;margin:0 .6rem;position:relative;height:.7rem;background:rgba(56,225,255,.08)">
        <span class="bar" data-w="${(100 * c).toFixed(1)}" style="position:absolute;inset:0 auto 0 0;width:0;background:${i < kT ? '#38e1ff' : '#1b6a80'};transition:width .9s ${i * 0.25}s"></span>
        <span style="position:absolute;left:95%;top:-3px;bottom:-3px;border-left:2px dashed #ff4d5e"></span></span>
        <span>${(100 * c).toFixed(1)} %</span></div>`).join('');
    return `<div class="board" style="margin-top:.8rem"><h3>Varianza acumulada (línea roja: 95 %)</h3>${bars}</div>
      <p class="note">TF-IDF + L2 llega al 95 % con k = ${kT}; con conteos crudos, con k = ${kR}, como la Tabla 5 del artículo.</p>`;
  },
  alpha() {
    const a = data.alphas;
    return `<div class="slider"><label><span>α = <b id="alpha-v"></b></span><span>techo Q = <b id="q-v"></b></span></label>
      <input id="alpha" type="range" min="0" max="${a.length - 1}" step="1" value="${PAPER_ALPHA_INDEX}" aria-label="Nivel de significancia">
      <div class="ticks"><span>10⁻⁵</span><span>α del artículo: 0.001</span><span>10⁻¹</span></div></div>
      <div id="live"></div>${LEGEND}`;
  },
  mystery() {
    const cells = data.events.map((e) => `<div class="${e === 'E2' ? 'e2' : ''}">${e}</div>`).join('');
    const label = data.event_labels.E2 ? ` («${data.event_labels.E2.trim()}»)` : '';
    return `<div class="columns" id="cols">${cells}</div>
      <div class="choices">
        <button data-v="raw29" class="on">29 columnas · k = ${data.variants.raw29.k}</button>
        <button data-v="raw28">Quitar E2 · k = ${data.variants.raw28.k}</button>
        <button data-v="raw29_k5">29 columnas · k = ${data.variants.raw29_k5.k}</button>
      </div>
      <div id="live"></div>
      <div class="board"><h3>Artículo · conteos crudos</h3>
        <div class="row"><span>detectadas / falsas alarmas</span><span>${fmt(data.paper.raw[0])} / ${fmt(data.paper.raw[1])}</span></div></div>
      <p class="note" id="mystery-note">E2${label} registra las verificaciones periódicas del escáner de bloques, un proceso ajeno a la escritura.</p>
      ${LEGEND}`;
  },
  results() {
    const t = data._tfidf;
    const raw29 = detection(data, 'raw29', PAPER_ALPHA_INDEX), raw28 = detection(data, 'raw28', PAPER_ALPHA_INDEX);
    const pT = metricsFromCounts(data.paper.tfidf[0], data.paper.tfidf[1], data.paper.actual);
    const near = (a, b, tol) => (Math.abs(a - b) <= tol ? 'ok' : 'off');
    return `<table class="compare">
      <tr><th></th><th>Artículo</th><th>Réplica</th></tr>
      <tr><td>Componentes k (conteos)</td><td>${data.paper.k_counts}</td><td class="ok">${data.variants.raw29.k}</td></tr>
      <tr><td>TF-IDF: detectadas</td><td>${fmt(data.paper.tfidf[0])}</td><td class="ok">${fmt(t.tp)}</td></tr>
      <tr><td>TF-IDF: falsas alarmas</td><td>${fmt(data.paper.tfidf[1])}</td><td class="ok">${fmt(t.fp)}</td></tr>
      <tr><td>TF-IDF: medida F</td><td>${pT.f.toFixed(3)}</td><td class="${near(t.f, pT.f, 0.002)}">${t.f.toFixed(3)}</td></tr>
      <tr><td>Conteos, 29 col.: detectadas / FA</td><td>${fmt(data.paper.raw[0])} / ${fmt(data.paper.raw[1])}</td><td class="off">${fmt(raw29.tp)} / ${fmt(raw29.fp)}</td></tr>
      <tr><td>Conteos sin E2: detectadas / FA</td><td>${fmt(data.paper.raw[0])} / ${fmt(data.paper.raw[1])}</td><td class="ok">${fmt(raw28.tp)} / ${fmt(raw28.fp)}</td></tr>
      <tr><td>He et al. (2016): P / R / F</td><td>${data.he2016.paper.join(' / ')}</td><td class="ok">${data.he2016.replication.join(' / ')}</td></tr>
    </table>`;
  },
};

function wireExtra(name) {
  if (name === 'variance') {
    requestAnimationFrame(() => document.querySelectorAll('.bar').forEach((b) => { b.style.width = `${b.dataset.w}%`; }));
  }
  if (name === 'alpha' || name === 'mystery') refreshLive();
  if (name === 'alpha') {
    $('alpha').addEventListener('input', (e) => { world.setAlpha(+e.target.value); refreshLive(); });
  }
  if (name === 'mystery') {
    document.querySelectorAll('.choices button').forEach((b) => b.addEventListener('click', () => chooseVariant(b.dataset.v)));
  }
}

function chooseVariant(v) {
  world.setVariant(v);
  document.querySelectorAll('.choices button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  document.querySelectorAll('#cols .e2').forEach((c) => c.classList.toggle('gone', v === 'raw28'));
  refreshLive();
}

function refreshLive() {
  const live = $('live');
  if (!live) return;
  const s = detection(data, world.variant, world.alphaIndex);
  live.innerHTML = statsBlock(s);
  if ($('alpha-v')) {
    $('alpha-v').textContent = data.alphas[world.alphaIndex].toExponential(1).replace('e', '·10^');
    $('q-v').textContent = s.q.toPrecision(3);
  }
}

// ------------------------------------------------------------------ levels
let level = -1;
const dots = $('dots');
LEVELS.forEach((L, i) => {
  const li = document.createElement('li');
  li.title = `${i}. ${L.section}`;
  li.addEventListener('click', () => go(i));
  dots.appendChild(li);
});

function animateCounters() {
  document.querySelectorAll('[data-count]').forEach((el) => {
    const end = +el.dataset.count, t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 2200);
      el.textContent = fmt(end * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function go(i) {
  i = Math.max(0, Math.min(LEVELS.length - 1, i));
  if (i === level) return;
  level = i;
  const L = LEVELS[i];
  $('section').textContent = L.section;
  $('level-count').textContent = `${i} / ${LEVELS.length - 1}`;
  $('title-card').hidden = !L.titleCard;
  $('panel').classList.toggle('hidden', !!L.titleCard);
  $('level-title').textContent = L.title ?? '';
  $('level-body').innerHTML = L.body ? L.body(data) : '';
  $('level-extra').innerHTML = L.extra ? extras[L.extra]() : '';
  $('inspector').hidden = true;
  [...dots.children].forEach((d, k) => { d.classList.toggle('on', k === i); d.classList.toggle('done', k < i); });

  world.setRoom(L.room ?? { rain: 0.05 });
  const G = L.galaxy;
  if (G) {
    world.show({ towers: !!G.towers || !!G.towersFade, towersFade: !!G.towersFade, axes: !!G.axes, floor: !!G.floor,
      threads: !!G.threads, ceiling: !!G.ceiling });
    if (G.variant && G.variant !== world.variant) world.setVariant(G.variant);
    world.setAlpha(PAPER_ALPHA_INDEX);
    world.setColoring(G.coloring ?? 'anomaly');
    if (G.layout !== world.layout || G.layout === 'residual') world.setLayout(G.layout);
  }
  if (L.extra) wireExtra(L.extra);
  animateCounters();
  resize();
  if (!controls.enabled) flyTo(L.camera.pos, L.camera.target);
  else { controls.target.copy(L.camera.target); }
}

// ------------------------------------------------------------------ inspector (click a sphere)
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
canvas.addEventListener('click', (e) => {
  if (!world.points.visible || !LEVELS[level].galaxy) return;
  const r = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObject(world.points)[0];
  if (!hit) { $('inspector').hidden = true; return; }
  const i = hit.instanceId;
  const { n, anomalous, counts } = data.vectors;
  const vv = data.variants[world.variant];
  const ev = counts[i].map((c, j) => [c, data.events[j]]).filter(([c]) => c > 0).sort((a, b) => b[0] - a[0]);
  $('inspector').innerHTML = `<span class="close" id="close-insp">✕</span>
    <h3>Vector ${i + 1} de ${data.totals.distinct_vectors}</h3>
    <div><b>${fmt(n[i])}</b> bloques con esta huella · <b>${fmt(anomalous[i])}</b> anómalos</div>
    <div>SPE ${vv.spe[i].toPrecision(3)} ${vv.spe[i] > world.threshold() ? '&gt;' : '≤'} Q ${world.threshold().toPrecision(3)}
      (${world.variant === 'tfidf_l2' ? 'TF-IDF + L2' : 'conteos crudos'})</div>
    <ul>${ev.map(([c, e]) => `<li>${e} ×${c} ${data.event_labels[e] ? '· ' + data.event_labels[e].slice(0, 46) : ''}</li>`).join('')}</ul>`;
  $('inspector').hidden = false;
  $('close-insp').addEventListener('click', () => { $('inspector').hidden = true; });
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
  if (e.target.tagName === 'INPUT') return;
  if (['ArrowRight', ' ', 'PageDown'].includes(e.key)) { e.preventDefault(); go(level + 1); }
  else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(level - 1); }
  else if (e.key === 'f' || e.key === 'F') toggleFree();
  else if (e.key === 'h' || e.key === 'H') { document.body.classList.toggle('nohud'); resize(); }
  else if (LEVELS[level]?.extra === 'mystery' && ['1', '2', '3'].includes(e.key)) chooseVariant(['raw29', 'raw28', 'raw29_k5'][+e.key - 1]);
  else if (/^[0-9]$/.test(e.key)) go(+e.key);
});
$('next').addEventListener('click', () => go(level + 1));
$('prev').addEventListener('click', () => go(level - 1));
$('source').textContent = `Datos: Loghub HDFS_v1 · cifras: ${data.generated_by} @ ${data.commit}`;

// ------------------------------------------------------------------ start
$('loading').remove();
$('hud').hidden = false;
const start = +(new URLSearchParams(location.search).get('n') ?? 0);
resize();
camera.position.copy(LEVELS[start].camera.pos);
target.copy(LEVELS[start].camera.target);
go(start);
flyTo(LEVELS[start].camera.pos, LEVELS[start].camera.target, true);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.25);   // real time, so transitions end on schedule even at low frame rates
  world.update(dt);
  updateRig(dt);
  composer.render();
});

window.__presentation = { go, world, data, camera };   // handy for debugging in the console
export { GALAXY };
