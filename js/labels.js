// Crisp 3D text with signed distance fields (troika-three-text): sharp at any distance, unlike canvas sprites.
import { Text } from 'troika-three-text';

const FONT = 'fonts/inter-latin-600-normal.woff';
export const billboards = new Set();

/** A label in world units. ``billboard`` turns it to face the camera every frame. */
export function label(text, { color = '#eaf3ff', size = 1, glow = null, billboard = true, anchorX = 'center', anchorY = 'middle', maxWidth } = {}) {
  const t = new Text();
  t.text = text;
  t.font = FONT;
  t.fontSize = size;
  t.color = color;
  t.anchorX = anchorX;
  t.anchorY = anchorY;
  t.letterSpacing = 0.01;
  if (maxWidth) t.maxWidth = maxWidth;
  // A thin dark outline keeps the text readable over bright objects; a soft glow only when asked.
  t.outlineWidth = size * 0.06; t.outlineColor = '#02060c'; t.outlineOpacity = 0.85;
  if (glow) { t.outlineBlur = size * 0.25; t.outlineColor = glow; t.outlineOpacity = 0.35; }
  t.userData.size = size;
  t.material.toneMapped = false;
  t.sync();
  if (billboard) billboards.add(t);
  return t;
}

const _p = { x: 0, y: 0, z: 0 };
/** Billboards face the camera and keep a readable size on screen: they shrink when the camera is close
 *  (no giant blurred label) and grow a little when it is far. */
export function faceCamera(camera) {
  const c = camera.position;
  for (const t of billboards) {
    if (t.parent?.visible === false) continue;
    t.quaternion.copy(camera.quaternion);
    const e = t.matrixWorld.elements;
    _p.x = e[12] - c.x; _p.y = e[13] - c.y; _p.z = e[14] - c.z;
    const d = Math.sqrt(_p.x * _p.x + _p.y * _p.y + _p.z * _p.z);
    t.scale.setScalar(Math.min(1.6, Math.max(0.35, d / 55)));
  }
}
