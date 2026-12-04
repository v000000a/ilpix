import {Raster, rgba, hex, TILE_PIXELS} from './raster.js';
export const SIZES = [32, 64, 128, 256, 512, 1024];
export const RATES = [6, 12, 24, 30, 60, 120];
export const DEFAULT_SIZE = 1024;
export const MAX_FRAMES = 500;
export function newProject(size = DEFAULT_SIZE) { return {format: 'repix', version: 2, width: size, height: size, name: 'Моя анимация', fps: 12, frames: [new Raster(size)]}; }
export function projectWire(p) { return {...p, frames: p.frames.map(f => ({width: f.width, height: f.height, tiles: [...f.tiles]}))}; }
export function packProject(p) {
  const palette = [null], indices = new Map();
  const frames = p.frames.map(frame => {
    const tiles = [];
    for (const [key, data] of frame.tiles) {
      const runs = []; let previous = -1, count = 0, nonempty = false;
      for (const value of data) {
        let index = 0;
        if (value) { nonempty = true; if (!indices.has(value)) { indices.set(value, palette.length); palette.push(hex(value)); } index = indices.get(value); }
        if (index === previous) count++; else { if (count) runs.push(count, previous); previous = index; count = 1; }
      }
      if (count) runs.push(count, previous);
      if (nonempty) tiles.push([key, runs]);
    }
    return {tiles};
  });
  return {format: 'repix', version: 2, width: p.width, height: p.height, name: p.name, fps: p.fps, palette, frames};
}
function invalid() { throw new Error('Файл repix повреждён или имеет неподдерживаемый формат.'); }
export function unpackProject(p) {
  if (!p || p.format !== 'repix' || ![1, 2].includes(p.version) || !SIZES.includes(p.width) || p.height !== p.width || typeof p.name !== 'string' || !RATES.includes(p.fps) || !Array.isArray(p.frames) || !p.frames.length || p.frames.length > MAX_FRAMES) invalid();
  let totalTiles = 0;
  const countTiles = () => { if (++totalTiles > 32768) throw new Error('Работа слишком большая для этого редактора.'); };
  let frames;
  if (p.version === 1) {
    frames = p.frames.map(data => {
      if (!Array.isArray(data) || data.length !== p.width * p.height) invalid();
      const f = new Raster(p.width);
      data.forEach((c, i) => { if (c !== null && (typeof c !== 'string' || !/^#[0-9a-f]{6}$/i.test(c))) invalid(); if (c) f.set(i % p.width, Math.floor(i / p.width), rgba(c)); });
      for (const key of f.tiles.keys()) countTiles(); return f.seal();
    });
  } else {
    if (!Array.isArray(p.palette) || p.palette[0] !== null || p.palette.length > 1048577 || !p.palette.slice(1).every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) invalid();
    const palette = p.palette.map(rgba), maxTiles = Math.ceil(p.width / 32) ** 2;
    frames = p.frames.map(frame => {
      if (!Array.isArray(frame?.tiles) || frame.tiles.length > maxTiles) invalid();
      const f = new Raster(p.width), seen = new Set();
      for (const tile of frame.tiles) {
        if (!Array.isArray(tile) || tile.length !== 2) invalid(); const [key, runs] = tile;
        if (!Number.isInteger(key) || key < 0 || key >= maxTiles || seen.has(key) || !Array.isArray(runs) || runs.length % 2 || runs.length > TILE_PIXELS * 2) invalid();
        seen.add(key); countTiles(); const data = new Uint32Array(TILE_PIXELS); let offset = 0;
        for (let j = 0; j < runs.length; j += 2) { const n = runs[j], index = runs[j + 1]; if (!Number.isInteger(n) || n < 1 || n + offset > TILE_PIXELS || !Number.isInteger(index) || index < 0 || index >= palette.length) invalid(); data.fill(palette[index], offset, offset + n); offset += n; }
        if (offset !== TILE_PIXELS) invalid(); if (data.some(Boolean)) f.tiles.set(key, data);
      }
      return f;
    });
  }
  return {format: 'repix', version: 2, width: p.width, height: p.height, name: p.name.slice(0, 60) || 'Моя анимация', fps: p.fps, frames};
}
export function fromProjectWire(p) { return {...p, frames: p.frames.map(f => new Raster(f.width, f.height, f.tiles))}; }
export function brushPixels(label, size) { return Math.max(1, Math.round((1 + (Math.max(8, Math.min(16, label)) - 8) * 7 / 8) * size / 64)); }
