// Small building blocks shared by the library and the reader
import { esc } from './core.js';
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const el = (tag, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const i = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  back: i('<path d="M15 5l-7 7 7 7"/>'), next: i('<path d="M9 5l7 7-7 7"/>'), x: i('<path d="M6 6l12 12M18 6L6 18"/>'), plus: i('<path d="M12 5v14M5 12h14"/>'), minus: i('<path d="M5 12h14"/>'), search: i('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>'),
  zin: i('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4M8.2 11h5.6M11 8.2v5.6"/>'), zout: i('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4M8.2 11h5.6"/>'),
  full: i('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'), unfull: i('<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>'),
  list: i('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/>'), mark: i('<path d="M7 4h10v16l-5-4-5 4z"/>'), marked: i('<path d="M7 4h10v16l-5-4-5 4z" fill="currentColor"/>'), ear: i('<path d="M4 14v-2a8 8 0 0116 0v2"/><rect x="3" y="14" width="4.5" height="6" rx="1.6"/><rect x="16.5" y="14" width="4.5" height="6" rx="1.6"/>'),
  play: i('<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>'), pause: i('<path d="M8.5 6v12M15.5 6v12" stroke-width="3"/>'), dots: i('<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3"/>'), books: i('<path d="M5 4v16M9 4v16M13.2 5.2l4.2 15.2M3 20h18"/>'), pen: i('<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M13.5 7.5l3 3"/>'), chart: i('<path d="M5 20v-7M12 20V5M19 20v-10"/>'), gear: i('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'), file: i('<path d="M12 16V5M8 9l4-4 4 4M5 19h14"/>'), undo: i('<path d="M9 7l-4 4 4 4"/><path d="M5 11h9a5 5 0 010 10h-2"/>'),
};
export const dlg = $('#dlg'); let onShut = null;
dlg.addEventListener('close', () => { if (dlg.open) return; const f = onShut; onShut = null; f?.(); if (!dlg.open) dlg.innerHTML = ''; });
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
export function openDlg(html, { cls = '', shut } = {}) { const f = onShut; onShut = null; f?.(); dlg.className = cls; dlg.innerHTML = html; onShut = shut || null; if (!dlg.open) dlg.showModal(); return dlg; }
export const ask = (title, text, yes, no = 'Cancel', bad = true) => new Promise(ok => { let r = false; openDlg(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row end"><button type="button" class="btn plain" data-close>${esc(no)}</button><button type="button" class="btn ${bad ? 'bad' : ''}" id="yes">${esc(yes)}</button></div>`, { shut: () => ok(r) }); $('#yes').onclick = () => { r = true; dlg.close(); }; });
export const askText = (title, text, { yes = 'Save', value = '', type = 'text', area = false, hint = '' } = {}) => new Promise(ok => { let r = null; openDlg(`<form method="dialog"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${area ? `<textarea id="val" rows="5" placeholder="${esc(hint)}" aria-label="${esc(title)}">${esc(value)}</textarea>` : `<input id="val" type="${type}" value="${esc(value)}" placeholder="${esc(hint)}" aria-label="${esc(title)}" autocomplete="off">`}<div class="row end"><button type="button" class="btn plain" data-close>Cancel</button><button class="btn">${esc(yes)}</button></div></form>`, { shut: () => ok(r) }); const v = $('#val'); v.focus(); $('form', dlg).onsubmit = e => { e.preventDefault(); r = v.value; dlg.close(); }; });
let tt; export function toast(text, act, fn) { const t = $('#toast'); t.innerHTML = `<span>${esc(text)}</span>${act ? `<button type="button">${esc(act)}</button>` : ''}`; t.classList.add('on'); if (act) $('button', t).onclick = () => { t.classList.remove('on'); fn(); }; clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), act ? 7000 : 3800); }
export const pick = (name, opts, val, label) => `<div class="pick" data-pick="${name}" role="radiogroup" aria-label="${esc(label || name)}">${opts.map(([v, t, st]) => `<button type="button" role="radio" data-v="${esc(v)}" aria-checked="${String(v) === String(val)}"${st ? ` style="${st}"` : ''}>${t}</button>`).join('')}</div>`;
export function wire(root, name, fn) { const p = $(`[data-pick=${name}]`, root); if (p) p.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; $$('[data-v]', p).forEach(x => x.setAttribute('aria-checked', x === b)); fn(b.dataset.v); }; }
export function chooseFiles(accept, fn, many = true) { const f = $('#file'); f.accept = accept; f.multiple = many; f.value = ''; f.onchange = () => f.files.length && fn([...f.files]); f.click(); }
export async function give(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const day = t => new Date(t).toDateString() === new Date().toDateString() ? 'today' : new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
export const COLORS = [['y', 'Yellow'], ['g', 'Green'], ['b', 'Blue'], ['r', 'Red']];
