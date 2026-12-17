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
  if (glow) { t.outlineWidth = size * 0.12; t.outlineBlur = size * 0.35; t.outlineColor = glow; t.outlineOpacity = 0.55; }
  t.material.toneMapped = false;
  t.sync();
  if (billboard) billboards.add(t);
  return t;
}

export function faceCamera(camera) {
  for (const t of billboards) if (t.parent?.visible !== false) t.quaternion.copy(camera.quaternion);
}
