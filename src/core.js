import {Raster} from './raster.js';
export const inside = (f, x, y) => x >= 0 && y >= 0 && x < f.width && y < f.height;
export function dot(f, x, y, color, size = 1) { const offset = Math.floor((size - 1) / 2); for (let j = Math.max(0, y - offset); j < Math.min(f.height, y - offset + size); j++) for (let i = Math.max(0, x - offset); i < Math.min(f.width, x - offset + size); i++) f.set(i, j, color); }
export function line(f, a, b, color, size = 1) {
  let x = a.x, y = a.y; const dx = Math.abs(b.x - x), sx = x < b.x ? 1 : -1, dy = -Math.abs(b.y - y), sy = y < b.y ? 1 : -1; let err = dx + dy;
  const rows = size > 1 ? new Map() : null, offset = Math.floor((size - 1) / 2);
  for (;;) {
    if (rows) { const left = Math.max(0, x - offset), right = Math.min(f.width, x - offset + size); for (let j = Math.max(0, y - offset); j < Math.min(f.height, y - offset + size); j++) { const span = rows.get(j); if (span) { span[0] = Math.min(span[0], left); span[1] = Math.max(span[1], right); } else rows.set(j, [left, right]); } }
    else dot(f, x, y, color, size);
    if (x === b.x && y === b.y) break; const e = 2 * err; if (e >= dy) { err += dy; x += sx; } if (e <= dx) { err += dx; y += sy; }
  }
  if (rows) for (const [j, [left, right]] of rows) for (let i = left; i < right; i++) f.set(i, j, color);
}
export function fill(f, x, y, color) {
  if (!inside(f, x, y)) return; const old = f.get(x, y); if (old === color) return;
  // Scanline flood fill uses runs instead of queuing four neighbours per pixel.
  const queue = [x, y];
  while (queue.length) {
    const cy = queue.pop(), cx = queue.pop(); if (f.get(cx, cy) !== old) continue;
    let left = cx; while (left > 0 && f.get(left - 1, cy) === old) left--;
    let up = false, down = false;
    for (let i = left; i < f.width && f.get(i, cy) === old; i++) {
      f.set(i, cy, color);
      if (cy > 0) { const same = f.get(i, cy - 1) === old; if (same && !up) queue.push(i, cy - 1); up = same; }
      if (cy + 1 < f.height) { const same = f.get(i, cy + 1) === old; if (same && !down) queue.push(i, cy + 1); down = same; }
    }
  }
}
export function rect(a, b) { return {x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1}; }
export function shape(f, a, b, color, type, size = 1) {
  const r = rect(a, b);
  if (type === 'rect') { const c = {x: b.x, y: a.y}, d = {x: a.x, y: b.y}; line(f, a, c, color, size); line(f, c, b, color, size); line(f, b, d, color, size); line(f, d, a, color, size); }
  else if (type === 'ellipse') {
    const rx = (r.w - 1) / 2, ry = (r.h - 1) / 2, cx = r.x + rx, cy = r.y + ry;
    if (!rx || !ry) { line(f, a, b, color, size); return; }
    const steps = Math.ceil(Math.PI * 2 * Math.max(rx, ry)); let prev = null;
    for (let n = 0; n <= steps; n++) { const t = n / steps * Math.PI * 2, p = {x: Math.round(cx + rx * Math.cos(t)), y: Math.round(cy + ry * Math.sin(t))}; if (prev) line(f, prev, p, color, size); prev = p; }
  } else line(f, a, b, color, size);
}
export function extract(f, r, mask = null) {
  const part = new Raster(r.w, r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (!mask || mask[y * r.w + x]) { const v = f.get(r.x + x, r.y + y); if (v) part.set(x, y, v); }
  return part.seal();
}
export function eraseRegion(f, r, mask = null) { for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (!mask || mask[y * r.w + x]) f.set(r.x + x, r.y + y, 0); return f; }
export function paste(base, part, r) { const f = base.clone(); part.forEach((v, x, y) => f.set(r.x + x, r.y + y, v)); return f.seal(); }
export function selectObject(frame, x, y) {
  const {width: w, height: h} = frame; if (!inside(frame, x, y)) return null;
  const data = frame.dense(), corners = [data[0], data[w - 1], data[(h - 1) * w], data[w * h - 1]], counts = new Map();
  for (const c of corners) counts.set(c, (counts.get(c) || 0) + 1);
  const bg = [...counts].sort((a, b) => b[1] - a[1])[0][0], visited = new Uint8Array(data.length), queue = new Int32Array(data.length);
  let head = 0, tail = 0, seeds = [y * w + x];
  if (data[seeds[0]] === bg) {
    visited[seeds[0]] = 1; queue[tail++] = seeds[0]; const borders = new Set(); let edge = false;
    while (head < tail) {
      const n = queue[head++], px = n % w, py = Math.floor(n / w); if (!px || !py || px === w - 1 || py === h - 1) edge = true;
      for (const k of [px > 0 ? n - 1 : -1, px < w - 1 ? n + 1 : -1, py > 0 ? n - w : -1, py < h - 1 ? n + w : -1]) if (k >= 0) { if (data[k] !== bg) borders.add(k); else if (!visited[k]) { visited[k] = 1; queue[tail++] = k; } }
    }
    if (edge || !borders.size) return null; seeds = [...borders];
  }
  visited.fill(0); head = tail = 0;
  for (const seed of seeds) if (!visited[seed]) { visited[seed] = 1; queue[tail++] = seed; }
  let left = w, top = h, right = -1, bottom = -1;
  while (head < tail) {
    const n = queue[head++], px = n % w, py = Math.floor(n / w); left = Math.min(left, px); top = Math.min(top, py); right = Math.max(right, px); bottom = Math.max(bottom, py);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = px + dx, ny = py + dy, k = ny * w + nx; if (nx >= 0 && ny >= 0 && nx < w && ny < h && !visited[k] && data[k] !== bg) { visited[k] = 1; queue[tail++] = k; } }
  }
  if (right < 0) return null;
  const r = {x: left, y: top, w: right - left + 1, h: bottom - top + 1}, mask = new Uint8Array(r.w * r.h);
  for (let j = 0; j < tail; j++) { const n = queue[j]; mask[(Math.floor(n / w) - r.y) * r.w + n % w - r.x] = 1; }
  return {...r, mask};
}
export function resizeFrame(frame, size) {
  if (frame.width === size && frame.height === size) return frame.clone();
  const out = new Raster(size), ratio = frame.width / size;
  // Upscaling sparse art expands only painted pixels; downscaling samples nearest.
  if (size >= frame.width) frame.forEach((v, x, y) => { const x0 = Math.ceil(x / ratio), x1 = Math.ceil((x + 1) / ratio), y0 = Math.ceil(y / ratio), y1 = Math.ceil((y + 1) / ratio); for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) out.set(i, j, v); });
  else for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const v = frame.get(Math.floor(x * ratio), Math.floor(y * ratio)); if (v) out.set(x, y, v); }
  return out.seal();
}
export function drawText(f, x, y, text, font = 'monospace', color = 0xffffffff, fontSize = 16) {
  const c = document.createElement('canvas');
  c.width = f.width; c.height = f.height;
  const ctx = c.getContext('2d');
  ctx.font = `${fontSize}px ${font}`;
  ctx.fillStyle = '#' + (color >>> 8).toString(16).padStart(6, '0');
  ctx.textBaseline = 'top';
  ctx.fillText(text, x, y);
  const imgData = ctx.getImageData(0, 0, f.width, f.height);
  const data = new Uint32Array(imgData.data.buffer);
  for (let j = 0; j < f.height; j++) {
    for (let i = 0; i < f.width; i++) {
      const idx = j * f.width + i;
      if (imgData.data[idx * 4 + 3] > 128) {
        f.set(i, j, color);
      }
    }
  }
}
export function rotateFrame(frame, degrees) {
  const angle = ((degrees % 360) + 360) % 360; if (!angle) return frame.clone();
  const out = new Raster(frame.width, frame.height), a = angle * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), cx = (frame.width - 1) / 2, cy = (frame.height - 1) / 2;
  // Inverse mapping prevents holes. Always rotate the unchanged source of a preview.
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) { const dx = x - cx, dy = y - cy, sx = Math.round(cos * dx + sin * dy + cx), sy = Math.round(-sin * dx + cos * dy + cy); const v = frame.get(sx, sy); if (v) out.set(x, y, v); }
  return out.seal();
}
