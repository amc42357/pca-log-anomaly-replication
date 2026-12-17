// The 3D world: an HDFS data center and, behind a portal, the data galaxy seen through PCA.
// Every position, height and colour of the galaxy comes from web/data/scene.json (src/export_web.py).
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import {
  beamMaterial, dustMaterial, gridMaterial, hexFloorMaterial, ledMaterial, nebulaMaterial, packetMaterial, portalMaterial,
  rainMaterial, sphereMaterial, starMaterial, streamMaterial, warpMaterial,
} from './shaders.js';
import { doorTexture, floorTextures, rng, serverRackTexture } from './textures.js';
import { label } from './labels.js';
import { BatchedText } from 'troika-three-text';

/** Layer for objects drawn by the main camera but left out of the floor reflection (particles, beams, text). */
export const NO_REFLECT = 1;
const noReflect = (...objs) => objs.forEach((o) => o.traverse((c) => c.layers.set(NO_REFLECT)));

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
// CP4 and CP5 as read in the same section: failed versus successful reads, and a mix that crosses 95 %.
const AXIS_MEANING = ['borrado frente a lectura', 'lectura frente a escritura', 'verificación periódica',
  'lecturas fallidas frente a exitosas', 'mezcla; es el que cruza el 95 %'];

// Data center layout: two banks of contiguous 42U cabinets on both sides of the central aisle.
const RACK = { w: 2.0, h: 5.0, d: 1.8, cols: 6, rows: 14, x0: 5.2, pitchX: 2.05, z0: 26, pitchZ: 4.4 };
const rackX = (side, i) => side * (RACK.x0 + RACK.pitchX / 2 + i * RACK.pitchX);
const rackZ = (j) => RACK.z0 - j * RACK.pitchZ;

/** A tall canvas with the real HDFS message templates, scrolled through its texture offset (no re-upload). */
function templateScreen(labels) {
  const lines = Object.entries(labels);
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 2048;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#020a12';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = '600 40px "JetBrains Mono", Menlo, monospace';
  let y = 40, k = 0;
  while (y < c.height) {
    const [id, text] = lines[(k * 7) % lines.length];
    ctx.fillStyle = k % 11 === 5 ? '#ff8a3d' : '#38e1ff';
    ctx.globalAlpha = 0.55 + (0.45 * ((k * 37) % 10)) / 10;
    ctx.fillText(`${id.padEnd(4)} ${text}`.slice(0, 44), 30, y);
    y += 60; k++;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 0.32);
  tex.anisotropy = 8;
  return tex;
}

export class World {
  constructor(scene, data, renderer) {
    this.scene = scene;
    this.data = data;
    this.renderer = renderer;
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
    this._o = new THREE.Vector3();

    // Image-based lighting: a studio-like environment for physically based reflections.
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();

    this.buildLights();
    this.buildRoom();
    this.buildPortal();
    this.buildGalaxy();
    this.setLayout('city', true);
  }

  // ---------------------------------------------------------------- room
  buildLights() {
    this.scene.add(new THREE.HemisphereLight('#3b5a8a', '#05070d', 0.6));
    const key = new THREE.DirectionalLight('#cfe8ff', 0.9);
    key.position.set(20, 40, 30);
    this.scene.add(key);
    for (let z = 22; z >= -30; z -= 26) {
      const l = new THREE.PointLight('#a8e6ff', 70, 36, 2);
      l.position.set(0, 9.5, z);
      this.scene.add(l);
    }
  }

  buildRoom() {
    const room = new THREE.Group();
    this.room = room;
    this.scene.add(room);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();

    // Raised floor: a mirror underneath and semi-transparent tiles on top give soft, realistic reflections.
    const mirror = new Reflector(new THREE.PlaneGeometry(220, 220), {
      textureWidth: Math.round(window.innerWidth * 0.5), textureHeight: Math.round(window.innerHeight * 0.5),
      color: 0x5a6470, clipBias: 0.003,
    });
    mirror.rotation.x = -Math.PI / 2;
    // Guard the reflection: a single NaN or infinite texel would be spread over the whole frame by the bloom blur.
    mirror.material.fragmentShader = mirror.material.fragmentShader.replace(
      'vec4 base = texture2DProj( tDiffuse, vUv );',
      'vec4 base = texture2DProj( tDiffuse, vUv );\n\t\t\tif ( any( isnan( base.rgb ) ) || any( isinf( base.rgb ) ) ) base.rgb = vec3( 0.0 );\n\t\t\tbase.rgb = min( base.rgb, vec3( 16.0 ) );');
    // The reflection follows a slowly drifting camera: refresh it every other frame unless the camera is travelling.
    const renderReflection = mirror.onBeforeRender;
    let tick = 0;
    this.mirrorEveryFrame = true;
    mirror.onBeforeRender = (...args) => { if (this.mirrorEveryFrame || (tick++ & 1) === 0) renderReflection.apply(mirror, args); };
    room.add(mirror);
    this.mirror = mirror;
    const { map, roughnessMap } = floorTextures();
    const tiles = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshStandardMaterial({
      map, roughnessMap, roughness: 0.75, metalness: 0.25, transparent: true, opacity: 0.86,
    }));
    tiles.rotation.x = -Math.PI / 2;
    tiles.position.y = 0.04;
    tiles.renderOrder = 1;   // fixed order for the floor layers: no re-sorting while the camera moves
    room.add(tiles);

