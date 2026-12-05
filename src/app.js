import {Raster, rgba, hex, frameWire, frameFromWire} from './raster.js';
import {DEFAULT_SIZE, RATES, MAX_FRAMES, newProject, projectWire, fromProjectWire, brushPixels} from './model.js';
import {dot, line, fill, rect, shape, extract, eraseRegion, paste} from './core.js';
import {History} from './history.js';
import {draw} from './render.js';
import {loadProject, saveProject} from './storage.js';

const $ = id => document.getElementById(id), canvas = $('canvas'), overlay = $('overlay'), oc = overlay.getContext('2d');
let history = new History(), PREFS = 'repix.appearance.v1', uid = () => crypto.randomUUID();
let project = newProject(), ids = [uid()], current = 0, tool = 'pencil', color = '#6b5cdb', brush = 8;
let selection = null, gesture = null, undoScope = null, zoom = null, hover = null, saveTimer, saveWarning = false, drawRAF = 0, loading = true, busy = false, showOutline = true, showOnion = false, showMirror = false;
let playing = false, playIndex = 0, startIndex = 0, startTime = 0, animationRAF = 0, lastDrawn = -1, confirmAction = null, clipboard = null;
let appearance = {theme: 'light', accentColor: '#536de5'};
try { const p = JSON.parse(localStorage.getItem(PREFS)); if (['light', 'dark'].includes(p?.theme)) appearance.theme = p.theme; if (/^#[0-9a-f]{6}$/i.test(p?.accentColor)) appearance.accentColor = p.accentColor; } catch {}

function makeWorker() {
  const worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'}), pending = new Map(); let seq = 0;
  worker.onmessage = ({data}) => { const p = pending.get(data.id); if (!p) return; if (data.progress !== undefined) { p.progress?.(data.progress); return; } pending.delete(data.id); data.error ? p.reject(new Error(data.error)) : p.resolve(data.result); };
  worker.onerror = () => { for (const p of pending.values()) p.reject(new Error('Failed to complete the task. Save your work and reload the page.')); pending.clear(); };
  return (task, data, progress) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, {resolve, reject, progress}); worker.postMessage({id, task, data}); });
}
const graphicsTask = makeWorker(), exportTask = makeWorker();
const frame = () => project.frames[current];
const capture = () => ({project: {...project, frames: project.frames.slice()}, ids: ids.slice(), current: ids[current]});
const icon = name => {
  const icons = {
    'pencil': `<svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>`,
    'eraser': `<svg viewBox="0 0 24 24"><path d="M16.24 3.56l4.95 4.94c.78.79.78 2.05 0 2.84L12 20.53a4.008 4.008 0 01-5.66 0L2.81 17c-.78-.79-.78-2.05 0-2.84l1.32-1.32c.79-.78 2.05-.78 2.84 0l1.32 1.32L16.24 3.56z"/></svg>`,
    'paint-bucket': `<svg viewBox="0 0 24 24"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z"/></svg>`,
    'pipette': `<svg viewBox="0 0 24 24"><path d="M17.42 2.38c-.51-.51-1.34-.51-1.85 0l-1.28 1.28-1.45-1.45-1.41 1.41 1.45 1.45L2.83 15.17c-.51.51-.51 1.34 0 1.85l1.63 1.63L2.5 20.5l1.41 1.41 1.85-1.85 1.63 1.63c.51.51 1.34.51 1.85 0l10.09-10.09L21.62 9c.51-.51.51-1.34 0-1.85l-4.2-4.77z"/></svg>`,
    'slash': `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`,
    'square': `<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3V3zm2 2v14h14V5H5z"/></svg>`,
    'circle': `<svg viewBox="0 0 24 24"><path d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>`,
    'scan': `<svg viewBox="0 0 24 24"><path d="M3 3h6v2H5v4H3V3zm18 0h-6v2h4v4h2V3zM3 21h6v-2H5v-4H3v6zm18 0h-6v-2h4v-4h2v6z"/></svg>`,
    'plus': `<svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>`,
    'film': `<svg viewBox="0 0 24 24"><path d="M18 3v2h-2V3H8v2H6V3H4v18h2v-2h2v2h8v-2h2v2h2V3h-2zM8 17H6v-2h2v2zm0-4H6v-2h2v2zm0-4H6V7h2v2zm10 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V7h2v2z"/></svg>`,
    'copy': `<svg viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>`,
    'rotate-ccw': `<svg viewBox="0 0 24 24"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>`,
    'download': `<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`,
    'folder-open': `<svg viewBox="0 0 24 24"><path d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V6h5.17l2 2H20v10z"/></svg>`,
    'undo-2': `<svg viewBox="0 0 24 24"><path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg>`,
    'redo-2': `<svg viewBox="0 0 24 24"><path d="M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z"/></svg>`,
    'zoom-out': `<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM7 9h5v1H7z"/></svg>`,
    'zoom-in': `<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM12 10h-2v2H9v-2H7V9h2V7h1v2h2v1z"/></svg>`,
    'trash-2': `<svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>`,
    'play': `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`,
    'pause': `<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`,
    'x': `<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>`,
    'check': `<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`,
    'arrow-up': `<svg viewBox="0 0 24 24"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>`,
    'arrow-down': `<svg viewBox="0 0 24 24"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>`,
    'arrow-left': `<svg viewBox="0 0 24 24"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6z"/></svg>`,
    'arrow-right': `<svg viewBox="0 0 24 24"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6z"/></svg>`,
    'sun': `<svg viewBox="0 0 24 24"><path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1zM5.99 4.58a.996.996 0 00-1.41 0 .996.996 0 000 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41L5.99 4.58zm12.37 12.37a.996.996 0 00-1.41 0 .996.996 0 000 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41l-1.06-1.06zm1.06-12.37a.996.996 0 00-1.41-1.41l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06zM7.05 18.36a.996.996 0 00-1.41-1.41l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06z"/></svg>`,
    'moon': `<svg viewBox="0 0 24 24"><path d="M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9 9-4.03 9-9c0-.46-.04-.92-.1-1.36-.98 1.37-2.58 2.26-4.4 2.26-2.98 0-5.4-2.42-5.4-5.4 0-1.81.89-3.42 2.26-4.4-.44-.06-.9-.1-1.36-.1z"/></svg>`,
  };
  return `<span class="icon" aria-hidden="true">${icons[name] || ''}</span>`;
};
const updateIcons = () => {
  document.querySelectorAll('[data-icon]').forEach(el => {
    el.innerHTML = icon(el.dataset.icon);
  });
};
updateIcons();
const tools = {pencil: ['Pencil', 'pencil'], eraser: ['Eraser', 'eraser'], fill: ['Fill', 'paint-bucket'], picker: ['Picker', 'pipette'], line: ['Line', 'slash'], rect: ['Rect', 'square'], ellipse: ['Ellipse', 'circle'], select: ['Select', 'scan'], object: ['Object', 'scan'], text: ['Text', 'plus']};
const keys = {b: 'pencil', e: 'eraser', g: 'fill', i: 'picker', l: 'line', r: 'rect', u: 'ellipse', m: 'select', w: 'object', t: 'text'};
for (const [t, [name, symbol]] of Object.entries(tools)) { const b = document.createElement('button'); b.className = 'tool'; b.dataset.tool = t; b.title = name + ' (' + Object.keys(keys).find(k => keys[k] === t).toUpperCase() + ')'; b.innerHTML = icon(symbol) + `<span>${name}</span>`; b.onclick = () => setTool(t); $('tools').append(b); }
const colors = ['#000000', '#1D2B53', '#7E2553', '#008751', '#AB5236', '#5F574F', '#C2C3C7', '#FFF1E8', '#FF004D', '#FFA300', '#FFEC27', '#00E436', '#29ADFF', '#83769C', '#FF77A8', '#FFCCAA'];
for (const c of colors) { const b = document.createElement('button'); b.className = 'swatch'; b.style.background = c; b.dataset.color = c; b.title = c; b.setAttribute('aria-label', 'Color ' + c); b.onclick = () => setColor(c); $('palette').append(b); }
for (const fps of RATES) { const b = document.createElement('button'); b.textContent = fps; b.dataset.fps = fps; b.setAttribute('aria-label', fps + ' fps'); b.onclick = () => { const before = capture(); project.fps = fps; record(before); startIndex = playIndex; startTime = performance.now(); updatePlayback(); }; $('fps-options').append(b); }

