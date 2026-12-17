// The 3D world: an HDFS control room and, behind a portal, the data galaxy seen through PCA.
// Every position, height and colour of the galaxy comes from web/data/scene.json (src/export_web.py).
import * as THREE from 'three';
import {
  gridMaterial, ledMaterial, packetMaterial, portalMaterial, rainMaterial, sphereMaterial, warpMaterial,
} from './shaders.js';

export const GALAXY = new THREE.Vector3(0, 0, -220);   // origin of the galaxy, far behind the portal
export const PORTAL = new THREE.Vector3(0, 7, -42);

export const COLORS = {
  cyan: new THREE.Color('#38e1ff'),
  cyanDim: new THREE.Color('#1b6a80'),
  orange: new THREE.Color('#ff8a3d'),
  gold: new THREE.Color('#ffc247'),
  magenta: new THREE.Color('#ff5cf0'),
  red: new THREE.Color('#ff4d5e'),
  green: new THREE.Color('#3dff9a'),
};

const R = 26;            // radius of the PCA cloud
const H_MAX = 26;        // height of the tallest residual thread
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// Reading of the first three components, from section 4.2 of the report (TF-IDF + L2 loadings).
const AXIS_MEANING = ['borrado ↔ lectura', 'lectura ↔ escritura', 'verificación periódica'];

export function textSprite(text, color = '#e8f1ff', size = 72, height = 1.2) {
  const pad = 18;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = `600 ${size}px -apple-system, "SF Pro Display", "Segoe UI", system-ui, sans-serif`;
  ctx.font = font;
  c.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  c.height = size + pad * 2;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set((c.width / c.height) * height, height, 1);
  return sprite;
}

/** A tall canvas with the real HDFS message templates, scrolled through its texture offset (no re-upload). */
function templateScreen(labels) {
  const lines = Object.entries(labels);
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 2048;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#020a12';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = '500 30px "SF Mono", Menlo, monospace';
  let y = 40, k = 0;
  while (y < c.height) {
    const [id, text] = lines[(k * 7) % lines.length];
    ctx.fillStyle = k % 11 === 5 ? '#ff8a3d' : '#38e1ff';
    ctx.globalAlpha = 0.55 + (0.45 * ((k * 37) % 10)) / 10;
    ctx.fillText(`${id.padEnd(4)} ${text}`.slice(0, 58), 26, y);
    y += 44; k++;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 0.32);
  return tex;
}

export class World {
  constructor(scene, data) {
    this.scene = scene;
    this.data = data;
    this.n = data.vectors.n.length;
    this.variant = 'tfidf_l2';
    this.alphaIndex = 20;
    this.coloring = 'anomaly';
    this.rain = 0.25;
    this.rainTarget = 0.25;
    this.alarm = false;
    this.calm = false;
    this.time = 0;
    this.visible = {};
    this.screens = [];
    this.selected = -1;

    this.buildLights();
    this.buildRoom();
    this.buildPortal();
    this.buildStars();
    this.buildGalaxy();
    this.setLayout('city', true);
  }

  // ---------------------------------------------------------------- room
  buildLights() {
    this.scene.add(new THREE.HemisphereLight('#4060a0', '#05070d', 0.9));
    const key = new THREE.DirectionalLight('#9fd8ff', 1.2);
    key.position.set(20, 40, 30);
    this.scene.add(key);
    for (let z = 20; z >= -30; z -= 25) {
      const l = new THREE.PointLight('#38e1ff', 60, 40, 2);
      l.position.set(0, 12, z);
      this.scene.add(l);
    }
  }