    // Side walls with vertical light strips.
    const wallMat = new THREE.MeshStandardMaterial({ color: '#0a0f15', roughness: 0.85, metalness: 0.2 });
    const stripPos = [];
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 14, 90), wallMat);
      wall.position.set(side * 20, 7, -8);
      room.add(wall);
      for (let z = 30; z > -48; z -= 8.8) stripPos.push([side * 19.75, 7, z]);
    }
    const wallStrips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 12, 0.18), new THREE.MeshBasicMaterial({ color: new THREE.Color('#2a9bc0').multiplyScalar(1.3) }), stripPos.length);
    stripPos.forEach(([x, y, z], k) => { m.makeTranslation(x, y, z); wallStrips.setMatrixAt(k, m); });
    room.add(wallStrips);

    // Embedded LED lanes in the central aisle and data packets flowing towards the portal.
    for (const x of [-1.8, 1.8]) {
      const lane = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 72), new THREE.MeshBasicMaterial({ color: new THREE.Color('#38e1ff').multiplyScalar(1.8) }));
      lane.rotation.x = -Math.PI / 2;
      lane.position.set(x, 0.1, -6);
      lane.renderOrder = 3;
      room.add(lane);
    }
    const P = 90;
    const lanes = new Float32Array(P * 2);
    const rand = rng(11);
    for (let i = 0; i < P; i++) lanes.set([[-1.8, 1.8, -0.9, 0.9][i % 4], rand()], i * 2);
    const packetGeo = new THREE.BoxGeometry(0.2, 0.05, 1.0);
    packetGeo.setAttribute('aLane', new THREE.InstancedBufferAttribute(lanes, 2));
    const packets = new THREE.InstancedMesh(packetGeo, packetMaterial(), P);
    packets.frustumCulled = false;
    room.add(packets);
    noReflect(packets);

    // Cabinets: body, server faceplates (6 texture variants), perforated doors, plinths.
    const slots = [];
    for (const side of [-1, 1]) for (let j = 0; j < RACK.rows; j++) for (let i = 0; i < RACK.cols; i++) {
      slots.push({ side, i, j, x: rackX(side, i), z: rackZ(j) });
    }
    const bodyMat = new THREE.MeshPhysicalMaterial({ color: '#121921', metalness: 0.85, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.3 });
    const body = new THREE.InstancedMesh(new THREE.BoxGeometry(RACK.w - 0.04, RACK.h, RACK.d - 0.2), bodyMat, slots.length);   // front left open for the servers
    const doorMat = new THREE.MeshPhysicalMaterial({ map: doorTexture(), metalness: 0.75, roughness: 0.35, transparent: true, opacity: 0.6,
      depthWrite: false, clearcoat: 0.4 });
    const doors = new THREE.InstancedMesh(new THREE.PlaneGeometry(RACK.w - 0.14, RACK.h - 0.24), doorMat, slots.length);
    const VARIANTS = 6;
    const faceGroups = Array.from({ length: VARIANTS }, () => []);
    slots.forEach((sl, k) => {
      m.makeTranslation(sl.x, RACK.h / 2 + 0.12, sl.z - 0.1); body.setMatrixAt(k, m);
      m.makeTranslation(sl.x, RACK.h / 2 + 0.12, sl.z + RACK.d / 2 + 0.06); doors.setMatrixAt(k, m);
      faceGroups[(sl.i * 7 + sl.j * 3 + (sl.side > 0 ? 1 : 0)) % VARIANTS].push(sl);
    });
    room.add(body, doors);
    faceGroups.forEach((group, v) => {
      const { map: fm, emissiveMap } = serverRackTexture(101 + v * 17, `DN-${String(v + 1).padStart(2, '0')}`);
      const mat = new THREE.MeshStandardMaterial({ map: fm, emissiveMap, emissive: '#ffffff', emissiveIntensity: 1.6, roughness: 0.55, metalness: 0.4 });
      const faces = new THREE.InstancedMesh(new THREE.PlaneGeometry(RACK.w - 0.16, RACK.h - 0.3), mat, group.length);
      group.forEach((sl, k) => { m.makeTranslation(sl.x, RACK.h / 2 + 0.12, sl.z + RACK.d / 2 - 0.15); faces.setMatrixAt(k, m); });
      room.add(faces);
    });

    // Neon edges on every cabinet front (red on the failing one) and a light line on the plinth.
    this.alarmSlotIndex = slots.findIndex((sl) => sl.side === 1 && sl.i === 1 && sl.j === 3);
    const edges = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, RACK.h - 0.1, 0.06), new THREE.MeshBasicMaterial({ toneMapped: false }), slots.length * 2);
    const plinths = new THREE.InstancedMesh(new THREE.BoxGeometry(RACK.w - 0.1, 0.035, 0.04), new THREE.MeshBasicMaterial({ toneMapped: false }), slots.length);
    const neon = new THREE.Color('#2ad4ff').multiplyScalar(1.4), neonAlarm = new THREE.Color('#ff3352').multiplyScalar(2);
    slots.forEach((sl, k) => {
      const c = k === this.alarmSlotIndex ? neonAlarm : neon;
      for (const e of [-1, 1]) {
        m.makeTranslation(sl.x + e * (RACK.w / 2 - 0.06), RACK.h / 2 + 0.12, sl.z + RACK.d / 2 + 0.12);
        edges.setMatrixAt(k * 2 + (e > 0 ? 1 : 0), m); edges.setColorAt(k * 2 + (e > 0 ? 1 : 0), c);
      }
      m.makeTranslation(sl.x, 0.16, sl.z + RACK.d / 2 + 0.12); plinths.setMatrixAt(k, m); plinths.setColorAt(k, c);
    });
    room.add(edges, plinths);

    // Log streams: particles rise from the cabinets and flow along the ceiling into the portal.
    const S = 2600;
    const sStart = new Float32Array(S * 3), sSeed = new Float32Array(S * 2);
    for (let i = 0; i < S; i++) {
      const sl = slots[Math.floor(rand() * slots.length)];
      sStart.set([sl.x + (rand() - 0.5) * 1.6, RACK.h + 0.3, sl.z + (rand() - 0.5) * 1.2], i * 3);
      sSeed.set([rand(), 0.05 + rand() * 0.07], i * 2);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sStart, 3));
    sg.setAttribute('aStart', new THREE.BufferAttribute(sStart, 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 2));
    this.streamMat = streamMaterial(PORTAL);
    const streams = new THREE.Points(sg, this.streamMat);
    streams.frustumCulled = false;
    room.add(streams);
    noReflect(streams);

    // Holographic hexagon floor along the central aisle.
    const hex = new THREE.Mesh(new THREE.PlaneGeometry(9, 74), hexFloorMaterial());
    hex.rotation.x = -Math.PI / 2;
    hex.position.set(0, 0.07, -6);
    hex.renderOrder = 2;
    room.add(hex);
    noReflect(hex);

    // Status LEDs (blink in the shader); the failing rack is marked in the second seed.
    const perRack = 8;
    const ledGeo = new THREE.BoxGeometry(0.16, 0.06, 0.03);
    const seeds = new Float32Array(slots.length * perRack * 2);
    const ledM = [];
    slots.forEach((sl, k) => {
      for (let r = 0; r < perRack; r++) {
        ledM.push(new THREE.Matrix4().makeTranslation(sl.x + 0.62, 0.7 + r * 0.55, sl.z + RACK.d / 2 + 0.03));
        seeds.set([rand(), k === this.alarmSlotIndex ? 1 : 0], (k * perRack + r) * 2);
      }
    });
    ledGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 2));
    this.ledMat = ledMaterial();
    const leds = new THREE.InstancedMesh(ledGeo, this.ledMat, ledM.length);
    ledM.forEach((mm, i) => leds.setMatrixAt(i, mm));
    room.add(leds);

    // Overhead: ladder trays, yellow fiber ducts and drops into every other cabinet.
    const rowsSides = [];
    for (const side of [-1, 1]) for (let j = 0; j < RACK.rows; j++) rowsSides.push({ side, j });
    const rowLen = RACK.cols * RACK.pitchX;
    const trayMat = new THREE.MeshStandardMaterial({ color: '#1a2129', metalness: 0.9, roughness: 0.35 });
    const ductMat = new THREE.MeshStandardMaterial({ color: '#e7ad12', metalness: 0.05, roughness: 0.45 });
    const trays = new THREE.InstancedMesh(new THREE.BoxGeometry(rowLen, 0.08, 0.9), trayMat, rowsSides.length);
    const ducts = new THREE.InstancedMesh(new THREE.BoxGeometry(rowLen, 0.32, 0.36), ductMat, rowsSides.length);
    const drops = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.75, 0.22), ductMat, rowsSides.length * 3);
    rowsSides.forEach(({ side, j }, k) => {
      const cx = side * (RACK.x0 + rowLen / 2);
      m.makeTranslation(cx, RACK.h + 0.95, rackZ(j)); trays.setMatrixAt(k, m);
      m.makeTranslation(cx, RACK.h + 1.45, rackZ(j) - 0.2); ducts.setMatrixAt(k, m);
      for (let d = 0; d < 3; d++) { m.makeTranslation(rackX(side, d * 2 + 1), RACK.h + 0.95, rackZ(j) - 0.2); drops.setMatrixAt(k * 3 + d, m); }
    });
    room.add(trays, ducts, drops);

    // Row signage facing the central aisle.
    // One draw call for all plates, one for all lamps and one batched text for every label.
    const signs = rowsSides.filter(({ j }) => j % 2 === 0);
    const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.85, 0.06),
      new THREE.MeshStandardMaterial({ color: '#0d141c', metalness: 0.6, roughness: 0.4 }), signs.length);
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.05, 0.07), new THREE.MeshBasicMaterial({ color: new THREE.Color('#38e1ff').multiplyScalar(2) }), signs.length);
    const signText = new BatchedText();
    const qs = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
    signs.forEach(({ side, j }, k) => {
      const base = new THREE.Vector3(side * (RACK.x0 - 0.15), RACK.h + 1.05, rackZ(j));
      qs.setFromAxisAngle(new THREE.Vector3(0, 1, 0), side > 0 ? -Math.PI / 2 : Math.PI / 2);
      const place = (dx, dy, dz) => at.set(dx, dy, dz).applyQuaternion(qs).add(base);
      m.compose(place(0, 0, 0), qs, one); plates.setMatrixAt(k, m);
      m.compose(place(0, -0.45, 0.02), qs, one); lamps.setMatrixAt(k, m);
      const row = `${side > 0 ? 'B' : 'A'}${String(j + 1).padStart(2, '0')}`;
      for (const [str, size, color, dx, anchorX] of [[row, 0.44, '#bff6ff', -0.5, 'center'], ['DataNodes HDFS', 0.17, '#e6eef8', -0.02, 'left']]) {
        const t = label(str, { color, size, billboard: false, anchorX });
        t.position.copy(place(dx, 0.07, 0.045));
        t.quaternion.copy(qs);
        t.updateMatrix();
        signText.addText(t);
      }
    });
    room.add(plates, lamps, signText);
    noReflect(signText);

    // Ceiling fixtures with soft volumetric beams, and dust in the light.
    // All ceiling fixtures share one instanced box (scaled per instance); all beams one instanced cone.
    const fixtures = [];
    const beamZ = [];
    for (let z = 24; z >= -36; z -= 10) { fixtures.push([0, 10.2, z, 3.4, 0.08, 0.35]); beamZ.push(z); }
    for (const side of [-1, 1]) for (let j = 0; j < RACK.rows - 1; j++) {
      fixtures.push([side * (RACK.x0 + rowLen / 2), 9.6, rackZ(j) - RACK.pitchZ / 2, rowLen - 1, 0.06, 0.22]);
    }
    const fixMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color('#dff4ff').multiplyScalar(2.2) }), fixtures.length);
    const sc = new THREE.Vector3(), id = new THREE.Quaternion();
    fixtures.forEach(([x, y, z, w, h, d], k) => { m.compose(at.set(x, y, z), id, sc.set(w, h, d)); fixMesh.setMatrixAt(k, m); });
    const beams = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 3.6, 10, 40, 1, true), beamMaterial(), beamZ.length);
    beamZ.forEach((z, k) => { m.makeTranslation(0, 5.15, z); beams.setMatrixAt(k, m); });
    room.add(fixMesh, beams);
    noReflect(beams);
    const D = 1400;
    const dpos = new Float32Array(D * 3), dph = new Float32Array(D);
    for (let i = 0; i < D; i++) { dpos.set([(rand() - 0.5) * 34, 1 + rand() * 9, 30 - rand() * 74], i * 3); dph[i] = rand() * 6.28; }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    dg.setAttribute('aPhase', new THREE.BufferAttribute(dph, 1));
    const dust = new THREE.Points(dg, dustMaterial());
    dust.frustumCulled = false;
    room.add(dust);
    noReflect(dust);

    const alarm = slots[this.alarmSlotIndex];
    this.alarmLight = new THREE.PointLight('#ff4d5e', 0, 14, 2);
    this.alarmLight.position.set(alarm.x, RACK.h + 0.4, alarm.z + 1.6);
    room.add(this.alarmLight);
    this.alarmBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 24), new THREE.MeshBasicMaterial({ color: COLORS.red }));
    this.alarmBeacon.position.set(alarm.x, RACK.h + 0.4, alarm.z + 0.6);
    room.add(this.alarmBeacon);
    this.alarmSlot = new THREE.Vector3(alarm.x, 3, alarm.z);
    // Hologram over the failing cabinet: two counter-rotating rings and a tag.
    this.alarmHolo = new THREE.Group();
    this.alarmHolo.position.set(alarm.x, RACK.h + 2.2, alarm.z + 1.2);
    const holoMat = new THREE.MeshBasicMaterial({ color: '#ff4d5e', transparent: true, opacity: 0.85, side: THREE.DoubleSide, toneMapped: false });
    this.holoA = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.03, 8, 80), holoMat);
    this.holoB = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.02, 8, 64), holoMat);
    this.holoA.rotation.x = Math.PI / 2;
    const tag = label('bloque anómalo', { color: '#ff8a95', size: 0.55 });
    tag.position.y = 1.55;
    this.alarmHolo.add(this.holoA, this.holoB, tag);
    this.alarmHolo.visible = false;
    room.add(this.alarmHolo);

    // Falling log lines (the shader loops them; the CPU never touches the buffer again).
    const N = 6000;
    const pos = new Float32Array(N * 3), speed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos.set([(rand() - 0.5) * 36, rand() * 45, 30 - rand() * 74], i * 3);
      speed[i] = 6 + rand() * 16;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    this.rainMat = rainMaterial();
    this.rainPoints = new THREE.Points(g, this.rainMat);
    this.rainPoints.frustumCulled = false;
    room.add(this.rainPoints);
    noReflect(this.rainPoints);

    // Wall-mounted displays with the real message templates of HDFS (Loghub), scrolling.
    if (Object.keys(this.data.event_labels).length) {
      const bezelMat = new THREE.MeshPhysicalMaterial({ color: '#05080c', metalness: 0.6, roughness: 0.25, clearcoat: 1 });
      for (const side of [-1, 1]) {
        const tex = templateScreen(this.data.event_labels);
        const screen = new THREE.Group();
        screen.position.set(side * 14.5, 11.6, -30);
        screen.rotation.y = -side * 0.42;
        const bezel = new THREE.Mesh(new THREE.BoxGeometry(11.4, 6.0, 0.25), bezelMat);
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 5.6), new THREE.MeshBasicMaterial({ map: tex }));
        panel.position.z = 0.13;
        const cap = label('plantillas reales de mensajes de HDFS · Loghub', { color: '#e6eef8', size: 0.5, billboard: false });
        cap.position.set(0, -3.45, 0.13);
        const mount = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4, 0.2), bezelMat);
        mount.position.set(0, 4.8, -0.2);
        screen.add(bezel, panel, cap, mount);
        room.add(screen);
        this.screens.push(tex);
      }
    }
  }

  buildPortal() {
    const portal = new THREE.Group();
    portal.position.copy(PORTAL);
    const metal = new THREE.MeshPhysicalMaterial({ color: '#8fa3b8', metalness: 1, roughness: 0.22, clearcoat: 0.6 });
    const frame = new THREE.Mesh(new THREE.TorusGeometry(8.4, 0.55, 32, 160), metal);
    this.portalRing = new THREE.Mesh(new THREE.TorusGeometry(7.7, 0.12, 16, 160), new THREE.MeshBasicMaterial({ color: COLORS.cyan.clone().multiplyScalar(2.2) }));
    this.portalInner = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.07, 8, 120), new THREE.MeshBasicMaterial({ color: COLORS.magenta.clone().multiplyScalar(2) }));
    // segmented bolts around the frame
    const bolts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.3, 0.9), metal, 24);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
      m.compose(p.set(Math.cos(a) * 8.4, Math.sin(a) * 8.4, 0), q, s);
      bolts.setMatrixAt(k, m);
    }
    this.portalMat = portalMaterial();
    const vortex = new THREE.Mesh(new THREE.CircleGeometry(7.7, 96), this.portalMat);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4, 0.6, 48), metal);
    base.position.y = -PORTAL.y + 0.3;
    const title = label('PCA · subespacio normal', { color: '#d9fbff', size: 1.05 });
    title.position.set(0, 10.6, 0);
    portal.add(frame, bolts, this.portalRing, this.portalInner, vortex, base, title);
    this.scene.add(portal);

    // Warp streaks between the portal and the galaxy, visible only while crossing.
    const N = 1600;
    const pos = new Float32Array(N * 3);
    const rand = rng(5);
    for (let i = 0; i < N; i++) {
      const a = rand() * Math.PI * 2, r = 5 + rand() * 14;
      pos.set([Math.cos(a) * r, PORTAL.y + Math.sin(a) * r, PORTAL.z - rand() * 150], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.warpMat = warpMaterial();
    const warp = new THREE.Points(g, this.warpMat);
    warp.frustumCulled = false;
    this.scene.add(warp);
  }

  // ---------------------------------------------------------------- galaxy
  buildGalaxy() {
    const { n, anomalous, counts, pc } = this.data.vectors;
    const galaxy = new THREE.Group();
    galaxy.position.copy(GALAXY);
    this.galaxy = galaxy;
    this.scene.add(galaxy);

    const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 48, 32), nebulaMaterial());
    sky.renderOrder = -1;
    galaxy.add(sky);
    const N = 4500, spos = new Float32Array(N * 3), sdat = new Float32Array(N * 2);
    const rand = rng(3);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(320 + rand() * 300);
      spos.set([v.x, v.y, v.z], i * 3);
      sdat.set([1 + Math.pow(rand(), 6) * 7, rand()], i * 2);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(spos, 3));
    sg.setAttribute('aStar', new THREE.BufferAttribute(sdat, 2));
    const stars = new THREE.Points(sg, starMaterial());
    stars.frustumCulled = false;
    galaxy.add(stars);

    const glow = new THREE.PointLight('#7fdcff', 500, 140, 1.5);
    glow.position.set(0, 36, 10);
    const rim = new THREE.PointLight('#ff5cf0', 260, 120, 1.6);
    rim.position.set(-30, 10, -30);
    galaxy.add(glow, rim);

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
        segs.push({ x: gx, y: y + sh / 2, z: gz, h: sh, j, i, anomalous: anomalous[i] / n[i] >= 0.5 });
        y += sh;
      });
      this.cityTop.set([gx, h + 0.7, gz], i * 3);
    }
    const towerMat = new THREE.MeshPhysicalMaterial({ roughness: 0.25, metalness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15, transparent: true });
    this.towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 1, 1.1), towerMat, segs.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const c = new THREE.Color();
    segs.forEach((sgm, k) => {
      m.compose(p.set(sgm.x, sgm.y, sgm.z), q, s.set(1, Math.max(sgm.h - 0.04, 0.02), 1));   // thin gap between floors
      this.towers.setMatrixAt(k, m);
      if (sgm.anomalous) c.setHSL(0.05 + (sgm.j / 29) * 0.05, 0.9, 0.5);
      else c.setHSL(0.5 + (sgm.j / 29) * 0.12, 0.75, 0.36);
      this.towers.setColorAt(k, c);
    });
    this.segVec = Int32Array.from(segs, (sg) => sg.i);
    this.segBase = Float32Array.from(this.towers.instanceColor.array);
    galaxy.add(this.towers);

    // One glass-like sphere per distinct vector; its size grows with the blocks that share it.
    const sphereGeo = new THREE.IcosahedronGeometry(1, 4);
    this.flags = new THREE.InstancedBufferAttribute(new Float32Array(this.n), 1);
    sphereGeo.setAttribute('aFlag', this.flags);
    this.sphereMat = sphereMaterial();
    this.points = new THREE.InstancedMesh(sphereGeo, this.sphereMat, this.n);
    this.points.frustumCulled = false;
    for (let i = 0; i < this.n; i++) this.points.setColorAt(i, COLORS.cyan);
    this.scale = Float32Array.from(n, (v) => 0.22 + 0.17 * Math.log10(v + 1));
    galaxy.add(this.points);

    this.pcaPos = new Float32Array(this.n * 3);
    this.axisPick = [0, 1, 2];   // components on the horizontal X, horizontal Z and vertical Y axes
    this.fillPcaPos();

    // Global log scale for the residual heights, shared by every variant so that switching is honest.
    let lo = Infinity, hi = -Infinity;
    for (const v of Object.values(this.data.variants)) {
      const tables = [{ spe: v.spe, q: v.q }, ...Object.values(v.by_k ?? {})];
      for (const t of tables) {
        for (const x of t.spe) { const l = Math.log10(Math.max(x, 1e-7)); lo = Math.min(lo, l); hi = Math.max(hi, l); }
        for (const x of t.q) { const l = Math.log10(Math.max(x, 1e-7)); lo = Math.min(lo, l); hi = Math.max(hi, l); }
      }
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
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2 * L, 12), new THREE.MeshBasicMaterial({ color: col }));
      shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.4, 24), new THREE.MeshBasicMaterial({ color: col }));
      tip.position.copy(dir).multiplyScalar(L);
      tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const t = label(`CP${k + 1} · ${pct(k)} %`, { color: col, size: 1.5 });
      (this.axisLabels ??= []).push(t);
      t.position.copy(dir).multiplyScalar(L + 3).add(new THREE.Vector3(0, 2.2, 0));
      const sub = label(AXIS_MEANING[k], { color: '#e4ecf7', size: 1.0 });
      (this.axisSubs ??= []).push(sub);
      sub.position.copy(dir).multiplyScalar(L + 3).add(new THREE.Vector3(0, 0.6, 0));
      this.axes.add(shaft, tip, t, sub);
    });
    galaxy.add(this.axes);

    // Normal subspace floor, residual threads and the Q ceiling.
    const size = R * 1.9;
    this.floor = new THREE.Group();
    const fplane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), gridMaterial('#38e1ff', { scan: 1, density: 22 }));
    fplane.rotation.x = -Math.PI / 2;
    const flabel = label('subespacio normal · primeros k componentes', { color: '#9ff0ff', size: 1.3 });
    flabel.position.set(0, 1.2, size / 2 + 2);
    this.floor.add(fplane, flabel);
    galaxy.add(this.floor);

    const tg = new LineSegmentsGeometry();
    tg.setPositions(new Float32Array(this.n * 6));
    tg.setColors(new Float32Array(this.n * 6));
    this.threadMat = new LineMaterial({ vertexColors: true, linewidth: 1.2, transparent: true, opacity: 0.6, depthWrite: false,
      blending: THREE.AdditiveBlending, worldUnits: false });
    this.threads = new LineSegments2(tg, this.threadMat);
    this.threads.frustumCulled = false;
    galaxy.add(this.threads);

    this.ceiling = new THREE.Group();
    const cplane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), gridMaterial('#ff4d5e', { scan: 0.8, density: 30, opacity: 1, fill: 0.16 }));
    cplane.rotation.x = -Math.PI / 2;
    const cedge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(size, size)), new THREE.LineBasicMaterial({ color: '#ff6b78' }));
    cedge.rotation.x = -Math.PI / 2;
    const clabel = label('umbral Q', { color: '#ff9aa3', size: 1.6 });
    clabel.position.set(size / 2 - 3, 1.8, size / 2);
    this.ceiling.add(cplane, cedge, clabel);
    galaxy.add(this.ceiling);

    // Shockwave of the arrival burst.
    this.shock = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 12, 160),
      new THREE.MeshBasicMaterial({ color: '#7fe9ff', transparent: true, opacity: 0, toneMapped: false }));
    this.shock.rotation.x = Math.PI / 2;
    this.shock.visible = false;
    galaxy.add(this.shock);
    this.shockT = 1;

    // The 29 event columns of the raw-count variant as a floating strip; E2 can be ejected.
    this.strip = new THREE.Group();
    this.strip.position.set(-4, 29, -18);
    this.e2Index = this.data.events.indexOf('E2');
    this.data.events.forEach((e, j) => {
      const isE2 = j === this.e2Index;
      const col = isE2 ? '#ff5cf0' : '#38e1ff';
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.25, 3.2, 0.35), new THREE.MeshPhysicalMaterial({
        color: col, emissive: col, emissiveIntensity: isE2 ? 1.4 : 0.5, metalness: 0.2, roughness: 0.2, clearcoat: 1, transparent: true, opacity: 0.85 }));
      slab.position.x = (j - 14) * 1.55;
      const t = label(e, { color: isE2 ? '#ffd1fb' : '#bfefff', size: 0.5 });
      t.position.set(slab.position.x, -2.3, 0.2);
      this.strip.add(slab, t);
      if (isE2) { this.e2Slab = slab; this.e2Label = t; }
    });
    const stripTitle = label('las 29 columnas de conteos que usa el detector', { color: '#dde7f3', size: 0.95 });
    stripTitle.position.set(0, 2.9, 0);
    this.strip.add(stripTitle);
    this.strip.visible = false;
    this.e2Out = 0; this.e2Target = 0;
    galaxy.add(this.strip);

    // Selection halo.
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 12, 96), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.halo.visible = false;
    galaxy.add(this.halo);

    this.show({ towers: true });
    this.paint();
  }

  // ---------------------------------------------------------------- state changes
  height(spe) {
    return ((Math.log10(Math.max(spe, 1e-7)) - this.logLo) / (this.logHi - this.logLo)) * H_MAX;
  }

  // ---- k per variant (the sliders): SPE and Q come from the exported per-k tables
  currentK() { return this.kOverride ?? this.data.variants[this.variant].k; }
  table() {
    const v = this.data.variants[this.variant];
    return v.by_k?.[this.currentK()] ?? { spe: v.spe, q: v.q };
  }
  currentSpe() { return this.table().spe; }
  canChooseK() { return !!this.data.variants[this.variant].by_k; }

  setK(k) {
    this.kOverride = k === this.data.variants[this.variant].k ? null : k;
    if (this.layout === 'residual') this.setLayout('residual');
    this.flash = 1;
    this.paint();
  }

  // ---- axes of the PCA view
  fillPcaPos() {
    const pc = this.data.vectors.pc, [a, b, c] = this.axisPick;
    for (let i = 0; i < this.n; i++) this.pcaPos.set([pc[i][a] * R, pc[i][c] * R, pc[i][b] * R], i * 3);
  }

  setAxes(pick) {
    this.axisPick = pick;
    this.fillPcaPos();
    const pv = this.data.pc_var;
    pick.forEach((comp, k) => {
      this.axisLabels[k].text = `CP${comp + 1} · ${(100 * pv[comp]).toFixed(1)} %`;
      this.axisSubs[k].text = AXIS_MEANING[comp];
      this.axisLabels[k].sync(); this.axisSubs[k].sync();
    });
    if (this.layout === 'pca' || this.layout === 'residual') this.setLayout(this.layout);
  }

  // ---- highlight a subset of footprints (towers and spheres); null clears it
  setHighlight(match) {
    this.highlight = match;
    const col = this.towers.instanceColor.array, base = this.segBase;
    for (let k = 0; k < this.segVec.length; k++) {
      const on = !match || match(this.segVec[k]);
      const f = on ? 1 : 0.14;
      col[k * 3] = base[k * 3] * f; col[k * 3 + 1] = base[k * 3 + 1] * f; col[k * 3 + 2] = base[k * 3 + 2] * f;
    }
    this.towers.instanceColor.needsUpdate = true;
    this.paint();
  }

  residualPos() {
    const spe = this.currentSpe();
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
    this.kOverride = null;
    if (this.layout === 'residual') this.setLayout('residual');
    this.paint();
  }

  setAlpha(index) { if (index !== this.alphaIndex) this.flash = 1; this.alphaIndex = index; this.paint(); }

  /** Arrival: every sphere starts at the centre and bursts out to its tower, with a shockwave. */
  burst(delay = 0) {
    for (let i = 0; i < this.n; i++) this.cur.set([0, 14, 0], i * 3);
    this.setLayout(this.layout);
    this.morph = -delay / 2.2;     // a negative morph holds the spheres at the centre until the camera arrives
    this.shockT = -delay / 1.6;
    this.dirty = true;
  }

  ejectE2(out) { this.e2Target = out ? 1 : 0; }

  /** A point on the Q ceiling, near its front corner, for annotations. */
  ceilingPoint() {
    const half = R * 1.9 / 2 - 7;
    return new THREE.Vector3(half, this.height(this.threshold()), half).add(this.galaxy.position);
  }
  setColoring(mode) { this.coloring = mode; this.paint(); }
  threshold() { return this.table().q[this.alphaIndex]; }

  show(flags) {
    this.visible = { ...this.visible, ...flags };
    this.axes.visible = !!this.visible.axes;
    this.floor.visible = !!this.visible.floor;
    this.threads.visible = !!this.visible.threads;
    this.ceiling.visible = !!this.visible.ceiling;
    this.points.visible = this.visible.points !== false;
  }

  classOf(i) {
    const { n, anomalous } = this.data.vectors;
    const bad = anomalous[i] / n[i] >= 0.5;
    if (this.coloring !== 'detection') return bad ? 'anomalous' : 'normal';
    const flagged = this.currentSpe()[i] > this.threshold();
    if (flagged) return bad ? 'detected' : 'false';
    return bad ? 'missed' : 'quiet';
  }

  paint() {
    const palette = {
      normal: COLORS.cyan, anomalous: COLORS.orange,
      detected: COLORS.gold, false: COLORS.magenta, missed: COLORS.orange, quiet: COLORS.cyanDim,
    };
    const colors = this.threads.geometry.attributes.instanceColorStart.data;
    const dim = COLORS.dimmed ??= new THREE.Color('#1a2a38');
    for (let i = 0; i < this.n; i++) {
      const cls = this.classOf(i);
      const c = this.highlight && !this.highlight(i) ? dim : palette[cls];
      this.points.setColorAt(i, c);
      this.flags.setX(i, cls === 'detected' || cls === 'false' ? 1 : 0);
      const a = colors.array, o = i * 6;
      a[o] = c.r * 0.12; a[o + 1] = c.g * 0.12; a[o + 2] = c.b * 0.12; a[o + 3] = c.r; a[o + 4] = c.g; a[o + 5] = c.b;
    }
    this.points.instanceColor.needsUpdate = true;
    this.flags.needsUpdate = true;
    colors.needsUpdate = true;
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
  /** World position of sphere i once its current morph ends. */
  positionOf(i, out = new THREE.Vector3()) {
    return out.set(this.to[i * 3], this.to[i * 3 + 1], this.to[i * 3 + 2]).add(this.galaxy.position);
  }

  /** Analytic ray-sphere test over the 589 instances: exact and far cheaper than triangle picking. */
  pick(ray) {
    let best = -1, bestT = Infinity;
    const o = this._o.copy(ray.origin).sub(this.galaxy.position), d = ray.direction;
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

  /** Everything that any level may show, so the renderer can compile all programs up front. */
  showAllForWarmUp(on) {
    const groups = [this.room, this.galaxy, this.axes, this.floor, this.threads, this.ceiling, this.strip, this.shock, this.halo,
      this.towers, this.points, this.alarmHolo];
    if (on) this._saved = groups.map((g) => g.visible);
    groups.forEach((g, k) => { g.visible = on ? true : this._saved[k]; });
  }

  setResolution(w, h) {
    this.threadMat.resolution.set(w, h);
    this.mirror.getRenderTarget().setSize(Math.round(w * 0.5), Math.round(h * 0.5));
  }

  // ---------------------------------------------------------------- animation
  update(dt) {
    this.time += dt;
    const t = this.time;

    this.rain += (this.rainTarget - this.rain) * Math.min(1, dt * 2);
    if (this.room.visible) this.updateRoom(dt, t);
    if (this.galaxy.visible || this.dirty) this.updateGalaxy(dt, t);
  }

  updateRoom(dt, t) {
    this.rainMat.uniforms.uOpacity.value = this.rain;
    for (const tex of this.screens) tex.offset.y = (tex.offset.y + dt * 0.035) % 1;

    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    this.alarmLight.intensity = this.alarm ? 90 * pulse : 0;
    this.alarmBeacon.visible = this.alarm || this.calm;
    this.alarmBeacon.material.color.copy(this.calm ? COLORS.gold : COLORS.red);
    this.alarmBeacon.scale.setScalar(this.alarm ? 0.8 + pulse * 0.8 : 1);

    this.portalRing.rotation.z = t * 0.25;
    this.portalInner.rotation.z = -t * 0.6;
    this.alarmHolo.visible = this.alarm;
    if (this.alarm) { this.holoA.rotation.z = t * 1.4; this.holoB.rotation.y = -t * 1.8; this.holoB.rotation.x = t * 0.7; }
  }

  updateGalaxy(dt, t) {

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

    // ceiling flash, shockwave and E2 strip
    this.flash = Math.max(0, (this.flash ?? 0) - dt * 2.5);
    this.ceiling.children[0].material.uniforms.uFlash.value = this.flash;
    if (this.shockT < 1) {
      this.shockT = Math.min(1, this.shockT + dt / 1.6);
      this.shock.visible = this.shockT > 0;
      this.shock.scale.setScalar(1 + this.shockT * 55);
      this.shock.position.y = 14 - this.shockT * 12;
      this.shock.material.opacity = 1 - this.shockT;
    } else this.shock.visible = false;
    this.strip.visible = !!this.visible.strip;
    this.e2Out += (this.e2Target - this.e2Out) * Math.min(1, dt * 2.2);
    if (this.e2Slab) {
      const o = this.e2Out;
      this.e2Slab.position.set((this.e2Index - 14) * 1.55 + o * 4, o * 14, o * 8);
      this.e2Slab.rotation.set(o * 1.2, o * 2.4, o * 0.8);
      this.e2Slab.material.opacity = 0.85 * (1 - o * 0.85);
      this.e2Label.position.set(this.e2Slab.position.x, this.e2Slab.position.y - 2.3, 0.2 + o * 8);
    }
    const goal = this.visible.towersFade ? 0 : 1;
    this.towers.material.opacity += (goal - this.towers.material.opacity) * Math.min(1, dt * 2.5);
    this.towers.visible = !!this.visible.towers && this.towers.material.opacity > 0.03;
  }

  /** Morph step: writes translation + uniform scale straight into the instance buffer (no Matrix4.compose,
   *  no temporary objects) and the thread end points into the line buffer. */
  writeMatrices() {
    const mat = this.points.instanceMatrix.array;
    const tpos = this.threads.geometry.attributes.instanceStart.data;
    const ta = tpos.array, cur = this.cur, from = this.from, to = this.to, n = this.n, morph = this.morph;
    for (let i = 0; i < n; i++) {
      const d = (i / n) * 0.35;
      const k = easeInOut(Math.min(1, Math.max(0, (morph - d) / (1 - 0.35))));
      const i3 = i * 3;
      const x = (cur[i3] = from[i3] + (to[i3] - from[i3]) * k);
      const y = (cur[i3 + 1] = from[i3 + 1] + (to[i3 + 1] - from[i3 + 1]) * k);
      const z = (cur[i3 + 2] = from[i3 + 2] + (to[i3 + 2] - from[i3 + 2]) * k);
      const sc = this.scale[i], o = i * 16;
      mat[o] = sc; mat[o + 1] = 0; mat[o + 2] = 0; mat[o + 3] = 0;
      mat[o + 4] = 0; mat[o + 5] = sc; mat[o + 6] = 0; mat[o + 7] = 0;
      mat[o + 8] = 0; mat[o + 9] = 0; mat[o + 10] = sc; mat[o + 11] = 0;
      mat[o + 12] = x; mat[o + 13] = y; mat[o + 14] = z; mat[o + 15] = 1;
      const t = i * 6;
      ta[t] = x; ta[t + 1] = 0; ta[t + 2] = z; ta[t + 3] = x; ta[t + 4] = y; ta[t + 5] = z;
    }
    this.points.instanceMatrix.needsUpdate = true;
    tpos.needsUpdate = true;
  }

}
