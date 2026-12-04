import {projectWire, fromProjectWire, unpackProject} from './model.js';
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('repix', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('projects');
  request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
});
export async function loadProject() {
  try { const db = await database, saved = await new Promise((resolve, reject) => { const r = db.transaction('projects').objectStore('projects').get('current'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); if (saved?.kind === 'tiles-v2') return fromProjectWire(saved.project); } catch {}
  try { const previous = localStorage.getItem('repix.project.v1'); if (previous) return unpackProject(JSON.parse(previous)); } catch {}
  return null;
}
let lastWrite = Promise.resolve();
export function saveProject(project) {
  const snapshot = projectWire(project);
  const write = async () => { const db = await database; await new Promise((resolve, reject) => { const tx = db.transaction('projects', 'readwrite'); tx.objectStore('projects').put({kind: 'tiles-v2', project: snapshot}, 'current'); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Storage aborted')); }); };
  lastWrite = lastWrite.catch(() => {}).then(write); return lastWrite;
}