function message(title, text) { $('message-title').textContent = title; $('message-text').textContent = text; if (!$('message-dialog').open) $('message-dialog').showModal(); }
$('message-close').onclick = () => $('message-dialog').close();
function ask(title, text, label, action) { confirmAction = action; $('confirm-title').textContent = title; $('confirm-message').textContent = text; $('confirm-accept').textContent = label; $('confirm-dialog').showModal(); $('confirm-cancel').focus(); }
$('confirm-cancel').onclick = () => { confirmAction = null; $('confirm-dialog').close(); };
$('confirm-accept').onclick = () => { const action = confirmAction; confirmAction = null; $('confirm-dialog').close(); action?.(); };
$('confirm-dialog').addEventListener('cancel', () => { confirmAction = null; });
function applyAppearance() {
  const root = document.documentElement, accent = appearance.accentColor;
  root.dataset.theme = appearance.theme;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-hover', `color-mix(in srgb, ${accent} 88%, ${appearance.theme === 'dark' ? '#fff' : '#000'})`);
  root.style.setProperty('--accent-soft', `color-mix(in srgb, ${accent} 15%, var(--panel))`);
  const rgb = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16));
  root.style.setProperty('--button-text', rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 > 145 ? '#000' : '#fff');
  document.querySelectorAll('.page-accent-input').forEach(input => { input.value = accent; });
  document.querySelectorAll('.theme-toggle').forEach(b => { const dark = appearance.theme === 'dark'; b.innerHTML = icon(dark ? 'sun' : 'moon'); b.setAttribute('aria-label', dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'); b.title = dark ? 'Light Mode' : 'Dark Mode'; });
  try { localStorage.setItem(PREFS, JSON.stringify(appearance)); } catch {} drawOverlay();
}
document.querySelectorAll('.theme-toggle').forEach(b => b.onclick = () => { appearance.theme = appearance.theme === 'dark' ? 'light' : 'dark'; applyAppearance(); });
document.querySelectorAll('.page-accent-input').forEach(input => input.oninput = () => { appearance.accentColor = input.value; applyAppearance(); });

function record(before, scope = null) { frame().seal(); const recorded = history.record(before, capture(), scope); render(); if (recorded) scheduleSave(); }
function scheduleSave() { clearTimeout(saveTimer); $('save-status').textContent = 'Saving...'; saveTimer = setTimeout(save, 250); }
async function save() { clearTimeout(saveTimer); if (loading) return; try { await saveProject(project); $('save-status').textContent = 'Saved'; } catch { $('save-status').textContent = 'Save failed'; if (!saveWarning) { saveWarning = true; message('Storage Full', 'Auto-save failed. Please download your work as .repix file.'); } } }
function clearSelection() { selection = null; }
function setTool(t) { if (busy || loading) return; finishGesture(); clearSelection(); tool = t; render(); }
function setColor(c) { color = c.toLowerCase(); $('color').style.background = color; $('hex').value = color; document.querySelectorAll('.swatch').forEach(b => { b.classList.toggle('selected', b.dataset.color === color); b.setAttribute('aria-pressed', b.dataset.color === color); }); }
function updateHistoryButtons() { $('undo').disabled = !history.available(undoScope); $('redo').disabled = !history.available(undoScope, true); const label = undoScope ? 'Undo for this frame' : 'Undo last action'; $('undo').title = label + ' (Ctrl+Z)'; $('undo').setAttribute('aria-label', label); }
function render() {
  draw(canvas, frame(), showOnion && current > 0 ? project.frames[current - 1] : null);
  const preview = $('preview');
  preview.width = project.width;
  preview.height = project.height;
  draw(preview, frame());
  $('frame-label').textContent = 'Frame ' + (current + 1);
  $('frame-count').textContent = project.frames.length;
  if (document.activeElement !== $('name')) $('name').value = project.name;
  document.querySelectorAll('.tool').forEach(b => { b.classList.toggle('active', b.dataset.tool === tool); b.setAttribute('aria-pressed', b.dataset.tool === tool); });
  $('copy-next').disabled = !selection; $('copy-selection').disabled = !selection; $('paste-selection').disabled = !clipboard;
  if (selection) { $('selection-controls').classList.remove('hidden'); } else { $('selection-controls').classList.add('hidden'); }
  updateHistoryButtons(); renderFrames(); drawOverlay();
}
const thumbnails = new Map();
const thumbObserver = new IntersectionObserver(entries => { for (const entry of entries) { const rec = thumbnails.get(entry.target.dataset.frame); if (rec) { rec.visible = entry.isIntersecting; if (rec.visible && rec.drawn !== rec.frame) { draw(rec.canvas, rec.frame); rec.drawn = rec.frame; } } } }, {root: $('frames'), rootMargin: '100px'});
function renderFrames() {
  if (drag) return; const list = $('frames'), wanted = new Set(ids);
  for (const [id, rec] of thumbnails) if (!wanted.has(id)) { thumbObserver.unobserve(rec.button); rec.button.remove(); thumbnails.delete(id); }
  ids.forEach((id, i) => {
    let rec = thumbnails.get(id);
    if (!rec) {
      const b = document.createElement('button'), c = document.createElement('canvas'), n = document.createElement('span'); b.className = 'frame'; b.dataset.frame = id; c.width = c.height = 96; b.append(c, n); b.title = 'Drag to reorder';
      rec = {button: b, canvas: c, label: n, frame: project.frames[i], visible: false, drawn: null}; thumbnails.set(id, rec); list.append(b); thumbObserver.observe(b);
      b.onclick = e => { if (!suppressFrameClick) selectFrame(id); else e.preventDefault(); }; b.onpointerdown = e => startFrameDrag(e, b); b.oncontextmenu = e => e.preventDefault();
    }
    rec.frame = project.frames[i]; rec.button.classList.toggle('active', i === current); rec.button.setAttribute('aria-label', 'Frame ' + (i + 1)); rec.button.setAttribute('aria-pressed', i === current); rec.label.className = 'badge'; rec.label.textContent = i + 1;
    if (list.children[i] !== rec.button) list.insertBefore(rec.button, list.children[i] || null);
    if (rec.visible && rec.drawn !== rec.frame) { draw(rec.canvas, rec.frame); rec.drawn = rec.frame; }
  });
  let add = list.querySelector('.frame-add'); if (!add) { add = document.createElement('button'); add.className = 'frame-add'; add.innerHTML = icon('plus'); add.setAttribute('aria-label', 'Add empty frame'); add.onclick = () => addFrame(false); } list.append(add);
}
function selectFrame(id) { if (busy || loading) return; finishGesture(); clearSelection(); const i = ids.indexOf(id); if (i < 0) return; current = i; undoScope = id; render(); }
function drawOverlay() {
  oc.clearRect(0, 0, overlay.width, overlay.height); const scale = overlay.width / project.width, r = gesture?.kind === 'select' ? rect(gesture.start, gesture.last) : selection;
  if (showMirror) {
    oc.save();
    oc.strokeStyle = appearance.accentColor;
    oc.lineWidth = 1;
    oc.setLineDash([4, 4]);
    oc.beginPath();
    oc.moveTo(overlay.width / 2, 0);
    oc.lineTo(overlay.width / 2, overlay.height);
    oc.stroke();
    oc.restore();
  }
  if (r) { oc.lineWidth = 3; oc.strokeStyle = '#fff'; oc.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale); oc.lineWidth = 2; oc.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); oc.setLineDash([7, 4]); oc.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale); oc.setLineDash([]); }
  if (showOutline && hover && ['pencil', 'eraser', 'line', 'rect', 'ellipse'].includes(tool) && !busy) {
    const size = brushPixels(brush, project.width), o = Math.floor((size - 1) / 2), x = (hover.x - o) * scale, y = (hover.y - o) * scale;
    oc.strokeStyle = '#fff'; oc.lineWidth = 3; oc.strokeRect(x, y, size * scale, size * scale); oc.strokeStyle = '#20252b'; oc.lineWidth = 1.5; oc.strokeRect(x, y, size * scale, size * scale);
    if (showMirror) {
      const mx = (project.width - 1 - hover.x - o) * scale;
      oc.strokeStyle = '#fff'; oc.lineWidth = 3; oc.strokeRect(mx, y, size * scale, size * scale); oc.strokeStyle = '#20252b'; oc.lineWidth = 1.5; oc.strokeRect(mx, y, size * scale, size * scale);
    }
  }
}
function point(e, clamp = true) { const wrap = $('canvas-wrap'); const r = wrap.getBoundingClientRect(); const x = Math.floor((e.clientX - r.left) / r.width * project.width); const y = Math.floor((e.clientY - r.top) / r.height * project.height); if (x < 0 || y < 0 || x >= project.width || y >= project.height) return null; if (clamp) return {x: Math.max(0, Math.min(project.width - 1, x)), y: Math.max(0, Math.min(project.height - 1, y))}; return {x: Math.max(0, Math.min(project.width - 1, x)), y: Math.max(0, Math.min(project.height - 1, y))}; }
function queueDraw() { if (drawRAF) return; drawRAF = requestAnimationFrame(() => { drawRAF = 0; flushGesture(); draw(canvas, frame()); drawOverlay(); }); }
function flushGesture() {
  if (!gesture?.pending) return; const g = gesture, p = g.pending; g.pending = null;
  if (g.kind === 'move') project.frames[current] = paste(selection.base, selection.part, selection);
  else if (['line', 'rect', 'ellipse'].includes(g.kind)) {
    project.frames[current] = g.source.clone();
    shape(frame(), g.start, p, rgba(color), g.kind, brushPixels(brush, project.width));
    if (showMirror) {
      shape(frame(), {x: project.width - 1 - g.start.x, y: g.start.y}, {x: project.width - 1 - p.x, y: p.y}, rgba(color), g.kind, brushPixels(brush, project.width));
    }
  }
}
function selectionFrom(r, mask = null) { const original = frame(), base = original.clone(), part = extract(original, r, mask); eraseRegion(base, r, mask); return {...r, mask, original, base: base.seal(), part}; }
async function chooseObject(p) {
  const source = frame(), id = ids[current]; busy = true; document.body.classList.add('busy');
  try { const r = await graphicsTask('select', {frame: frameWire(source), ...p}); if (ids[current] !== id || frame() !== source) return; clearSelection(); if (r) selection = selectionFrom(r, r.mask); else message('Object not found', 'Click on the artwork or inside a closed contour. Connected parts are selected together.'); }
  catch (e) { message('Failed to select object', e.message); } finally { busy = false; document.body.classList.remove('busy'); render(); }
}
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || gesture || busy || loading) return; e.preventDefault(); canvas.focus({preventScroll: true}); undoScope = ids[current]; const p = point(e); hover = p; if (!p) return;
  if (tool === 'picker') { const value = frame().get(p.x, p.y); if (value) setColor(hex(value)); updateHistoryButtons(); return; }
  if (['select', 'object'].includes(tool)) {
    if (selection && p) { const q = point(e, false); if (q && q.x >= selection.x && q.x < selection.x + selection.w && q.y >= selection.y && q.y < selection.y + selection.h) gesture = {kind: 'move', start: q, originalSelection: {...selection}, before: capture(), pointer: e.pointerId};
    else if (tool === 'object') { chooseObject(p); return; }
    else { clearSelection(); gesture = {kind: 'select', start: p, last: p, pointer: e.pointerId}; }}
    canvas.setPointerCapture(e.pointerId); drawOverlay(); return;
  }
  clearSelection(); const before = capture(), source = frame(); project.frames[current] = source.clone(); gesture = {kind: tool, start: p, last: p, before, source, pointer: e.pointerId}; canvas.setPointerCapture(e.pointerId);
  if (tool === 'fill') { fill(frame(), p.x, p.y, rgba(color)); if (showMirror) fill(frame(), project.width - 1 - p.x, p.y, rgba(color)); finishGesture(); }
  else if (tool === 'pencil' || tool === 'eraser') { const c = tool === 'eraser' ? 0 : rgba(color), sz = brushPixels(brush, project.width); dot(frame(), p.x, p.y, c, sz); if (showMirror) dot(frame(), project.width - 1 - p.x, p.y, c, sz); queueDraw(); }
  else { gesture.pending = p; queueDraw(); }
});
canvas.addEventListener('pointermove', e => {
  const p = point(e); hover = p; if (!gesture || !p) { drawOverlay(); return; } const g = gesture;
  if (g.kind === 'select') { g.last = p; drawOverlay(); return; }
  if (g.kind === 'move') { const q = point(e, false); if (q) { const s = g.originalSelection; selection = {...s, x: Math.max(0, Math.min(project.width - s.w, s.x + q.x - g.start.x)), y: Math.max(0, Math.min(project.height - s.h, s.y + q.y - g.start.y))}; } g.pending = p; }
  else if (g.kind === 'pencil' || g.kind === 'eraser') { const c = g.kind === 'eraser' ? 0 : rgba(color), sz = brushPixels(brush, project.width); line(frame(), g.last, p, c, sz); if (showMirror) line(frame(), {x: project.width - 1 - g.last.x, y: g.last.y}, {x: project.width - 1 - p.x, y: p.y}, c, sz); g.last = p; }
  else g.pending = p;
  queueDraw();
});
canvas.addEventListener('pointerleave', () => { hover = null; drawOverlay(); });
function finishGesture() {
  if (!gesture) return; flushGesture(); const g = gesture; gesture = null;
  if (g.kind === 'select') { const r = rect(g.start, g.last); selection = selectionFrom(r); render(); }
  else record(g.before, ids[current]);
  if (canvas.hasPointerCapture(g.pointer)) canvas.releasePointerCapture(g.pointer);
}
canvas.addEventListener('pointerup', finishGesture); canvas.addEventListener('lostpointercapture', finishGesture);
canvas.addEventListener('pointercancel', () => { if (!gesture) return; const g = gesture; gesture = null; if (g.before) project.frames[current] = g.before.project.frames[current]; if (g.kind === 'move') selection = g.originalSelection; render(); });

