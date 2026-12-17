// Procedural textures drawn on canvases: no image files to download, and the detail stays sharp.
// A seeded generator keeps every load identical.
import * as THREE from 'three';

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { srgb = true, repeat = [1, 1], anisotropy = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = anisotropy;
  return t;
}

/** Raised-floor tiles (60 cm): seams, speckle and, in the cold aisle, perforated tiles. Map + roughness. */
export function floorTextures() {
  const S = 1024, tiles = 4, step = S / tiles;
  const [c, x] = canvas(S, S);
  const [r, rx] = canvas(S, S);
  const rand = rng(7);
  x.fillStyle = '#1b2128'; x.fillRect(0, 0, S, S);
  rx.fillStyle = '#7a7a7a'; rx.fillRect(0, 0, S, S);
  for (let i = 0; i < tiles; i++) {
    for (let j = 0; j < tiles; j++) {
      const shade = 22 + Math.floor(rand() * 6);
      x.fillStyle = `rgb(${shade},${shade + 5},${shade + 11})`;
      x.fillRect(i * step + 3, j * step + 3, step - 6, step - 6);
      const perforated = (i + j) % 3 === 0;
      if (perforated) {
        x.fillStyle = '#0b0f14';
        rx.fillStyle = '#c8c8c8';
        for (let a = 0; a < 18; a++) for (let b = 0; b < 18; b++) {
          const px = i * step + 22 + a * ((step - 44) / 17), py = j * step + 22 + b * ((step - 44) / 17);
          x.beginPath(); x.arc(px, py, 2.6, 0, Math.PI * 2); x.fill();
          rx.beginPath(); rx.arc(px, py, 2.6, 0, Math.PI * 2); rx.fill();
        }
      }
    }
  }
  // seams and speckle
  x.strokeStyle = '#06090d'; x.lineWidth = 6;
  for (let i = 0; i <= tiles; i++) {
    x.beginPath(); x.moveTo(i * step, 0); x.lineTo(i * step, S); x.stroke();
    x.beginPath(); x.moveTo(0, i * step); x.lineTo(S, i * step); x.stroke();
  }
  for (let k = 0; k < 9000; k++) {
    const v = Math.floor(rand() * 40);
    x.fillStyle = `rgba(${v + 40},${v + 48},${v + 58},0.18)`;
    x.fillRect(rand() * S, rand() * S, 1.5, 1.5);
    rx.fillStyle = `rgba(${90 + v},${90 + v},${90 + v},0.25)`;
    rx.fillRect(rand() * S, rand() * S, 3, 3);
  }
  return { map: toTexture(c, { repeat: [40, 40] }), roughnessMap: toTexture(r, { srgb: false, repeat: [40, 40] }) };
}

/** Perforated steel door: hexagonal mesh pattern over a dark frame. */
export function doorTexture() {
  const W = 256, H = 576;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#0d1218'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#1d252f';
  const r = 3.2, dx = 9, dy = 7.8;
  for (let row = 0; row * dy < H - 40; row++) {
    for (let col = 0; col * dx < W - 30; col++) {
      const px = 18 + col * dx + (row % 2 ? dx / 2 : 0), py = 24 + row * dy;
      x.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        x.lineTo(px + r * Math.cos(a), py + r * Math.sin(a));
      }
      x.fill();
    }
  }
  // frame, hinges and handle
  x.strokeStyle = '#2a3542'; x.lineWidth = 10; x.strokeRect(5, 5, W - 10, H - 10);
  x.fillStyle = '#3a4756'; x.fillRect(W - 26, H / 2 - 50, 10, 100);
  x.fillStyle = '#7c8a99'; x.fillRect(W - 24, H / 2 - 40, 6, 80);
  return toTexture(c, { repeat: [1, 1] });
}

/** Front of a 42U rack filled with servers: 1U/2U/4U faceplates, drive bays, vents and asset tags. */
export function serverRackTexture(seed, rackName) {
  const W = 256, H = 576, U = H / 42;
  const [c, x] = canvas(W, H);
  const [e, ex] = canvas(W, H);
  const rand = rng(seed);
  x.fillStyle = '#05080b'; x.fillRect(0, 0, W, H);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  // rails with U markings
  x.fillStyle = '#20272f'; x.fillRect(0, 0, 14, H); x.fillRect(W - 14, 0, 14, H);
  x.fillStyle = '#3c4652';
  for (let u = 0; u < 42; u++) x.fillRect(4, u * U + U / 2, 6, 1);
  let u = 1;
  while (u < 41) {
    const size = [1, 1, 1, 2, 2, 2, 4][Math.floor(rand() * 7)];
    if (u + size > 41) break;
    if (rand() < 0.12) { u += size; continue; }   // empty slot with a blanking panel
    const y = u * U, h = size * U - 1.5;
    const tone = 28 + Math.floor(rand() * 18);
    const grad = x.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, `rgb(${tone + 14},${tone + 18},${tone + 24})`);
    grad.addColorStop(1, `rgb(${tone - 6},${tone - 4},${tone})`);
    x.fillStyle = grad; x.fillRect(16, y, W - 32, h);
    // drive bays
    const bays = size === 1 ? 8 : 12, rows = size >= 2 ? 2 : 1;
    for (let rr = 0; rr < rows; rr++) for (let b = 0; b < bays; b++) {
      const bx = 22 + b * ((W - 110) / bays), by = y + 2 + rr * (h / rows);
      x.fillStyle = '#11161c'; x.fillRect(bx, by, (W - 120) / bays, h / rows - 3);
      x.fillStyle = '#56606b'; x.fillRect(bx + 1, by + 1, 2, h / rows - 5);
      if (rand() < 0.7) { ex.fillStyle = rand() < 0.85 ? '#28ff8c' : '#ffb000'; ex.fillRect(bx + 4, by + 2, 2, 2); }
    }
    // vents
    x.fillStyle = '#0a0d11';
    for (let v = 0; v < 10; v++) x.fillRect(W - 84 + v * 6, y + 3, 3, h - 6);
    // power LED and handles
    ex.fillStyle = '#3ad7ff'; ex.fillRect(W - 24, y + h / 2 - 1, 3, 3);
    x.fillStyle = '#9aa6b2'; x.fillRect(18, y + 2, 2, h - 4); x.fillRect(W - 20, y + 2, 2, h - 4);
    u += size;
  }
  // asset tag of the rack
  x.fillStyle = '#e8eef5'; x.fillRect(W / 2 - 38, 4, 76, 14);
  x.fillStyle = '#0b1118'; x.font = '700 11px "JetBrains Mono", Menlo, monospace'; x.textAlign = 'center';
  x.fillText(rackName, W / 2, 15);
  return { map: toTexture(c), emissiveMap: toTexture(e) };
}

/** Yellow fiber duct and black ladder tray seen from below and from the side. */
export function trayTexture() {
  const [c, x] = canvas(64, 256);
  x.fillStyle = '#0c0f12'; x.fillRect(0, 0, 64, 256);
  x.fillStyle = '#1e242b';
  for (let k = 0; k < 256; k += 16) x.fillRect(0, k, 64, 4);
  return toTexture(c, { repeat: [1, 8] });
}
