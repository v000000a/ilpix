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
  worker.onerror = () => { for (const p of pending.values()) p.reject(new Error('Не удалось завершить обработку. Сохрани работу и обнови страницу.')); pending.clear(); };
  return (task, data, progress) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, {resolve, reject, progress}); worker.postMessage({id, task, data}); });
}
const graphicsTask = makeWorker(), exportTask = makeWorker();
const frame = () => project.frames[current];
const capture = () => ({project: {...project, frames: project.frames.slice()}, ids: ids.slice(), current: ids[current]});
const icon = name => `<span class="icon" style="--icon:url('./src/icons/${name}.svg')" aria-hidden="true"></span>`;
document.querySelectorAll('[data-icon]').forEach(el => { el.classList.add('icon'); el.style.setProperty('--icon', `url('./src/icons/${el.dataset.icon}.svg')`); el.setAttribute('aria-hidden', 'true'); });
const tools = {pencil: ['Карандаш', 'pencil'], eraser: ['Ластик', 'eraser'], fill: ['Заливка', 'paint-bucket'], picker: ['Пипетка', 'pipette'], line: ['Линия', 'slash'], rect: ['Квадрат', 'square'], ellipse: ['Круг', 'circle'], select: ['Выделение', 'scan'], object: ['Объект', 'scan'], text: ['Текст', 'plus']};
const keys = {b: 'pencil', e: 'eraser', g: 'fill', i: 'picker', l: 'line', r: 'rect', u: 'ellipse', m: 'select', w: 'object', t: 'text'};
for (const [t, [name, symbol]] of Object.entries(tools)) { const b = document.createElement('button'); b.className = 'tool'; b.dataset.tool = t; b.title = name + ' (' + Object.keys(keys).find(k => keys[k] === t).toUpperCase() + ')'; b.innerHTML = icon(symbol) + `<span>${name}</span>`; b.onclick = () => setTool(t); $('tools').append(b); }
const colors = ['#252938', '#596070', '#a3a7b2', '#d7d9dc', '#ffffff', '#6b5cdb', '#a698ec', '#536de5', '#56a1dd', '#83d2e1', '#347b67', '#62ad83', '#a2cc87', '#e0e7aa', '#f5dc83', '#eab05e', '#e58a61', '#d45f62', '#e9a0a4', '#916274'];
for (const c of colors) { const b = document.createElement('button'); b.className = 'swatch'; b.style.background = c; b.dataset.color = c; b.title = c; b.setAttribute('aria-label', 'Цвет ' + c); b.onclick = () => setColor(c); $('palette').append(b); }
for (const fps of RATES) { const b = document.createElement('button'); b.textContent = fps; b.dataset.fps = fps; b.setAttribute('aria-label', fps + ' кадров в секунду'); b.onclick = () => { const before = capture(); project.fps = fps; record(before); startIndex = playIndex; startTime = performance.now(); updatePlayback(); }; $('fps-options').append(b); }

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
  root.style.setProperty('--accent-soft', `color-mix(in srgb, ${accent} 18%, var(--panel))`);
  const rgb = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16));
  root.style.setProperty('--button-text', rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 > 145 ? '#171b20' : '#fff');
  document.querySelectorAll('.page-accent-input').forEach(input => { input.value = accent; input.parentElement.style.setProperty('--page-accent', accent); });
  document.querySelectorAll('.theme-toggle').forEach(b => { const dark = appearance.theme === 'dark'; b.innerHTML = icon(dark ? 'sun' : 'moon'); b.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему'); b.title = dark ? 'Светлая тема' : 'Тёмная тема'; });
  try { localStorage.setItem(PREFS, JSON.stringify(appearance)); } catch {} drawOverlay();
}
document.querySelectorAll('.theme-toggle').forEach(b => b.onclick = () => { appearance.theme = appearance.theme === 'dark' ? 'light' : 'dark'; applyAppearance(); });
document.querySelectorAll('.page-accent-input').forEach(input => input.oninput = () => { appearance.accentColor = input.value; applyAppearance(); });

function record(before, scope = null) { frame().seal(); const recorded = history.record(before, capture(), scope); render(); if (recorded) scheduleSave(); }
function scheduleSave() { clearTimeout(saveTimer); $('save-status').textContent = 'Сохраняем'; saveTimer = setTimeout(save, 250); }
async function save() { clearTimeout(saveTimer); if (loading) return; try { await saveProject(project); $('save-status').textContent = 'Сохранено'; } catch { $('save-status').textContent = 'Не удалось сохранить'; if (!saveWarning) { saveWarning = true; message('Сохрани работу в файл', 'Автосохранение недоступно. Нажми «Сохранить работу», чтобы скачать .repix.'); } } }
function clearSelection() { selection = null; }
function setTool(t) { if (busy || loading) return; finishGesture(); clearSelection(); tool = t; render(); }
function setColor(c) { color = c.toLowerCase(); $('color').style.background = color; $('hex').value = color; document.querySelectorAll('.swatch').forEach(b => { b.classList.toggle('selected', b.dataset.color === color); b.setAttribute('aria-pressed', b.dataset.color === color); }); }
function updateHistoryButtons() { $('undo').disabled = !history.available(undoScope); $('redo').disabled = !history.available(undoScope, true); const label = undoScope ? 'Отменить на этом кадре' : 'Отменить последнее действие'; $('undo').title = label + ' (Ctrl+Z)'; $('undo').setAttribute('aria-label', label); }
function render() {
  draw(canvas, frame(), showOnion && current > 0 ? project.frames[current - 1] : null); draw($('preview'), frame()); $('frame-label').textContent = 'Кадр ' + (current + 1); $('frame-count').textContent = project.frames.length;
  if (document.activeElement !== $('name')) $('name').value = project.name;
  document.querySelectorAll('.tool').forEach(b => { b.classList.toggle('active', b.dataset.tool === tool); b.setAttribute('aria-pressed', b.dataset.tool === tool); });
  $('copy-next').disabled = !selection; $('copy-selection').disabled = !selection; $('paste-selection').disabled = !clipboard; $('selection-controls').hidden = !selection;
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
      const b = document.createElement('button'), c = document.createElement('canvas'), n = document.createElement('span'); b.className = 'frame'; b.dataset.frame = id; c.width = c.height = 96; b.append(c, n); b.title = 'Перетаскивай, чтобы поменять порядок';
      rec = {button: b, canvas: c, label: n, frame: project.frames[i], visible: false, drawn: null}; thumbnails.set(id, rec); list.append(b); thumbObserver.observe(b);
      b.onclick = e => { if (!suppressFrameClick) selectFrame(id); else e.preventDefault(); }; b.onpointerdown = e => startFrameDrag(e, b); b.oncontextmenu = e => e.preventDefault();
    }
    rec.frame = project.frames[i]; rec.button.classList.toggle('active', i === current); rec.button.setAttribute('aria-label', 'Кадр ' + (i + 1)); rec.button.setAttribute('aria-pressed', i === current); rec.label.textContent = i + 1;
    if (list.children[i] !== rec.button) list.insertBefore(rec.button, list.children[i] || null);
    if (rec.visible && rec.drawn !== rec.frame) { draw(rec.canvas, rec.frame); rec.drawn = rec.frame; }
  });
  let add = list.querySelector('.frame-add'); if (!add) { add = document.createElement('button'); add.className = 'frame-add'; add.innerHTML = icon('plus'); add.setAttribute('aria-label', 'Добавить пустой кадр'); add.onclick = () => addFrame(false); } list.append(add);
}
function selectFrame(id) { if (busy || loading) return; finishGesture(); clearSelection(); const i = ids.indexOf(id); if (i < 0) return; current = i; undoScope = id; render(); }
function drawOverlay() {
  oc.clearRect(0, 0, overlay.width, overlay.height); const scale = overlay.width / project.width, r = gesture?.kind === 'select' ? rect(gesture.start, gesture.last) : selection;
  if (showMirror) {
    oc.save();
    oc.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#00ff00';
    oc.lineWidth = 1.5;
    oc.setLineDash([6, 6]);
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
function point(e, clamp = true) { const r = canvas.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * project.width), y = Math.floor((e.clientY - r.top) / r.height * project.height); return clamp ? {x: Math.max(0, Math.min(project.width - 1, x)), y: Math.max(0, Math.min(project.height - 1, y))} : {x, y}; }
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
  try { const r = await graphicsTask('select', {frame: frameWire(source), ...p}); if (ids[current] !== id || frame() !== source) return; clearSelection(); if (r) selection = selectionFrom(r, r.mask); else message('Объект не найден', 'Нажми на рисунок или внутрь замкнутого контура. Соприкасающиеся части выбираются вместе.'); }
  catch (e) { message('Не удалось выбрать объект', e.message); } finally { busy = false; document.body.classList.remove('busy'); render(); }
}
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || gesture || busy || loading) return; e.preventDefault(); canvas.focus({preventScroll: true}); undoScope = ids[current]; const p = point(e); hover = p;
  if (tool === 'picker') { const value = frame().get(p.x, p.y); if (value) setColor(hex(value)); updateHistoryButtons(); return; }
  if (['select', 'object'].includes(tool)) {
    if (selection && p.x >= selection.x && p.x < selection.x + selection.w && p.y >= selection.y && p.y < selection.y + selection.h) gesture = {kind: 'move', start: point(e, false), originalSelection: {...selection}, before: capture(), pointer: e.pointerId};
    else if (tool === 'object') { chooseObject(p); return; }
    else { clearSelection(); gesture = {kind: 'select', start: p, last: p, pointer: e.pointerId}; }
    canvas.setPointerCapture(e.pointerId); drawOverlay(); return;
  }
  clearSelection(); const before = capture(), source = frame(); project.frames[current] = source.clone(); gesture = {kind: tool, start: p, last: p, before, source, pointer: e.pointerId}; canvas.setPointerCapture(e.pointerId);
  if (tool === 'fill') { fill(frame(), p.x, p.y, rgba(color)); if (showMirror) fill(frame(), project.width - 1 - p.x, p.y, rgba(color)); finishGesture(); }
  else if (tool === 'pencil' || tool === 'eraser') { const c = tool === 'eraser' ? 0 : rgba(color), sz = brushPixels(brush, project.width); dot(frame(), p.x, p.y, c, sz); if (showMirror) dot(frame(), project.width - 1 - p.x, p.y, c, sz); queueDraw(); }
  else { gesture.pending = p; queueDraw(); }
});
canvas.addEventListener('pointermove', e => {
  const p = point(e); hover = p; if (!gesture) { drawOverlay(); return; } const g = gesture;
  if (g.kind === 'select') { g.last = p; drawOverlay(); return; }
  if (g.kind === 'move') { const q = point(e, false), s = g.originalSelection; selection = {...s, x: Math.max(0, Math.min(project.width - s.w, s.x + q.x - g.start.x)), y: Math.max(0, Math.min(project.height - s.h, s.y + q.y - g.start.y))}; g.pending = p; }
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

function addFrame(duplicate) { if (busy || loading) return; finishGesture(); clearSelection(); if (project.frames.length >= MAX_FRAMES) { message('Уже 500 кадров', 'Сохрани анимацию и начни следующую.'); return; } const before = capture(); const next = duplicate ? frame().clone() : new Raster(project.width); if (duplicate && rotationBases.has(frame())) rotationBases.set(next, rotationBases.get(frame())); project.frames.splice(current + 1, 0, next); ids.splice(current + 1, 0, uid()); current++; record(before); thumbnails.get(ids[current])?.button.scrollIntoView({block: 'nearest', inline: 'nearest'}); }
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
  if (busy) return; finishGesture(); if (!selection) return; const isNew = current === project.frames.length - 1; if (isNew && project.frames.length >= MAX_FRAMES) { message('Уже 500 кадров', 'Сохрани анимацию и начни следующую.'); return; }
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
let nameBefore = null; $('name').onfocus = () => { nameBefore = capture(); }; $('name').oninput = e => { project.name = e.target.value; scheduleSave(); }; $('name').onchange = e => { project.name = e.target.value.trim() || 'Моя анимация'; if (nameBefore) record(nameBefore); nameBefore = null; save(); };

function updatePlayback() { $('pause-preview').innerHTML = icon(playing ? 'pause' : 'play') + (playing ? 'Пауза' : 'Продолжить'); document.querySelectorAll('[data-fps]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.fps) === project.fps)); $('play-position').textContent = `${playIndex + 1} / ${project.frames.length}`; }
function previewFrame(i) { playIndex = i; draw($('large-preview'), project.frames[i]); $('play-position').textContent = `${i + 1} / ${project.frames.length}`; }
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
  } catch (error) { message('Не удалось повернуть', error.message); }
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

$('canvas-size').onchange = () => {
  const size = Number($('canvas-size').value);
  if (size === project.width) return;
  ask('Изменить размер холста?', `Все текущие рисунки будут сброшены. Новый размер: ${size}x${size}. Сохрани работу перед изменением.`, 'Изменить', () => {
    const before = capture();
    project.width = project.height = size;
    project.frames = [new Raster(size)];
    ids = [uid()];
    current = 0;
    history = new History();
    render();
    save();
  });
};

$('reset-project').onclick = () => { if (busy || loading) return; finishGesture(); ask('Сбросить всё?', 'Начнём с чистого холста. Скачай работу, если хочешь её сохранить.', 'Сбросить', () => { const size = Number($('canvas-size').value) || DEFAULT_SIZE; const before = capture(); clearSelection(); project = newProject(size); ids = [uid()]; current = 0; undoScope = null; record(before); save(); }); };
function replaceProject(next) { const before = capture(); clearSelection(); project = next; ids = project.frames.map(uid); current = 0; undoScope = null; record(before); save(); }
$('import-project').onclick = () => { if (busy || loading) return; finishGesture(); $('project-file').value = ''; $('project-file').click(); };
$('project-file').onchange = async e => { const file = e.target.files?.[0]; if (!file) return; busy = true; try { if (file.size > 64 * 1024 * 1024) throw new Error('Файл слишком большой. Максимум — 64 МБ.'); const next = fromProjectWire(await exportTask('import', await file.text())); ask('Загрузить работу?', 'Открыть «' + next.name + '» вместо текущей работы? Текущую можно сначала сохранить.', 'Загрузить', () => replaceProject(next)); } catch (error) { message('Не получилось загрузить', error.message); } finally { busy = false; } };
function download(data, type, extension) { const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type})), a = document.createElement('a'); a.href = url; a.download = (project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 60) || 'repix') + extension; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
async function exportFile(task, button, type, extension) { if (loading) return; finishGesture(); const old = button.innerHTML; button.disabled = true; button.textContent = 'Сохраняем…'; try { const result = await exportTask(task, projectWire(project), progress => { button.textContent = Math.round(progress * 100) + '%'; }); download(result, type, extension); } catch (error) { message('Не удалось сохранить', error.message); } finally { button.disabled = false; button.innerHTML = old; } }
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
try { let saved = await loadProject(); if (saved && saved.width !== DEFAULT_SIZE) saved = fromProjectWire(await graphicsTask('migrate', projectWire(saved))); if (saved) { project = saved; ids = project.frames.map(uid); if ($('canvas-size')) $('canvas-size').value = project.width; } } catch (error) { message('Не удалось открыть автосохранение', error.message); }
loading = false; render(); scheduleSave();