function addFrame(duplicate) { if (busy || loading) return; finishGesture(); clearSelection(); if (project.frames.length >= MAX_FRAMES) { message('500 frames limit', 'Save your animation and start a new one.'); return; } const before = capture(); const next = duplicate ? frame().clone() : new Raster(project.width); if (duplicate && rotationBases.has(frame())) rotationBases.set(next, rotationBases.get(frame())); project.frames.splice(current + 1, 0, next); ids.splice(current + 1, 0, uid()); current++; record(before); thumbnails.get(ids[current])?.button.scrollIntoView({block: 'nearest', inline: 'nearest'}); }
$('add-frame').onclick = () => addFrame(false); $('duplicate').onclick = () => addFrame(true);
$('delete-frame').onclick = () => { if (busy || loading) return; finishGesture(); clearSelection(); const before = capture(); if (project.frames.length === 1) { project.frames[0] = new Raster(project.width); record(before, ids[0]); } else { project.frames.splice(current, 1); ids.splice(current, 1); current = Math.min(current, project.frames.length - 1); record(before); } };
let drag = null, suppressFrameClick = false;
function startFrameDrag(e, b) { if (e.button !== 0 || drag || busy || loading) return; const id = b.dataset.frame; drag = {id, element: b, x: e.clientX, y: e.clientY, pointer: e.pointerId, active: false, target: null}; drag.timer = setTimeout(() => { if (drag?.id === id) activateDrag(); }, 260); b.setPointerCapture(e.pointerId); b.addEventListener('pointermove', moveFrameDrag); b.addEventListener('pointerup', endFrameDrag); b.addEventListener('pointercancel', cancelFrameDrag); b.addEventListener('lostpointercapture', cancelFrameDrag); }
function activateDrag() { if (!drag || drag.active) return; drag.active = true; suppressFrameClick = true; drag.element.classList.add('dragging'); }
function moveFrameDrag(e) { if (!drag) return; if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 7) activateDrag(); if (!drag.active) return; e.preventDefault(); const list = $('frames'), r = list.getBoundingClientRect(); if (e.clientX < r.left + 32) list.scrollLeft -= 16; if (e.clientX > r.right - 32) list.scrollLeft += 16; document.querySelectorAll('.frame').forEach(b => b.classList.remove('drop-before', 'drop-after')); const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.frame'); if (target && target !== drag.element) { const after = e.clientX > target.getBoundingClientRect().left + target.clientWidth / 2; drag.target = {id: target.dataset.frame, after}; target.classList.add(after ? 'drop-after' : 'drop-before'); } else drag.target = null; }
function cleanDrag() { if (!drag) return null; const d = drag; drag = null; clearTimeout(d.timer); for (const [name, fn] of [['pointermove', moveFrameDrag], ['pointerup', endFrameDrag], ['pointercancel', cancelFrameDrag], ['lostpointercapture', cancelFrameDrag]]) d.element.removeEventListener(name, fn); if (d.element.hasPointerCapture(d.pointer)) d.element.releasePointerCapture(d.pointer); d.element.classList.remove('dragging'); document.querySelectorAll('.frame').forEach(b => b.classList.remove('drop-before', 'drop-after')); setTimeout(() => { suppressFrameClick = false; }, 0); return d; }
function endFrameDrag() { const d = cleanDrag(); if (!d) return; if (d.active && d.target) { finishGesture(); clearSelection(); const before = capture(), active = ids[current], from = ids.indexOf(d.id), source = project.frames.splice(from, 1)[0]; ids.splice(from, 1); const to = ids.indexOf(d.target.id) + Number(d.target.after); ids.splice(to, 0, d.id); project.frames.splice(to, 0, source); current = ids.indexOf(active); record(before); } else renderFrames(); }
function cancelFrameDrag() { cleanDrag(); renderFrames(); }

