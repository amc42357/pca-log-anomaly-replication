// 3D annotations anchored to real objects of the scene (a sphere, a tower, the ceiling): a pulsing ring on the
// anchor, a leader line and a glass panel that faces the camera and keeps a constant size on screen.
import * as THREE from 'three';
import { Text } from 'troika-three-text';

const FONT = 'fonts/inter-latin-600-normal.woff';
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

function text(str, size, color, maxWidth) {
  const t = new Text();
  Object.assign(t, { text: str, font: FONT, fontSize: size, color, anchorX: 'left', anchorY: 'top', maxWidth, lineHeight: 1.25 });
  t.material.depthTest = false;
  t.material.toneMapped = false;
  t.renderOrder = 20;
  return t;
}

export class Callouts {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.clock = 0;
    this._ndc = new THREE.Vector3();
    this._tip = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._edge = new THREE.Vector3();
  }

  clear() {
    for (const it of this.items) {
      this.scene.remove(it.root);
      it.root.traverse((o) => { if (o instanceof Text) o.dispose(); else { o.geometry?.dispose(); o.material?.dispose(); } });
    }
    this.items = [];
  }

  /** list: [{ anchor: Vector3, title, body, color, offset: Vector3 }]; delay: seconds before the first appears. */
  set(list, delay = 0) {
    this.clear();
    list.forEach((c, k) => this.add({ ...c, slot: k, slots: list.length }, this.clock + delay + k * 0.55));
  }

  add({ anchor, title, body = '', color = '#38e1ff', slot = 0, slots = 1 }, start) {
    const root = new THREE.Group();
    const col = new THREE.Color(color);

    // anchor ring (billboard) and leader line
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, depthTest: false, toneMapped: false }));
    ring.renderOrder = 19;
    ring.position.copy(anchor);
    const end = anchor.clone();
    const lineGeo = new THREE.BufferGeometry().setFromPoints([anchor, anchor.clone()]);
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: col, transparent: true, depthTest: false, toneMapped: false }));
    line.renderOrder = 19;

    // panel: title, body, glass background and accent bar
    const panel = new THREE.Group();
    panel.position.copy(end);
    const t1 = text(title, 1.15, color, 19);
    const t2 = text(body, 0.84, '#e1e9f4', 19);
    t1.position.set(0.9, 0.55, 0.01);
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#030912', transparent: true, opacity: 0.93, depthTest: false }));
    bg.renderOrder = 18;
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 1), new THREE.MeshBasicMaterial({ color: col, depthTest: false, toneMapped: false }));
    bar.renderOrder = 19;
    const border = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)),
      new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthTest: false, toneMapped: false }));
    border.renderOrder = 19;
    panel.add(bg, border, bar, t1, t2);
    const layout = () => {
      const b1 = t1.textRenderInfo?.blockBounds, b2 = t2.textRenderInfo?.blockBounds;
      if (!b1 || (body && !b2)) return;
      const h1 = b1[3] - b1[1], w1 = b1[2] - b1[0];
      t2.position.set(0.9, 0.55 - h1 - 0.25, 0.01);
      const h = h1 + (body ? 0.25 + (b2[3] - b2[1]) : 0) + 1.1, w = Math.max(w1, body ? b2[2] - b2[0] : 0) + 1.8;
      bg.scale.set(w, h, 1); bg.position.set(w / 2, 1.1 - h / 2, 0);
      border.scale.copy(bg.scale); border.position.copy(bg.position);
      bar.scale.set(1, h, 1); bar.position.set(0.08, 1.1 - h / 2, 0.005);
    };
    t1.sync(layout); t2.sync(layout);

    root.add(ring, line, panel);
    root.visible = false;
    this.scene.add(root);
    this.items.push({ root, ring, line, panel, bg, anchor, end, start, slot, slots });
  }

  update(dt, camera) {
    this.clock += dt;
    for (const it of this.items) {
      const k = Math.min(1, Math.max(0, (this.clock - it.start) / 0.7));
      it.root.visible = k > 0;
      if (!k) continue;
      const e = easeOut(k);
      // Panel position in screen space: a free column right of the anchor, one row per annotation, never off-screen
      // and never under the side panel. Then back to 3D at the anchor's depth.
      const ndc = this._ndc.copy(it.anchor).project(camera);
      // rows spread over the free height (top 0.72 to bottom -0.5 in NDC) so taller panels never overlap
      const rowY = it.slots === 1 ? 0.45 : 0.72 - it.slot * (1.22 / Math.max(it.slots - 1, 1));
      const x = Math.min(Math.max(ndc.x + 0.16, -0.18), 0.38);
      it.end.set(x, rowY, ndc.z).unproject(camera);
      // Keep the whole panel on screen: measure its right edge in NDC and slide it left if it overflows.
      const width = it.bg.scale.x * (camera.position.distanceTo(it.end) / 40);
      this._right.setFromMatrixColumn(camera.matrixWorld, 0);
      const edge = this._edge.copy(it.end).addScaledVector(this._right, width).project(camera);
      if (edge.x > 0.97) it.end.set(Math.max(-0.2, x - (edge.x - 0.97)), rowY, ndc.z).unproject(camera);
      it.panel.position.copy(it.end);
      // the leader grows first, then the panel unfolds
      const tip = this._tip.copy(it.anchor).lerp(it.end, Math.min(1, e * 1.6));
      const pos = it.line.geometry.attributes.position;
      pos.setXYZ(1, tip.x, tip.y, tip.z); pos.needsUpdate = true;
      const scale = camera.position.distanceTo(it.end) / 40;   // constant size on screen
      it.panel.quaternion.copy(camera.quaternion);
      it.panel.scale.setScalar(scale * Math.max(0.001, (e - 0.35) / 0.65));
      it.ring.quaternion.copy(camera.quaternion);
      const rs = camera.position.distanceTo(it.anchor) / 50 * (1 + 0.25 * Math.sin(this.clock * 4));
      it.ring.scale.setScalar(rs);
    }
  }

  restartClock() { this.clock = 0; }
}

