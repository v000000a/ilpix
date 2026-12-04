import {TILE, TILE_PIXELS} from './raster.js';
// A bounded cache and dirty tiles avoid redrawing a million pixels on each move.
const surfaces = new Map(), MAX_SURFACES = 10;
const image = new ImageData(TILE, TILE), imagePixels = new Uint32Array(image.data.buffer);
export function surface(frame) {
  let cached = surfaces.get(frame);
  if (!cached) { const canvas = document.createElement('canvas'); canvas.width = frame.width; canvas.height = frame.height; cached = {canvas, revision: -1}; surfaces.set(frame, cached); }
  const context = cached.canvas.getContext('2d');
  if (cached.revision !== frame.revision) {
    const keys = cached.revision < 0 ? frame.tiles.keys() : frame.dirty;
    for (const key of keys) { const tile = frame.tiles.get(key); imagePixels.fill(0); if (tile) imagePixels.set(tile); context.putImageData(image, key % frame.columns * TILE, Math.floor(key / frame.columns) * TILE); }
    frame.dirty.clear(); cached.revision = frame.revision;
  }
  surfaces.delete(frame); surfaces.set(frame, cached);
  while (surfaces.size > MAX_SURFACES) surfaces.delete(surfaces.keys().next().value);
  return cached.canvas;
}
export function draw(target, frame, prevFrame = null) {
  const c = target.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, target.width, target.height);

  if (prevFrame) {
    const sourcePrev = surface(prevFrame);
    c.save();
    c.globalAlpha = 0.3;
    c.drawImage(sourcePrev, 0, 0, target.width, target.height);
    c.restore();
  }

  const source = surface(frame);
  c.drawImage(source, 0, 0, target.width, target.height);
}