$('copy-next').onclick = () => {
  if (busy) return; finishGesture(); if (!selection) return; const isNew = current === project.frames.length - 1; if (isNew && project.frames.length >= MAX_FRAMES) { message('500 frame limit', 'Save the animation and start the next one.'); return; }
  const before = capture(), s = selection; if (isNew) { project.frames.push(frame().clone()); ids.push(uid()); } current++;
  const original = frame(); let base = original;
  // Only remove the old object when the target is an exact clone of its source.
  // Existing artwork in an unrelated next frame must never be erased by its box.
  if (isNew || original.equals(s.original)) { base = original.clone(); eraseRegion(base, s, s.mask); base.seal(); }
  selection = {...s, original, base}; project.frames[current] = paste(base, s.part, s); tool = 'select'; record(before, isNew ? null : ids[current]);
};
function nudge(dx, dy) { if (busy) return; finishGesture(); if (!selection) return; const x = Math.max(0, Math.min(project.width - selection.w, selection.x + dx)), y = Math.max(0, Math.min(project.height - selection.h, selection.y + dy)); if (x === selection.x && y === selection.y) return; const before = capture(); selection = {...selection, x, y}; project.frames[current] = paste(selection.base, selection.part, selection); record(before, ids[current]); }
document.querySelectorAll('[data-dx]').forEach(b => b.onclick = () => nudge(Number(b.dataset.dx), Number(b.dataset.dy)));
$('apply-selection').onclick = () => { clearSelection(); render(); }; $('select-tool').onclick = () => setTool('select'); $('object-tool').onclick = () => setTool('object');
function copySelection() { finishGesture(); if (!selection) return; clipboard = {part: selection.part.clone(), mask: selection.mask?.slice() || null, x: selection.x, y: selection.y, w: selection.w, h: selection.h}; render(); }
function pasteSelection() { if (busy || !clipboard) return; finishGesture(); const before = capture(), original = frame(), s = clipboard; selection = {...s, x: Math.min(Math.max(0, s.x + brushPixels(8, project.width)), project.width - s.w), y: Math.min(Math.max(0, s.y + brushPixels(8, project.width)), project.height - s.h), original, base: original}; project.frames[current] = paste(original, s.part, selection); tool = 'select'; record(before, ids[current]); }
$('copy-selection').onclick = copySelection; $('paste-selection').onclick = pasteSelection;
function stepHistory(redo = false) { if (busy || loading) return; finishGesture(); const state = history.step(capture(), undoScope, redo); if (!state) return; clearSelection(); project = state.project; ids = state.ids; current = ids.indexOf(state.current); render(); scheduleSave(); }
$('undo').onclick = () => stepHistory(); $('redo').onclick = () => stepHistory(true);
document.addEventListener('pointerdown', e => { if (e.target.closest('#undo,#redo')) return; undoScope = e.target.closest('#canvas,.frame') ? ids[current] : null; updateHistoryButtons(); }, true);
document.addEventListener('focusin', e => { if (e.target === canvas) { undoScope = ids[current]; updateHistoryButtons(); } });
$('hex').onchange = e => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) setColor(e.target.value); else $('hex').value = color; };
$('brush').oninput = e => { brush = Number(e.target.value); $('brush-value').textContent = brush; drawOverlay(); };