  buildRoom() {
    const room = new THREE.Group();
    this.room = room;
    this.scene.add(room);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: '#05090f', metalness: 0.75, roughness: 0.32 }));
    floor.rotation.x = -Math.PI / 2;
    room.add(floor);
    const grid = new THREE.GridHelper(200, 100, '#0f4a5c', '#0a2a36');
    grid.position.y = 0.01;
    room.add(grid);

    // Light lanes on the aisle and data packets flowing towards the portal.
    for (const x of [-1.8, 1.8]) {
      const lane = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 72),
        new THREE.MeshBasicMaterial({ color: '#38e1ff', transparent: true, opacity: 0.55 }));
      lane.rotation.x = -Math.PI / 2;
      lane.position.set(x, 0.03, -6);
      room.add(lane);
    }
    const P = 90;
    const lanes = new Float32Array(P * 2);
    for (let i = 0; i < P; i++) lanes.set([[-1.8, 1.8, -0.9, 0.9][i % 4], Math.random()], i * 2);
    const packetGeo = new THREE.BoxGeometry(0.22, 0.06, 1.1);
    packetGeo.setAttribute('aLane', new THREE.InstancedBufferAttribute(lanes, 2));
    const packets = new THREE.InstancedMesh(packetGeo, packetMaterial(), P);
    packets.frustumCulled = false;
    room.add(packets);

    // Racks: two banks of servers on both sides of the central aisle.
    const slots = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 15; j++) slots.push(new THREE.Vector3(side * (6.5 + i * 3.4), 2.6, 28 - j * 4.2));
      }
    }
    const rackMat = new THREE.MeshStandardMaterial({ color: '#0c1626', metalness: 0.85, roughness: 0.3 });
    const racks = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 5.2, 1.7), rackMat, slots.length);
    const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.05, 0.05),
      new THREE.MeshBasicMaterial({ color: '#2fb6d8' }), slots.length);
    const m = new THREE.Matrix4();
    slots.forEach((p, k) => {
      m.makeTranslation(p.x, p.y, p.z); racks.setMatrixAt(k, m);
      m.makeTranslation(p.x, 5.22, p.z + 0.86); strips.setMatrixAt(k, m);
    });
    room.add(racks, strips);

    // Status LEDs, animated in the shader. The failing rack is flagged in the second seed.
    const perRack = 10;
    this.alarmSlotIndex = 7 * 15 + 1 * 15 + 4;   // right bank, second column, fifth row
    const ledGeo = new THREE.BoxGeometry(0.22, 0.12, 0.05);
    const seeds = new Float32Array(slots.length * perRack * 2);
    let k = 0;
    const ledMatrices = [];
    slots.forEach((p, s) => {
      for (let r = 0; r < perRack; r++) {
        const col = r % 2, row = Math.floor(r / 2);
        ledMatrices.push(new THREE.Matrix4().makeTranslation(p.x - 0.5 + col * 1.0, 0.8 + row * 0.85, p.z + 0.88));
        seeds.set([Math.random(), s === this.alarmSlotIndex ? 1 : 0], k * 2);
        k++;
      }
    });
    ledGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 2));
    this.ledMat = ledMaterial();
    const leds = new THREE.InstancedMesh(ledGeo, this.ledMat, ledMatrices.length);
    ledMatrices.forEach((mm, i) => leds.setMatrixAt(i, mm));
    room.add(leds);

    const alarmSlot = slots[this.alarmSlotIndex];
    this.alarmSlot = alarmSlot;
    this.alarmLight = new THREE.PointLight('#ff4d5e', 0, 20, 2);
    this.alarmLight.position.copy(alarmSlot).add(new THREE.Vector3(0, 3.4, 1.8));
    room.add(this.alarmLight);
    this.alarmBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 24, 24),
      new THREE.MeshBasicMaterial({ color: COLORS.red }));
    this.alarmBeacon.position.copy(alarmSlot).add(new THREE.Vector3(0, 3.0, 0));
    room.add(this.alarmBeacon);

    // Falling log lines (the shader loops them; the CPU never touches the buffer again).
    const N = 7000;
    const pos = new Float32Array(N * 3), speed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos.set([(Math.random() - 0.5) * 90, Math.random() * 45, (Math.random() - 0.5) * 80], i * 3);
      speed[i] = 6 + Math.random() * 16;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    this.rainMat = rainMaterial();
    this.rainPoints = new THREE.Points(g, this.rainMat);
    this.rainPoints.frustumCulled = false;
    room.add(this.rainPoints);

    // Two screens with the real message templates of HDFS (Loghub), scrolling.
    if (Object.keys(this.data.event_labels).length) {
      for (const side of [-1, 1]) {
        const tex = templateScreen(this.data.event_labels);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(13, 6.5),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
        screen.position.set(side * 15, 11.5, -24);
        screen.rotation.y = -side * 0.5;
        const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(13.2, 6.7)),
          new THREE.LineBasicMaterial({ color: '#38e1ff' }));
        const cap = textSprite('plantillas reales de mensajes de HDFS · Loghub', '#8ea3bf', 44, 0.6);
        cap.position.set(0, -3.8, 0.05);
        screen.add(frame, cap);
        room.add(screen);
        this.screens.push(tex);
      }
    }
  }

  buildPortal() {
    const portal = new THREE.Group();
    portal.position.copy(PORTAL);
    this.portalRing = new THREE.Mesh(new THREE.TorusGeometry(8, 0.28, 16, 140),
      new THREE.MeshBasicMaterial({ color: COLORS.cyan }));
    this.portalInner = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.08, 8, 100),
      new THREE.MeshBasicMaterial({ color: COLORS.magenta }));
    this.portalMat = portalMaterial();
    const vortex = new THREE.Mesh(new THREE.CircleGeometry(7.8, 96), this.portalMat);
    const label = textSprite('PCA · subespacio normal', '#38e1ff', 64, 1.4);
    label.position.set(0, 10.2, 0);
    portal.add(this.portalRing, this.portalInner, vortex, label);
    this.scene.add(portal);

    // Warp streaks between the portal and the galaxy, visible only while crossing.
    const N = 1600;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, r = 5 + Math.random() * 14;
      pos.set([Math.cos(a) * r, PORTAL.y + Math.sin(a) * r, PORTAL.z - Math.random() * 150], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.warpMat = warpMaterial();
    const warp = new THREE.Points(g, this.warpMat);
    warp.frustumCulled = false;
    this.scene.add(warp);
  }

  buildStars() {
    const N = 3500;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(320 + Math.random() * 160);
      pos.set([v.x + GALAXY.x, v.y + GALAXY.y, v.z + GALAXY.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({
      color: '#9fb8ff', size: 0.7, sizeAttenuation: true, transparent: true, opacity: 0.8, fog: false, depthWrite: false,
    })));
  }

  // ---------------------------------------------------------------- galaxy
  buildGalaxy() {
    const { n, anomalous, counts, pc } = this.data.vectors;
    const galaxy = new THREE.Group();
    galaxy.position.copy(GALAXY);
    this.galaxy = galaxy;
    this.scene.add(galaxy);
    const glow = new THREE.PointLight('#38e1ff', 400, 120, 1.6);
    glow.position.set(0, 30, 0);
    galaxy.add(glow);

    // Towers: one per distinct vector, a floor per event type it contains.
    const cols = Math.ceil(Math.sqrt(this.n));
    const gap = 1.5;
    this.cityTop = new Float32Array(this.n * 3);
    const segs = [];
    for (let i = 0; i < this.n; i++) {
      const gx = (i % cols - cols / 2) * gap, gz = (Math.floor(i / cols) - cols / 2) * gap;
      const h = 0.6 + 2.6 * Math.log10(n[i] + 1);
      const total = counts[i].reduce((a, b) => a + b, 0) || 1;
      let y = 0;
      counts[i].forEach((c, j) => {
        if (!c) return;
        const sh = (c / total) * h;
        segs.push({ x: gx, y: y + sh / 2, z: gz, h: sh, j, anomalous: anomalous[i] / n[i] >= 0.5 });
        y += sh;
      });
      this.cityTop.set([gx, h + 0.7, gz], i * 3);
    }
    const towerMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4, transparent: true });
    this.towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 1, 1.1), towerMat, segs.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const c = new THREE.Color();
    segs.forEach((sg, k) => {
      m.compose(p.set(sg.x, sg.y, sg.z), q, s.set(1, Math.max(sg.h - 0.04, 0.02), 1));   // thin gap between floors
      this.towers.setMatrixAt(k, m);
      if (sg.anomalous) c.setHSL(0.05 + (sg.j / 29) * 0.05, 0.9, 0.5);
      else c.setHSL(0.5 + (sg.j / 29) * 0.12, 0.75, 0.36);
      this.towers.setColorAt(k, c);
    });
    galaxy.add(this.towers);

    // One holographic sphere per distinct vector; its size grows with the blocks that share it.
    const sphereGeo = new THREE.IcosahedronGeometry(1, 3);
    this.flags = new THREE.InstancedBufferAttribute(new Float32Array(this.n), 1);
    sphereGeo.setAttribute('aFlag', this.flags);
    this.sphereMat = sphereMaterial();
    this.points = new THREE.InstancedMesh(sphereGeo, this.sphereMat, this.n);
    this.points.frustumCulled = false;
    for (let i = 0; i < this.n; i++) this.points.setColorAt(i, COLORS.cyan);
    this.scale = Float32Array.from(n, (v) => 0.22 + 0.17 * Math.log10(v + 1));
    galaxy.add(this.points);

    this.pcaPos = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) this.pcaPos.set([pc[i][0] * R, pc[i][2] * R, pc[i][1] * R], i * 3);

    // Global log scale for the residual heights, shared by every variant so that switching is honest.
    let lo = Infinity, hi = -Infinity;
    for (const v of Object.values(this.data.variants)) {
      for (const x of v.spe) { const l = Math.log10(Math.max(x, 1e-7)); lo = Math.min(lo, l); hi = Math.max(hi, l); }
      for (const x of v.q) { const l = Math.log10(x); lo = Math.min(lo, l); hi = Math.max(hi, l); }
    }
    this.logLo = lo - 0.1; this.logHi = hi;

    this.cur = Float32Array.from(this.cityTop);
    this.from = Float32Array.from(this.cityTop);
    this.to = Float32Array.from(this.cityTop);
    this.morph = 1;
    this.dirty = true;

    // Axes of the principal components, labelled with what each one means.
    this.axes = new THREE.Group();
    const varCum = this.data.variants.tfidf_l2.var_cum;
    const pct = (k) => (100 * (varCum[k] - (k ? varCum[k - 1] : 0))).toFixed(1);
    const axisDefs = [
      [new THREE.Vector3(1, 0, 0), '#38e1ff'], [new THREE.Vector3(0, 0, 1), '#ff5cf0'], [new THREE.Vector3(0, 1, 0), '#ffc247'],
    ];
    axisDefs.forEach(([dir, col], k) => {
      const L = R * 1.25;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([dir.clone().multiplyScalar(-L), dir.clone().multiplyScalar(L)]),
        new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9 }));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.4, 16), new THREE.MeshBasicMaterial({ color: col }));
      tip.position.copy(dir).multiplyScalar(L);
      tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const sp = textSprite(`CP${k + 1} · ${pct(k)} % · ${AXIS_MEANING[k]}`, col, 72, 2.1);
      sp.position.copy(dir).multiplyScalar(L + 3).add(new THREE.Vector3(0, 1.8, 0));
      this.axes.add(line, tip, sp);
    });
    galaxy.add(this.axes);

    // Normal subspace floor, residual threads and the Q ceiling.
    const size = R * 1.9;
    this.floor = new THREE.Group();
    const fplane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), gridMaterial('#38e1ff', { scan: 1, density: 22 }));
    fplane.rotation.x = -Math.PI / 2;
    const flabel = textSprite('subespacio normal · primeros k componentes', '#38e1ff', 72, 1.6);
    flabel.position.set(0, 0.9, size / 2 + 1.6);
    this.floor.add(fplane, flabel);
    galaxy.add(this.floor);

    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.n * 6), 3));
    tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.n * 6), 3));
    this.threads = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    this.threads.frustumCulled = false;
    galaxy.add(this.threads);

    this.ceiling = new THREE.Group();
    const cplane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), gridMaterial('#ff4d5e', { scan: 0.8, density: 30, opacity: 1, fill: 0.16 }));
    cplane.rotation.x = -Math.PI / 2;
    const cedge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(size, size)), new THREE.LineBasicMaterial({ color: '#ff6b78' }));
    cedge.rotation.x = -Math.PI / 2;
    this.ceiling.add(cedge);
    this.ceilingLabel = textSprite('umbral Q', '#ff4d5e', 72, 2.0);
    this.ceilingLabel.position.set(size / 2 - 3, 1.5, size / 2);
    this.ceiling.add(cplane, this.ceilingLabel);
    galaxy.add(this.ceiling);

    // Selection halo.
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 64), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.halo.visible = false;
    galaxy.add(this.halo);

    this.show({ towers: true });
    this.paint();
  }

  // ---------------------------------------------------------------- state changes
  height(spe) {
    return ((Math.log10(Math.max(spe, 1e-7)) - this.logLo) / (this.logHi - this.logLo)) * H_MAX;
  }

  residualPos() {
    const spe = this.data.variants[this.variant].spe;
    const out = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) out.set([this.pcaPos[i * 3], this.height(spe[i]), this.pcaPos[i * 3 + 2]], i * 3);
    return out;
  }

  setLayout(name, instant = false) {
    this.layout = name;
    const target = name === 'city' ? this.cityTop : name === 'pca' ? this.pcaPos : this.residualPos();
    this.from = Float32Array.from(this.cur);
    this.to = Float32Array.from(target);
    this.morph = instant ? 1 : 0;
    if (instant) this.cur.set(this.to);
    this.dirty = true;
  }

  setVariant(name) {
    this.variant = name;
    if (this.layout === 'residual') this.setLayout('residual');
    this.paint();
  }

  setAlpha(index) { this.alphaIndex = index; this.paint(); }
  setColoring(mode) { this.coloring = mode; this.paint(); }
  threshold() { return this.data.variants[this.variant].q[this.alphaIndex]; }

  show(flags) {
    this.visible = { ...this.visible, ...flags };
    this.axes.visible = !!this.visible.axes;
    this.floor.visible = !!this.visible.floor;
    this.threads.visible = !!this.visible.threads;
    this.ceiling.visible = !!this.visible.ceiling;
  }

  classOf(i) {
    const { n, anomalous } = this.data.vectors;
    const bad = anomalous[i] / n[i] >= 0.5;
    if (this.coloring !== 'detection') return bad ? 'anomalous' : 'normal';
    const flagged = this.data.variants[this.variant].spe[i] > this.threshold();
    if (flagged) return bad ? 'detected' : 'false';
    return bad ? 'missed' : 'quiet';
  }

  paint() {
    const palette = {
      normal: COLORS.cyan, anomalous: COLORS.orange,
      detected: COLORS.gold, false: COLORS.magenta, missed: COLORS.orange, quiet: COLORS.cyanDim,
    };
    const col = this.threads.geometry.attributes.color;
    for (let i = 0; i < this.n; i++) {
      const cls = this.classOf(i);
      const c = palette[cls];
      this.points.setColorAt(i, c);
      this.flags.setX(i, cls === 'detected' || cls === 'false' ? 1 : 0);
      col.setXYZ(i * 2, c.r * 0.15, c.g * 0.15, c.b * 0.15);
      col.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    }
    this.points.instanceColor.needsUpdate = true;
    this.flags.needsUpdate = true;
    col.needsUpdate = true;
    this.ceilingTarget = this.height(this.threshold());
  }

  setRoom({ rain = 0.25, alarm = false, calm = false } = {}) {
    this.rainTarget = rain;
    this.alarm = alarm;
    this.calm = calm;
    this.ledMat.uniforms.uAlarm.value = alarm ? 1 : 0;
    this.ledMat.uniforms.uCalm.value = calm ? 1 : 0;
  }

  // ---------------------------------------------------------------- picking and focus
  /** World position of sphere i. */
  positionOf(i, out = new THREE.Vector3()) {
    return out.set(this.to[i * 3], this.to[i * 3 + 1], this.to[i * 3 + 2]).add(this.galaxy.position);
  }

  /** Analytic ray-sphere test over the 589 instances: exact and far cheaper than triangle picking. */
  pick(ray) {
    let best = -1, bestT = Infinity;
    const o = ray.origin.clone().sub(this.galaxy.position), d = ray.direction;
    for (let i = 0; i < this.n; i++) {
      const cx = this.cur[i * 3] - o.x, cy = this.cur[i * 3 + 1] - o.y, cz = this.cur[i * 3 + 2] - o.z;
      const t = cx * d.x + cy * d.y + cz * d.z;
      if (t <= 0) continue;
      const r = this.scale[i] * 1.25;
      const d2 = cx * cx + cy * cy + cz * cz - t * t;
      if (d2 < r * r && t < bestT) { bestT = t; best = i; }
    }
    return best;
  }

  setHover(i) { this.sphereMat.uniforms.uHover.value = i; }

  setSelected(i) {
    this.selected = i;
    this.sphereMat.uniforms.uSelected.value = i;
    this.halo.visible = i >= 0;
  }

  // ---------------------------------------------------------------- animation
  update(dt) {
    this.time += dt;
    const t = this.time;

    this.rain += (this.rainTarget - this.rain) * Math.min(1, dt * 2);
    this.rainMat.uniforms.uOpacity.value = this.rain;
    for (const tex of this.screens) tex.offset.y = (tex.offset.y + dt * 0.035) % 1;

    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    this.alarmLight.intensity = this.alarm ? 140 * pulse : 0;
    this.alarmBeacon.visible = this.alarm || this.calm;
    this.alarmBeacon.material.color.copy(this.calm ? COLORS.gold : COLORS.red);
    this.alarmBeacon.scale.setScalar(this.alarm ? 0.8 + pulse * 0.8 : 1);

    this.portalRing.rotation.z = t * 0.25;
    this.portalInner.rotation.z = -t * 0.6;

    // Spheres move only while a morph is running: no matrix upload in steady state.
    if (this.morph < 1) this.morph = Math.min(1, this.morph + dt / 2.2);
    if (this.dirty) this.writeMatrices();
    if (this.morph >= 1) this.dirty = false;

    if (this.ceilingTarget !== undefined) {
      this.ceiling.position.y += (this.ceilingTarget - this.ceiling.position.y) * Math.min(1, dt * 4);
    }

    if (this.halo.visible) {
      const i = this.selected;
      this.halo.position.set(this.cur[i * 3], this.cur[i * 3 + 1], this.cur[i * 3 + 2]);
      this.halo.scale.setScalar(this.scale[i] * (2.2 + 0.3 * Math.sin(t * 3)));
      this.halo.rotation.x = t * 0.9; this.halo.rotation.y = t * 0.6;
    }

    const goal = this.visible.towersFade ? 0 : 1;
    this.towers.material.opacity += (goal - this.towers.material.opacity) * Math.min(1, dt * 2.5);
    this.towers.visible = !!this.visible.towers && this.towers.material.opacity > 0.03;
  }

  writeMatrices() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const tpos = this.threads.geometry.attributes.position;
    for (let i = 0; i < this.n; i++) {
      const d = (i / this.n) * 0.35;
      const k = easeInOut(Math.min(1, Math.max(0, (this.morph - d) / (1 - 0.35))));
      for (let a = 0; a < 3; a++) this.cur[i * 3 + a] = this.from[i * 3 + a] + (this.to[i * 3 + a] - this.from[i * 3 + a]) * k;
      const x = this.cur[i * 3], y = this.cur[i * 3 + 1], z = this.cur[i * 3 + 2];
      m.compose(p.set(x, y, z), q, s.setScalar(this.scale[i]));
      this.points.setMatrixAt(i, m);
      tpos.setXYZ(i * 2, x, 0, z);
      tpos.setXYZ(i * 2 + 1, x, y, z);
    }
    this.points.instanceMatrix.needsUpdate = true;
    tpos.needsUpdate = true;
  }
}
