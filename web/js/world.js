// The 3D world: an HDFS control room and, behind a portal, the data galaxy seen through PCA.
// Every position, height and colour of the galaxy comes from web/data/scene.json (src/export_web.py).
import * as THREE from 'three';

export const GALAXY = new THREE.Vector3(0, 0, -220);   // origin of the galaxy, far behind the portal
export const PORTAL = new THREE.Vector3(0, 7, -42);

const COLORS = {
  cyan: new THREE.Color('#38e1ff'),
  cyanDim: new THREE.Color('#1b6a80'),
  orange: new THREE.Color('#ff8a3d'),
  gold: new THREE.Color('#ffc247'),
  magenta: new THREE.Color('#ff5cf0'),
  red: new THREE.Color('#ff4d5e'),
  green: new THREE.Color('#3dff9a'),
};

const R = 20;            // radius of the PCA cloud
const H_MAX = 26;        // height of the tallest residual thread
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function textSprite(text, color = '#e8f1ff', size = 64) {
  const pad = 16;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  c.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  c.height = size + pad * 2;
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(c.width / c.height * 1.2, 1.2, 1);
  return sprite;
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
    this.alarm = false;
    this.calm = false;
    this.time = 0;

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
      new THREE.MeshStandardMaterial({ color: '#05090f', metalness: 0.7, roughness: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    room.add(floor);
    const grid = new THREE.GridHelper(200, 100, '#0f4a5c', '#0a2a36');
    grid.position.y = 0.01;
    room.add(grid);

    // Racks: two banks of servers on both sides of the central aisle.
    const slots = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 15; j++) slots.push(new THREE.Vector3(side * (6.5 + i * 3.4), 2.6, 28 - j * 4.2));
      }
    }
    const rackMat = new THREE.MeshStandardMaterial({ color: '#0c1626', metalness: 0.8, roughness: 0.35 });
    const racks = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 5.2, 1.7), rackMat, slots.length);
    const m = new THREE.Matrix4();
    slots.forEach((p, k) => { m.makeTranslation(p.x, p.y, p.z); racks.setMatrixAt(k, m); });
    room.add(racks);

    // Status LEDs on the front of every rack.
    const perRack = 10;
    this.leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.12, 0.05),
      new THREE.MeshBasicMaterial({ toneMapped: false }), slots.length * perRack);
    let k = 0;
    slots.forEach((p) => {
      for (let r = 0; r < perRack; r++) {
        const col = r % 2, row = Math.floor(r / 2);
        m.makeTranslation(p.x - 0.5 + col * 1.0, 0.8 + row * 0.85, p.z + 0.88);
        this.leds.setMatrixAt(k, m);
        this.leds.setColorAt(k, Math.random() < 0.85 ? COLORS.cyan : COLORS.green);
        k++;
      }
    });
    room.add(this.leds);

    // One rack carries the failing block.
    this.alarmSlot = slots[1 * 15 + 4 + 7 * 15];   // right bank, second column, fifth row
    this.alarmLight = new THREE.PointLight('#ff4d5e', 0, 18, 2);
    this.alarmLight.position.copy(this.alarmSlot).add(new THREE.Vector3(0, 3.2, 1.6));
    room.add(this.alarmLight);
    this.alarmBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 16),
      new THREE.MeshBasicMaterial({ color: COLORS.red, toneMapped: false }));
    this.alarmBeacon.position.copy(this.alarmSlot).add(new THREE.Vector3(0, 3.0, 0));
    room.add(this.alarmBeacon);

    // Falling log lines.
    const N = 9000;
    const pos = new Float32Array(N * 3);
    this.rainSpeed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 90;
      pos[i * 3 + 1] = Math.random() * 45;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 80;
      this.rainSpeed[i] = 6 + Math.random() * 14;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rainPoints = new THREE.Points(g, new THREE.PointsMaterial({
      color: '#7fe9ff', size: 0.16, transparent: true, opacity: 0.25,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    room.add(this.rainPoints);
  }

  buildPortal() {
    const portal = new THREE.Group();
    portal.position.copy(PORTAL);
    this.portalRing = new THREE.Mesh(new THREE.TorusGeometry(8, 0.28, 16, 120),
      new THREE.MeshBasicMaterial({ color: COLORS.cyan, toneMapped: false }));
    portal.add(this.portalRing);
    this.portalInner = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.08, 8, 90),
      new THREE.MeshBasicMaterial({ color: COLORS.magenta, toneMapped: false }));
    portal.add(this.portalInner);
    this.portalDisc = new THREE.Mesh(new THREE.CircleGeometry(7.8, 64),
      new THREE.MeshBasicMaterial({ color: '#0a3a52', transparent: true, opacity: 0.35, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    portal.add(this.portalDisc);
    const label = textSprite('PCA · subespacio normal', '#38e1ff', 56);
    label.position.set(0, 10, 0);
    portal.add(label);
    this.room.add(portal);
  }

  buildStars() {
    const N = 4000;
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
    const towerMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, emissive: '#02070c', transparent: true });
    this.towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 1, 1.1), towerMat, segs.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const c = new THREE.Color();
    segs.forEach((g, k) => {
      m.compose(p.set(g.x, g.y, g.z), q, s.set(1, g.h, 1));
      this.towers.setMatrixAt(k, m);
      c.setHSL(0.5 + (g.j / 29) * 0.12, 0.7, 0.28);
      if (g.anomalous) c.setHSL(0.06 + (g.j / 29) * 0.04, 0.85, 0.42);
      this.towers.setColorAt(k, c);
    });
    galaxy.add(this.towers);

    // One glowing sphere per distinct vector; its size grows with the blocks that share it.
    this.points = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2),
      new THREE.MeshBasicMaterial({ toneMapped: false }), this.n);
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

    // Axes of the principal components.
    this.axes = new THREE.Group();
    const varCum = this.data.variants.tfidf_l2.var_cum;
    const pct = (k) => (100 * (varCum[k] - (k ? varCum[k - 1] : 0))).toFixed(1);
    const axisDefs = [
      [new THREE.Vector3(1, 0, 0), `CP1 · ${pct(0)} %`, '#38e1ff'],
      [new THREE.Vector3(0, 0, 1), `CP2 · ${pct(1)} %`, '#ff5cf0'],
      [new THREE.Vector3(0, 1, 0), `CP3 · ${pct(2)} %`, '#ffc247'],
    ];
    for (const [dir, label, col] of axisDefs) {
      const L = R * 1.25;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([dir.clone().multiplyScalar(-L), dir.clone().multiplyScalar(L)]),
        new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85, toneMapped: false }));
      this.axes.add(line);
      const sp = textSprite(label, col, 60);
      sp.position.copy(dir).multiplyScalar(L + 3);
      this.axes.add(sp);
    }
    galaxy.add(this.axes);

    // Normal subspace floor, residual threads and the Q ceiling.
    const size = R * 1.8;
    this.floor = new THREE.Group();
    const fplane = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ color: '#38e1ff', transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    fplane.rotation.x = -Math.PI / 2;
    this.floor.add(fplane);
    const fgrid = new THREE.GridHelper(size, 26, '#38e1ff', '#1b6a80');
    fgrid.material.transparent = true; fgrid.material.opacity = 0.55;
    this.floor.add(fgrid);
    const flabel = textSprite('subespacio normal (k componentes)', '#38e1ff', 52);
    flabel.position.set(-size / 2 + 9, 0.8, size / 2 + 1);
    this.floor.add(flabel);
    galaxy.add(this.floor);

    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.n * 6), 3));
    tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.n * 6), 3));
    this.threads = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, toneMapped: false }));
    galaxy.add(this.threads);

    this.ceiling = new THREE.Group();
    const cplane = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ color: '#ff4d5e', transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    cplane.rotation.x = -Math.PI / 2;
    this.ceiling.add(cplane);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(size, size)),
      new THREE.LineBasicMaterial({ color: '#ff4d5e', toneMapped: false }));
    edge.rotation.x = -Math.PI / 2;
    this.ceiling.add(edge);
    const scan = new THREE.GridHelper(size, 52, '#ff4d5e', '#ff4d5e');
    scan.material.transparent = true; scan.material.opacity = 0.25;
    this.ceiling.add(scan);
    this.ceilingLabel = textSprite('umbral Q', '#ff4d5e', 56);
    this.ceilingLabel.position.set(size / 2 - 4, 1.4, size / 2);
    this.ceiling.add(this.ceilingLabel);
    galaxy.add(this.ceiling);

    this.show({ towers: true, axes: false, floor: false, threads: false, ceiling: false });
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
  }

  setVariant(name) {
    this.variant = name;
    if (this.layout === 'residual') this.setLayout('residual');
    this.paint();
  }

  setAlpha(index) {
    this.alphaIndex = index;
    this.paint();
  }

  setColoring(mode) {
    this.coloring = mode;
    this.paint();
  }

  threshold() {
    return this.data.variants[this.variant].q[this.alphaIndex];
  }

  show(flags) {
    this.visible = { ...this.visible, ...flags };
    this.towers.visible = !!this.visible.towers;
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
      const c = palette[this.classOf(i)];
      this.points.setColorAt(i, c);
      col.setXYZ(i * 2, c.r * 0.35, c.g * 0.35, c.b * 0.35);
      col.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    }
    this.points.instanceColor.needsUpdate = true;
    col.needsUpdate = true;
    this.ceiling.position.y = this.height(this.threshold());
  }

  setRoom({ rain = 0.25, alarm = false, calm = false } = {}) {
    this.rainTarget = rain;
    this.alarm = alarm;
    this.calm = calm;
  }

  // ---------------------------------------------------------------- animation
  update(dt) {
    this.time += dt;
    const t = this.time;

    // Log rain.
    this.rain += ((this.rainTarget ?? this.rain) - this.rain) * Math.min(1, dt * 2);
    this.rainPoints.material.opacity = this.rain;
    const pos = this.rainPoints.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) - this.rainSpeed[i] * dt * (0.4 + this.rain);
      if (y < 0) y += 45;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;

    // LEDs blink; a calm room is all green.
    for (let k = 0; k < 40; k++) {
      const i = Math.floor(Math.random() * this.leds.count);
      const r = Math.random();
      const c = this.calm ? (r < 0.9 ? COLORS.green : COLORS.cyan) : r < 0.75 ? COLORS.cyan : r < 0.97 ? COLORS.green : COLORS.cyanDim;
      this.leds.setColorAt(i, c);
    }
    this.leds.instanceColor.needsUpdate = true;

    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    this.alarmLight.intensity = this.alarm ? 120 * pulse : 0;
    this.alarmBeacon.visible = this.alarm || this.calm;
    this.alarmBeacon.material.color.copy(this.calm ? COLORS.gold : COLORS.red);
    this.alarmBeacon.scale.setScalar(this.alarm ? 0.8 + pulse * 0.8 : 1);

    this.portalRing.rotation.z = t * 0.25;
    this.portalInner.rotation.z = -t * 0.6;
    this.portalDisc.material.opacity = 0.25 + 0.15 * Math.sin(t * 2);

    // Morph of the spheres between layouts, staggered per vector.
    if (this.morph < 1) this.morph = Math.min(1, this.morph + dt / 2.2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const tpos = this.threads.geometry.attributes.position;
    for (let i = 0; i < this.n; i++) {
      const d = (i / this.n) * 0.35;
      const k = easeInOut(Math.min(1, Math.max(0, (this.morph - d) / (1 - 0.35))));
      for (let a = 0; a < 3; a++) this.cur[i * 3 + a] = this.from[i * 3 + a] + (this.to[i * 3 + a] - this.from[i * 3 + a]) * k;
      const x = this.cur[i * 3], y = this.cur[i * 3 + 1], z = this.cur[i * 3 + 2];
      const flag = this.coloring === 'detection' && this.classOf(i) !== 'quiet' && this.classOf(i) !== 'normal';
      const sc = this.scale[i] * (flag ? 1 + 0.25 * Math.sin(t * 5 + i) : 1);
      m.compose(p.set(x, y, z), q, s.setScalar(sc));
      this.points.setMatrixAt(i, m);
      tpos.setXYZ(i * 2, x, 0, z);
      tpos.setXYZ(i * 2 + 1, x, y, z);
    }
    this.points.instanceMatrix.needsUpdate = true;
    tpos.needsUpdate = true;

    const goal = this.visible.towersFade ? 0 : 1;
    this.towers.material.opacity += (goal - this.towers.material.opacity) * Math.min(1, dt * 2.5);
    this.towers.visible = !!this.visible.towers && this.towers.material.opacity > 0.03;
  }
}