function fitSize() { const a = $('canvas-area'); return Math.max(64, Math.floor(Math.min(a.clientWidth - 50, a.clientHeight - 50))); }
function resize() { const area = $('canvas-area'), size = zoom ?? fitSize(); $('canvas-wrap').style.width = size + 'px'; $('canvas-wrap').style.height = size + 'px'; area.style.justifyContent = size > area.clientWidth - 50 ? 'flex-start' : 'center'; area.style.alignItems = size > area.clientHeight - 50 ? 'flex-start' : 'center'; $('zoom-fit').textContent = Math.round(size / project.width * 100) + '%'; drawOverlay(); }
function changeZoom(direction, anchor) { const a = $('canvas-area'), r = a.getBoundingClientRect(), c = canvas.getBoundingClientRect(), px = anchor?.x ?? r.left + a.clientWidth / 2, py = anchor?.y ?? r.top + a.clientHeight / 2, fx = (px - c.left) / c.width, fy = (py - c.top) / c.height; zoom = Math.max(64, Math.min(16384, Math.round((zoom ?? fitSize()) * (direction > 0 ? 1.2 : 1 / 1.2)))); resize(); const next = canvas.getBoundingClientRect(); a.scrollLeft += next.left + fx * next.width - px; a.scrollTop += next.top + fy * next.height - py; }
new ResizeObserver(resize).observe($('canvas-area')); $('zoom-in').onclick = () => changeZoom(1); $('zoom-out').onclick = () => changeZoom(-1); $('zoom-fit').onclick = () => { zoom = null; resize(); };
window.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); if (!e.deltaY || document.querySelector('dialog[open]')) return; changeZoom(e.deltaY < 0 ? 1 : -1, e.target.closest('#canvas-area') ? {x: e.clientX, y: e.clientY} : undefined); }, {passive: false});
let nameBefore = null; $('name').onfocus = () => { nameBefore = capture(); }; $('name').oninput = e => { project.name = e.target.value; scheduleSave(); }; $('name').onchange = e => { project.name = e.target.value.trim() || 'Untitled Animation'; if (nameBefore) record(nameBefore); nameBefore = null; save(); };

