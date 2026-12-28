// Everything stays in this browser: books, places, highlights and settings
let db = null; export const S = { bad: false };
const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function openDb() {
  const o = indexedDB.open('pahina', 1);
  o.onupgradeneeded = () => { const d = o.result; for (const s of ['books', 'marks']) d.createObjectStore(s, { keyPath: 'id' }); for (const s of ['files', 'covers', 'kv']) d.createObjectStore(s); };
  db = await done(o); db.onversionchange = () => db.close();
}
const tx = (stores, fn) => new Promise((ok, no) => { const t = db.transaction(stores, 'readwrite'); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('storage')); fn(...[].concat(stores).map(s => t.objectStore(s))); });
export const all = s => done(db.transaction(s).objectStore(s).getAll()), get = (s, k) => done(db.transaction(s).objectStore(s).get(k));
export const put = (s, v, k) => tx(s, o => k === undefined ? o.put(v) : o.put(v, k)), del = (s, k) => tx(s, o => o.delete(k));
export const addBook = (b, file, cover) => tx(['books', 'files', 'covers'], (x, f, c) => { x.put(b); f.put(file, b.id); if (cover) c.put(cover, b.id); });
export const dropBook = (id, marks) => tx(['books', 'files', 'covers', 'marks', 'kv'], (b, f, c, m, k) => { b.delete(id); f.delete(id); c.delete(id); k.delete('lay:' + id); marks.forEach(x => m.delete(x)); });
export const putAll = (s, list) => tx(s, o => list.forEach(v => o.put(v)));

export const set = Object.assign({ look: 'auto', paper: 'cream', font: 'book', size: 0, space: 1.5, margin: 1, pages: 'auto', justify: true, own: true, turn: 'paper', sound: false, warm: 0, bright: 100, goal: 20, rate: 1, voice: '', sort: 'recent', tips: true }, (() => { try { return JSON.parse(localStorage.getItem('pahina')) || {}; } catch { return {}; } })());
export const saveSet = () => { try { localStorage.setItem('pahina', JSON.stringify(set)); } catch { S.bad = true; } };