/** Holographic 3D scoreboard: for each metric, the paper and the replication as two glowing bars. */
export function scoreboard(rows) {
  const g = new THREE.Group();
  const W = 2.6, GAP = 9;
  const bars = [];
  rows.forEach((r, k) => {
    const x = (k - (rows.length - 1) / 2) * GAP;
    const max = Math.max(r.paper, r.repl) || 1;
    [['paper', '#8ea3bf', -1.8], ['repl', r.match ? '#ffc247' : '#ff5cf0', 1.8]].forEach(([key, color, dx]) => {
      const h = 2.5 + 12.5 * (r[key] / max);
      const mat = new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: key === 'repl' ? 0.9 : 0.25,
        metalness: 0.2, roughness: 0.15, transmission: 0, clearcoat: 1, transparent: true, opacity: 0.92 });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(W, 1, W), mat);
      bar.position.set(x + dx, 0, 0);
      bar.userData = { h, delay: k * 0.25 + (key === 'repl' ? 0.35 : 0) };
      g.add(bar);
      bars.push(bar);
      const v = text(r[`${key}Label`], 0.78, key === 'paper' ? '#dde7f3' : color, 10);
      v.anchorX = 'center'; v.anchorY = 'bottom';
      v.position.set(x + dx, h + 0.5, 0);
      v.userData.isValue = true; v.userData.h = h;
      g.add(v);
      v.sync();
    });
    const name = text(r.name, 0.88, '#eef4fb', 7);
    name.anchorX = 'center'; name.anchorY = 'top'; name.textAlign = 'center';
    name.position.set(x, -0.8, 0);
    name.sync();
    g.add(name);
  });
  const legend = text('gris: artículo · oro: réplica que coincide · magenta: réplica que no coincide', 0.85, '#dde7f3', 60);
  legend.anchorX = 'center';
  legend.position.set(0, 19.5, 0);
  legend.sync();
  g.add(legend);
  g.userData.t = 0;
  g.userData.update = (dt, camera) => {
    g.userData.t += dt;
    for (const b of bars) {
      const k = easeOut(Math.min(1, Math.max(0, (g.userData.t - b.userData.delay) / 1.2)));
      b.scale.y = Math.max(0.001, b.userData.h * k);
      b.position.y = (b.userData.h * k) / 2;
    }
    g.children.forEach((c) => { if (c instanceof Text) c.quaternion.copy(camera.quaternion); });
  };
  return g;
}