function updatePlayback() { $('pause-preview').innerHTML = icon(playing ? 'pause' : 'play') + (playing ? 'Pause' : 'Resume'); document.querySelectorAll('[data-fps]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.fps) === project.fps)); $('play-position').textContent = `${playIndex + 1} / ${project.frames.length}`; }
function previewFrame(i) { playIndex = i; const lp = $('large-preview'); lp.width = project.width; lp.height = project.height; draw(lp, project.frames[i]); $('play-position').textContent = `${i + 1} / ${project.frames.length}`; }
function animate(time) { if (!playing || !$('preview-dialog').open) return; const i = (startIndex + Math.floor((time - startTime) * project.fps / 1000)) % project.frames.length; if (i !== lastDrawn) { previewFrame(i); lastDrawn = i; } animationRAF = requestAnimationFrame(animate); }
function resume() { playing = true; startIndex = playIndex; startTime = performance.now(); lastDrawn = -1; cancelAnimationFrame(animationRAF); animationRAF = requestAnimationFrame(animate); updatePlayback(); }
function pause() { playing = false; cancelAnimationFrame(animationRAF); updatePlayback(); }
function openPreview() { if (loading || busy) return; finishGesture(); clearSelection(); render(); playIndex = current; previewFrame(current); $('preview-dialog').showModal(); resume(); }
$('play').onclick = openPreview; $('pause-preview').onclick = () => playing ? pause() : resume(); $('close-preview').onclick = () => $('preview-dialog').close(); $('preview-dialog').addEventListener('close', pause);

// Large, in-app HSV picker instead of the operating system's tiny popup.
let pickerHue = 247, pickerS = .58, pickerV = .86, pickerColor = color;
function hsv(h, s, v) { const c = v * s, x = c * (1 - Math.abs(h / 60 % 2 - 1)), m = v - c, channels = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return '#' + channels.map(n => Math.round((n + m) * 255).toString(16).padStart(2, '0')).join(''); }
function rgbToHSV(c) { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min; let h = d ? max === r ? 60 * ((g - b) / d % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4) : 0; return [(h + 360) % 360, max ? d / max : 0, max]; }
function renderPicker() { const c = $('color-square'), context = c.getContext('2d'); context.fillStyle = hsv(pickerHue, 1, 1); context.fillRect(0, 0, c.width, c.height); let gradient = context.createLinearGradient(0, 0, c.width, 0); gradient.addColorStop(0, '#fff'); gradient.addColorStop(1, '#fff0'); context.fillStyle = gradient; context.fillRect(0, 0, c.width, c.height); gradient = context.createLinearGradient(0, 0, 0, c.height); gradient.addColorStop(0, '#0000'); gradient.addColorStop(1, '#000'); context.fillStyle = gradient; context.fillRect(0, 0, c.width, c.height); context.beginPath(); context.arc(pickerS * c.width, (1 - pickerV) * c.height, 7, 0, Math.PI * 2); context.strokeStyle = '#fff'; context.lineWidth = 3; context.stroke(); context.strokeStyle = '#222'; context.lineWidth = 1; context.stroke(); pickerColor = hsv(pickerHue, pickerS, pickerV); $('picker-sample').style.background = pickerColor; $('picker-hex').value = pickerColor; $('color-hue').value = Math.round(pickerHue); }
$('color').onclick = () => { [pickerHue, pickerS, pickerV] = rgbToHSV(color); renderPicker(); $('color-dialog').showModal(); }; $('close-color').onclick = () => $('color-dialog').close();
function pickPoint(e) { const r = $('color-square').getBoundingClientRect(); pickerS = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); pickerV = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); renderPicker(); }
$('color-square').onpointerdown = e => { e.preventDefault(); $('color-square').setPointerCapture(e.pointerId); pickPoint(e); }; $('color-square').onpointermove = e => { if ($('color-square').hasPointerCapture(e.pointerId)) pickPoint(e); }; $('color-square').onpointerup = e => { if ($('color-square').hasPointerCapture(e.pointerId)) $('color-square').releasePointerCapture(e.pointerId); };
$('color-hue').oninput = e => { pickerHue = Number(e.target.value); renderPicker(); }; $('picker-hex').onchange = e => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) { [pickerHue, pickerS, pickerV] = rgbToHSV(e.target.value); renderPicker(); } else e.target.value = pickerColor; }; $('apply-color').onclick = () => { setColor(pickerColor); $('color-dialog').close(); };

// Keep each unchanged source while stepping the angle to avoid accumulating
// resampling artefacts. History restores the exact previous raster reference.
const rotationBases = new WeakMap();
async function rotateStep(delta) {
  if (busy || loading) return;
  finishGesture(); clearSelection();
  const before = capture(), source = frame(), base = rotationBases.get(source) || {source, angle: 0};
  const angle = ((base.angle + delta) % 360 + 360) % 360;
  busy = true;
  $('rotate-minus').disabled = $('rotate-plus').disabled = true;
  try {
    const result = await graphicsTask('rotate', {frame: frameWire(base.source), angle});
    const rotated = frameFromWire(result);
    rotationBases.set(rotated, {source: base.source, angle});
    project.frames[current] = rotated;
    record(before, ids[current]);
  } catch (error) { message('Rotation failed', error.message); }
  finally { busy = false; $('rotate-minus').disabled = $('rotate-plus').disabled = false; drawOverlay(); }
}
$('rotate-minus').onclick = () => rotateStep(-1);
$('rotate-plus').onclick = () => rotateStep(1);

$('toggle-outline').onclick = () => {
  showOutline = !showOutline;
  $('toggle-outline').classList.toggle('active', showOutline);
  drawOverlay();
};

$('toggle-onion').onclick = () => {
  showOnion = !showOnion;
  $('toggle-onion').classList.toggle('active', showOnion);
  render();
};

$('toggle-mirror').onclick = () => {
  showMirror = !showMirror;
  $('toggle-mirror').classList.toggle('active', showMirror);
};

$('canvas-size').oninput = e => { const v = e.target.value; $('canvas-size-value').textContent = `${v} × ${v}`; };
$('canvas-size').onchange = () => {
  const size = Number($('canvas-size').value);
  if (size === project.width) return;
  ask('Change canvas size?', `All current drawings will be cleared. Save your work before changing.`, 'Change', () => {
    const before = capture();
    const oldFrame = project.frames[0] ? project.frames[0].clone() : null;
    project.width = project.height = size;
    project.frames = [new Raster(size)];
    // Copy surviving content from old frame within new bounds
    if (oldFrame) {
      oldFrame.forEach((v, x, y) => {
        if (x < size && y < size) project.frames[0].set(x, y, v);
      });
    }
    // Update canvas element dimensions to match new project size
    canvas.width = size;
    canvas.height = size;
    ids = [uid()];
    current = 0;
    history = new History();
    render();
    resize();
    save();
  });
};

$('reset-project').onclick = () => { if (busy || loading) return; finishGesture(); ask('Reset everything?', 'Start with a clean canvas. Download the work if you want to keep it.', 'Reset', () => { const size = Number($('canvas-size').value) || DEFAULT_SIZE; const before = capture(); clearSelection(); project = newProject(size); canvas.width = size; canvas.height = size; ids = [uid()]; current = 0; undoScope = null; record(before); resize(); save(); }); };
function replaceProject(next) { const before = capture(); clearSelection(); project = next; ids = project.frames.map(uid); current = 0; undoScope = null; record(before); save(); }
$('import-project').onclick = () => { if (busy || loading) return; finishGesture(); $('project-file').value = ''; $('project-file').click(); };
$('project-file').onchange = async e => { const file = e.target.files?.[0]; if (!file) return; busy = true; try { if (file.size > 64 * 1024 * 1024) throw new Error('File is too large. Maximum is 64 MB.'); const next = fromProjectWire(await exportTask('import', await file.text())); ask('Load project?', 'Open «' + next.name + '» instead of the current work? Save the current work first.', 'Load', () => replaceProject(next)); } catch (error) { message('Could not load project', error.message); } finally { busy = false; } };
function download(data, type, extension) { const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type})), a = document.createElement('a'); a.href = url; a.download = (project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 60) || 'repix') + extension; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
async function exportFile(task, button, type, extension) { if (loading) return; finishGesture(); const old = button.innerHTML; button.disabled = true; button.textContent = 'Saving…'; try { const result = await exportTask(task, projectWire(project), progress => { button.textContent = Math.round(progress * 100) + '%'; }); download(result, type, extension); } catch (error) { message('Export failed', error.message); } finally { button.disabled = false; button.innerHTML = old; } }
$('export-project').onclick = () => exportFile('export', $('export-project'), 'application/json', '.repix'); $('export-gif').onclick = () => exportFile('gif', $('export-gif'), 'image/gif', '.gif');

document.addEventListener('keydown', e => {
  if (e.target.matches('input,textarea,select') || loading || busy) return;
  if ($('preview-dialog').open) { if (e.code === 'Space') { e.preventDefault(); playing ? pause() : resume(); } return; } if (document.querySelector('dialog[open]')) return;
  const k = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) { if (k === 'z' || k === 'y') { e.preventDefault(); stepHistory(k === 'y' || e.shiftKey); } else if (k === 'c' && selection) { e.preventDefault(); copySelection(); } else if (k === 'v' && clipboard) { e.preventDefault(); pasteSelection(); } return; }
  if (e.altKey) return; if (keys[k]) { setTool(keys[k]); return; } if (e.code === 'Space') { e.preventDefault(); openPreview(); return; }
  if (selection) {
    const dirs = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}; if (dirs[e.key]) { e.preventDefault(); const d = dirs[e.key], step = e.shiftKey ? brushPixels(8, project.width) : 1; nudge(d[0] * step, d[1] * step); }
    if (e.key === 'Enter') { e.preventDefault(); clearSelection(); render(); }
    if (e.key === 'Escape') { const before = capture(); project.frames[current] = selection.original; clearSelection(); record(before, ids[current]); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const before = capture(); project.frames[current] = selection.base; clearSelection(); record(before, ids[current]); }
  }
});
window.addEventListener('pagehide', () => { finishGesture(); save(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) { finishGesture(); save(); if ($('preview-dialog').open) pause(); } });
setColor(color); applyAppearance(); render(); resize();
try { let saved = await loadProject(); if (saved && saved.width !== DEFAULT_SIZE) saved = fromProjectWire(await graphicsTask('migrate', projectWire(saved))); if (saved) { project = saved; ids = project.frames.map(uid); if ($('canvas-size')) { $('canvas-size').value = project.width; $('canvas-size-value').textContent = `${project.width} × ${project.width}`; } } } catch (error) { message('Failed to open autosave', error.message); }
loading = false; render(); scheduleSave();
