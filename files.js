// Opens book files: turns each one into sections of clean HTML ("flow") or a set of page pictures ("fixed")
import { esc, join, readZip, decode, imgSize, textBook, mdBook, flowText, naturally, nameParts } from './core.js';

export class BookError extends Error {}
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp' };
const ext = n => (n.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase(), isPic = n => ext(n) in TYPES;

/* ---------- Which kind of file is it ---------- */
export async function kindOf(file) {
  const e = ext(file.name || ''), b = new Uint8Array(await file.slice(0, 1100).arrayBuffer()), s = String.fromCharCode(...b.subarray(0, 100)), any = String.fromCharCode(...b);
  if (!file.size) throw new BookError('This file is empty.');
  if (any.includes('%PDF-')) return 'pdf';
  if (s.startsWith('PK')) {
    let z; try { z = await readZip(file); } catch { throw new BookError('This file is damaged, so it cannot be opened. Try downloading it again.'); }
    if (z.has('META-INF/container.xml')) return 'epub'; if (z.has('word/document.xml')) return 'docx';
    if (z.names.filter(isPic).length > 0 && (e === 'cbz' || z.names.every(n => isPic(n) || /xml$|txt$|^__MACOSX|\.DS_Store$/i.test(n)))) return 'cbz';
    throw new BookError('This is a zip file without a book in it. Unzip it first, then add the books.');
  }
  if (e === 'acsm') throw new BookError('An .acsm file is a download ticket from a store, not the book itself. The book it gives you is locked to the store’s own app.');
  if (/^(mobi|azw3?|kfx|prc)$/.test(e) || any.slice(60, 68) === 'BOOKMOBI') throw new BookError('Kindle files (.mobi, .azw3) do not open here. Convert the book to EPUB first, for example with the free app Calibre.');
  if (s.startsWith('Rar!') || e === 'cbr') throw new BookError('This comic is packed as .cbr. Convert it to .cbz first.');
  if (s.startsWith('{\\rtf') || s.startsWith('\xd0\xcf\x11\xe0')) throw new BookError('This is an older document format. Open it in Word or Pages, save it as .docx or PDF, then add that.');
  if (isPic(file.name || '')) throw new BookError('This is a picture. Add books, documents or comics.');
  if (e === 'md' || e === 'markdown') return 'md'; if (/^x?html?$/.test(e) || /^\s*(<!doctype html|<html)/i.test(s)) return 'html';
  if (b.some((c, i) => c === 0 && !(b[0] >= 0xfe) && i < 1000)) throw new BookError('This type of file does not open here. Use EPUB, PDF, Word (.docx), text, Markdown, web page or .cbz files.');
  return 'txt';
}

/* ---------- Making a book's own HTML and styles safe and themable ---------- */
const DROP = 'script,style,link,meta,base,title,iframe,frame,object,embed,form,input,button,select,textarea,audio,video,source,track,noscript,template,dialog,canvas,portal';
const SIZES = { 'xx-small': .6, 'x-small': .75, small: .88, medium: 1, large: 1.2, 'x-large': 1.5, 'xx-large': 2, 'xxx-large': 3 };
const rgb = v => { const m = v.match(/^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/) || (v = { black: 'rgb(0,0,0)', white: 'rgb(255,255,255)', windowtext: 'rgb(0,0,0)' }[v.toLowerCase()] || '').match(/(\d+),(\d+),(\d+)/); return m && [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]; };
function tame(st, fixed, onBody) {
  for (const p of ['zoom', 'overflow', 'overflow-x', 'overflow-y', 'user-select', '-webkit-user-select', 'pointer-events', 'cursor', 'transition', 'animation', 'will-change', 'z-index', 'content-visibility']) if (!fixed || p !== 'z-index') st.removeProperty(p);
  if (st.position === 'fixed' || st.position === 'sticky') st.removeProperty('position');
  if (/url\(/i.test(st.cssText)) for (const p of [...st]) if (/url\(/i.test(st.getPropertyValue(p))) st.removeProperty(p);
  if (fixed) return;
  for (const p of ['position', 'line-height', 'column-count', 'column-width', 'writing-mode', '-webkit-writing-mode', '-epub-writing-mode', 'min-height', 'max-height', 'top', 'left', 'right', 'bottom', 'transform']) if (p !== 'line-height' || !st.cssFloat || st.cssFloat === 'none') st.removeProperty(p);
  if (st.width === 'auto') st.removeProperty('width'); if (st.textAlign === 'justify') st.textAlign = 'var(--ta)';
  if (onBody) for (const p of [...st]) if (/^(margin|padding|width|max-width|min-width|height|font-size|text-align|border)/.test(p)) st.removeProperty(p);
  const f = st.fontSize; if (f) { const n = parseFloat(f), k = SIZES[f] || (/px$/.test(f) ? n / 16 : /pt$/.test(f) ? n / 12 : /rem$/.test(f) ? n : 0); if (k) st.fontSize = `calc(var(--fs) * ${+k.toFixed(3)})`; }
  for (const p of ['height', 'width']) if (/v[hw]$/.test(st[p])) st.removeProperty(p);
  for (const p of ['break-before', 'break-after']) if (/^(page|always|left|right|recto|verso)$/.test(st.getPropertyValue(p))) st.setProperty(p, 'column');
  const c = st.color && rgb(st.color); if (/^(initial|unset|revert|revert-layer|canvastext)$/i.test(st.color) || (c && Math.max(c[0], c[1], c[2]) < 90)) st.removeProperty('color');
  const b = st.backgroundColor && rgb(st.backgroundColor); if (b && (Math.min(b[0], b[1], b[2]) > 225 || onBody)) st.removeProperty('background-color'); if (onBody) st.removeProperty('background-image');
}
export function scopeSel(sel, scope) {
  return sel.split(/,(?![^(\[]*[)\]])/).map(s => scope + ' ' + s.trim().replace(/#([\w-]+)/g, '[data-id="$1"]').replace(/:root\b/g, '.bk-html').replace(/(^|[\s>+~(])(html|body)(?![\w-])/gi, (_, a, t) => `${a}.bk-${t.toLowerCase()}`)).join(',');
}
function scopeCss(text, scope, fixed, fonts, base) {
  const doc = document.implementation.createHTMLDocument(''), el = doc.createElement('style'); el.textContent = text.replace(/@import[^;]+;/g, '').replace(/([{;\s])all\s*:\s*[\w-]+\s*(!important)?\s*(?=[;}])/gi, '$1'); doc.head.append(el); let out = '';
  const walk = rules => { for (const r of rules) {
    if (r.selectorText !== undefined && r.style) { if (/::(selection|backdrop)|:(hover|active)/.test(r.selectorText)) continue; const body = /(^|,)\s*(html|body|:root)[^\s>+~,]*\s*(,|$)/i.test(r.selectorText); tame(r.style, fixed, body); if (r.style.cssText) out += `${scopeSel(r.selectorText, scope)}{${r.style.cssText}}\n`; }
    else if (r.media && r.cssRules) { if (matchMedia(r.media.mediaText).matches) walk(r.cssRules); }
    else if (r.constructor.name === 'CSSFontFaceRule' || r.type === 5) { const u = r.style.getPropertyValue('src').match(/url\(["']?([^"')]+)/)?.[1]; if (u && !/^data:/.test(u)) fonts.push({ family: r.style.getPropertyValue('font-family').replace(/["']/g, ''), weight: r.style.getPropertyValue('font-weight') || 'normal', style: r.style.getPropertyValue('font-style') || 'normal', path: join(base, u) }); }
  } };
  try { walk(el.sheet?.cssRules || []); } catch { /* a style the browser cannot read */ }
  return out;
}
const ENT = { nbsp: '\u00a0', amp: '&amp;', lt: '&lt;', gt: '&gt;', quot: '&quot;', apos: '&apos;' };
function parse(text) {
  const box = document.createElement('textarea'), t = text.replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (m, n) => ENT[n] || (box.innerHTML = m, box.value));
  const d = new DOMParser().parseFromString(t.replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?[^>]*>/i, ''), 'application/xhtml+xml');
  return d.querySelector('parsererror') || !d.querySelector('body') ? new DOMParser().parseFromString(text, 'text/html') : d;
}
// Returns <div class="bk-html"><div class="bk-body">…; pictures wait in data-src until the page is shown
function clean(doc, base, { fixed = false, sizes = null } = {}) {
  const src = doc.body || doc.querySelector('body'), html = document.createElement('div'), body = document.createElement('div'); html.className = 'bk-html ' + (doc.documentElement.getAttribute('class') || ''); body.className = 'bk-body ' + (src?.getAttribute('class') || '');
  if (src?.id) body.dataset.id = src.id; const bs = src?.getAttribute('style'); if (bs && fixed) { body.style.cssText = bs; tame(body.style, true); }
  html.append(body); if (!src) return html;
  src.querySelectorAll(DROP).forEach(e => e.remove());
  for (const s of src.querySelectorAll('svg')) { const im = s.querySelectorAll('image'); if (im.length === 1 && !s.querySelector('text,path')) { const i = document.createElement('img'); i.setAttribute('src', im[0].getAttribute('href') || im[0].getAttribute('xlink:href') || im[0].getAttributeNS('http://www.w3.org/1999/xlink', 'href') || ''); if (fixed) i.style.cssText = 'width:100%;height:100%'; s.replaceWith(i); } }
  for (const c of [...src.childNodes]) body.append(document.importNode(c, true));
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT), dead = [];
  while (walk.nextNode()) {
    const e = walk.currentNode; if (e.nodeType === 8) { dead.push(e); continue; } const tag = e.localName;
    const type = (e.getAttribute('epub:type') || '') + ' ' + (e.getAttribute('role') || ''), href = e.getAttribute('href') || e.getAttribute('xlink:href'), sr = e.getAttribute('src');
    for (const a of [...e.attributes]) if (!/^(class|style|lang|dir|alt|title|colspan|rowspan|width|height|start|type|value|viewBox|d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|points|fill|stroke|stroke-width|transform|id|name)$/.test(a.name)) e.removeAttributeNode(a);
    const id = e.id || (tag === 'a' && e.getAttribute('name')); e.removeAttribute('id'); if (tag !== 'img') e.removeAttribute('name'); if (id) e.dataset.id = id; if (e.hasAttribute('fill') && /url/i.test(e.getAttribute('fill'))) e.removeAttribute('fill');
    if (e.style && e.getAttribute('style')) { tame(e.style, fixed); if (!e.getAttribute('style')) e.removeAttribute('style'); }
    if (/footnote|endnote|rearnote/.test(type) && tag === 'aside') e.classList.add('fnote');
    if (tag === 'a' && href) { if (/^(https?|mailto):/i.test(href)) e.dataset.x = href; else if (!/^[a-z]+:/i.test(href)) e.dataset.h = join(base, href); if (/noteref/.test(type)) e.dataset.note = '1'; if (e.dataset.x || e.dataset.h) { e.setAttribute('role', 'link'); e.tabIndex = 0; } }
    if (tag === 'img') { if (!sr || /^(https?:|\/\/)/i.test(sr)) { dead.push(e); continue; } const p = /^data:image\//i.test(sr) ? sr : join(base, sr); e.dataset.src = p; const wh = sizes?.(p); if (wh) { if (!e.hasAttribute('width') || !e.hasAttribute('height') || /%/.test(e.getAttribute('width') + e.getAttribute('height'))) { if (/%/.test(e.getAttribute('width') || '')) e.style.width = e.getAttribute('width'); e.setAttribute('width', wh[0]); e.setAttribute('height', wh[1]); } } }
  }
  dead.forEach(e => e.remove()); return html;
}
export const picSize = async (z, p) => { const b = await z.bytes(p); return b && imgSize(b); };

/* ---------- EPUB ---------- */
async function openEpub(blob, meta) {
  let z; try { z = await readZip(blob); } catch { throw new BookError('This EPUB is damaged, so it cannot be opened. Try downloading it again.'); }
  const xml = async p => { const t = await z.text(p); if (t == null) return null; const d = new DOMParser().parseFromString(t.replace(/^\ufeff/, ''), 'application/xml'); return d.querySelector('parsererror') ? new DOMParser().parseFromString(t, 'text/html') : d; };
  const T = (d, n) => [...d.getElementsByTagName('*')].filter(e => e.localName.toLowerCase().replace(/^.*:/, '') === n);
  const enc = await z.text('META-INF/encryption.xml'), locked = enc && [...enc.matchAll(/CipherReference[^>]+URI=["']([^"']+)/g)].some(m => /\.(x?html?|xml)$/i.test(m[1]));
  if (locked || z.has('META-INF/rights.xml')) throw new BookError('This book is locked by the store it came from (copy protection), so only that store’s app can open it.');
  const opfPath = T(await xml('META-INF/container.xml') || document, 'rootfile')[0]?.getAttribute('full-path') || z.names.find(n => /\.opf$/i.test(n)), opf = opfPath && await xml(opfPath); if (!opf) throw new BookError('This EPUB has no table of its parts, so it cannot be opened.');
  const items = new Map(T(opf, 'item').map(i => [i.getAttribute('id'), { href: join(opfPath, i.getAttribute('href') || ''), type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' }]));
  const one = n => T(opf, n).find(e => e.textContent.trim())?.textContent.trim().replace(/\s+/g, ' ') || '', metas = T(opf, 'meta');
  const spineEl = T(opf, 'spine')[0], spine = T(opf, 'itemref').map(r => ({ ...items.get(r.getAttribute('idref')), linear: r.getAttribute('linear') !== 'no' })).filter(i => i.href && z.has(i.href));
  if (!spine.length) throw new BookError('This EPUB has no pages in it.');
  const coverId = metas.find(m => m.getAttribute('name') === 'cover')?.getAttribute('content'), cov = [...items.values()].find(i => /\bcover-image\b/.test(i.props)) || items.get(coverId) || [...items.entries()].find(([k, i]) => /cover/i.test(k + i.href) && /^image\//.test(i.type))?.[1];
  const info = { title: one('title') || nameParts(meta.name).title, author: T(opf, 'creator').map(e => e.textContent.trim()).filter(Boolean).slice(0, 3).join(', '), lang: one('language') || 'en', cover: cov && isPic(cov.href) ? () => z.blob(cov.href, TYPES[ext(cov.href)]) : null };
  if (meta.infoOnly) return info;
  const fixed = metas.some(m => m.getAttribute('property') === 'rendition:layout' && /pre-paginated/.test(m.textContent)) || /true/.test((await z.text('META-INF/com.apple.ibooks.display-options.xml'))?.match(/fixed-layout["']>\s*(\w+)/)?.[1] || '');
  // Sizes of all pictures, read once and kept with the book
  const sizes = meta.sizes || {}; if (!meta.sizes) { for (const n of z.names) if (isPic(n)) { try { const s = await picSize(z, n); if (s) sizes[n] = s; } catch { /* skip a bad picture */ } } }
  const css = new Map(), fonts = [], secs = [];
  for (const it of spine) {
    if (!/html|xml/.test(it.type) && !/x?html?$/i.test(it.href)) continue; const d = parse(await z.text(it.href)); const own = [];
    for (const l of [...d.querySelectorAll('link[rel~=stylesheet i],style')]) {
      const p = l.localName === 'style' ? null : join(it.href, l.getAttribute('href') || ''), k = p || l.textContent; if (!css.has(k)) { const t = p ? await z.text(p) : k, n = css.size; css.set(k, { n, text: t ? scopeCss(t, `.bk.s${n}`, fixed, fonts, p || it.href) : '' }); } own.push('s' + css.get(k).n);
    }
    const vp = d.querySelector('meta[name=viewport]')?.getAttribute('content') || '', el = clean(d, it.href, { fixed, sizes: p => sizes[p] });
    let vw = +vp.match(/width\s*=\s*(\d+)/)?.[1] || 0, vh = +vp.match(/height\s*=\s*(\d+)/)?.[1] || 0; if (fixed && !vw) { const im = el.querySelector('img[width]'); vw = +im?.getAttribute('width') || 1000; vh = +im?.getAttribute('height') || 1400; }
    secs.push({ href: it.href, el, cls: own.join(' '), vw, vh, aside: !it.linear, len: el.textContent.length });
  }
  // The first section is often only the cover picture, which Pahina already shows as the real cover
  if (!fixed && info.cover && secs.length > 1 && secs[0].el.textContent.trim().length < 30 && secs[0].el.querySelectorAll('img').length === 1) secs[0].skip = true;
  const toc = []; const nav = [...items.values()].find(i => /\bnav\b/.test(i.props)), ncx = items.get(spineEl?.getAttribute('toc')) || [...items.values()].find(i => /ncx/.test(i.type));
  if (nav) { const d = parse(await z.text(nav.href) || ''), n = [...d.querySelectorAll('nav')].find(x => /toc/.test(x.getAttribute('epub:type') || x.getAttribute('role') || '')) || d.querySelector('nav'); const walk = (ol, lv) => { for (const li of ol?.children || []) { const a = [...li.children].find(c => /^(a|span)$/.test(c.localName)), h = a?.getAttribute('href'); if (a) toc.push({ title: a.textContent.trim().replace(/\s+/g, ' '), to: h ? join(nav.href, h) : '', lv }); walk([...li.children].find(c => c.localName === 'ol'), lv + 1); } }; walk(n?.querySelector('ol'), 0); }
  if (!toc.length && ncx) { const d = await xml(ncx.href), walk = (p, lv) => { for (const c of p.children) if (c.localName.toLowerCase() === 'navpoint') { const kids = [...c.children], lab = kids.find(k => k.localName.toLowerCase() === 'navlabel'), con = kids.find(k => k.localName === 'content'); toc.push({ title: (lab?.textContent || '').trim().replace(/\s+/g, ' '), to: con ? join(ncx.href, con.getAttribute('src') || '') : '', lv }); walk(c, lv + 1); } }; const m = d && T(d, 'navmap')[0]; if (m) walk(m, 0); }
  const book = { info, sizes, css: [...css.values()].map(c => c.text).join('\n'), toc: toc.filter(t => t.title), pic: async p => z.blob(p, TYPES[ext(p)] || 'image/jpeg') };
  book.fonts = async () => { const out = []; if (enc) return out; for (const f of fonts.slice(0, 24)) { try { const b = await z.bytes(f.path); if (b) out.push(await new FontFace(f.family, b, { weight: f.weight, style: f.style }).load()); } catch { /* the normal font is used */ } } return out; };
  if (fixed) return { ...book, type: 'fixed', pages: secs.map(s => ({ w: s.vw, h: s.vh, sec: s })), index: new Map(secs.map((s, i) => [s.href, i])) };
  return { ...book, type: 'flow', secs: secs.filter(s => !s.skip) };
}

/* ---------- Text, Markdown, web page, Word ---------- */
const plain = (list, meta, extra = {}) => { // list: [{title, html}]
  const secs = list.map((s, i) => { const d = new DOMParser().parseFromString(`<body>${s.html}</body>`, 'text/html'), el = clean(d, `s${i}`, { sizes: extra.sizes }); return { href: `s${i}`, el, cls: 'plain', len: el.textContent.length }; });
  return { type: 'flow', info: { title: meta.title, author: meta.author || '', lang: meta.lang || 'en' }, css: '', secs, toc: list.map((s, i) => ({ title: s.title, to: `s${i}`, lv: 0 })).filter(t => t.title), fonts: async () => [], pic: async () => null, ...extra };
};
async function openDocx(blob, meta) {
  const z = await readZip(blob), X = async p => { const t = await z.text(p); return t ? new DOMParser().parseFromString(t, 'application/xml') : null; }, d = await X('word/document.xml'), rel = {}, sizes = {};
  const kids = (e, n) => [...(e?.children || [])].filter(c => c.localName === n), kid = (e, n) => kids(e, n)[0], val = e => e ? [...e.attributes].find(a => a.localName === 'val')?.value ?? '1' : null;
  for (const r of (await X('word/_rels/document.xml.rels'))?.documentElement.children || []) rel[r.getAttribute('Id')] = r.getAttribute('TargetMode') === 'External' ? r.getAttribute('Target') : join('word/document.xml', r.getAttribute('Target') || '');
  for (const p of Object.values(rel)) if (isPic(p) && z.has(p)) { const s = await picSize(z, p); if (s) sizes[p] = s; }
  const names = {}; for (const s of (await X('word/styles.xml'))?.getElementsByTagName('w:style') || []) names[s.getAttribute('w:styleId')] = (val(kid(s, 'name')) || '').toLowerCase();
  const num = {}, abs = {}; const nx = await X('word/numbering.xml'); for (const a of nx?.getElementsByTagName('w:abstractNum') || []) abs[a.getAttribute('w:abstractNumId')] = val(kid(kid(a, 'lvl'), 'numFmt')); for (const n of nx?.getElementsByTagName('w:num') || []) num[n.getAttribute('w:numId')] = abs[val(kid(n, 'abstractNumId'))];
  const run = r => { let t = ''; for (const c of r.children) { if (c.localName === 't') t += esc(c.textContent); else if (c.localName === 'tab') t += ' '; else if (c.localName === 'br') t += '<br>'; else if (c.localName === 'noBreakHyphen') t += '-'; else if (c.localName === 'drawing' || c.localName === 'pict') { const b = [...c.getElementsByTagName('*')].find(e => e.localName === 'blip' || e.localName === 'imagedata'), id = b && [...b.attributes].find(a => /^(embed|id)$/.test(a.localName))?.value; if (id && rel[id] && sizes[rel[id]]) t += `<img src="/${esc(encodeURI(rel[id]))}" alt="">`; } } const p = kid(r, 'rPr'), on = n => { const v = val(kid(p, n)); return v !== null && v !== '0' && v !== 'false' && v !== 'none'; }; if (!t || !p) return t; if (on('b')) t = `<strong>${t}</strong>`; if (on('i')) t = `<em>${t}</em>`; if (on('u')) t = `<u>${t}</u>`; if (on('strike')) t = `<del>${t}</del>`; const v = val(kid(p, 'vertAlign')); if (v === 'superscript') t = `<sup>${t}</sup>`; if (v === 'subscript') t = `<sub>${t}</sub>`; return t; };
  const inl = p => [...p.children].map(c => c.localName === 'r' ? run(c) : c.localName === 'hyperlink' ? (h => /^https?:/.test(h || '') ? `<a href="${esc(h)}">${inl(c)}</a>` : inl(c))(rel[[...c.attributes].find(a => a.localName === 'id')?.value]) : /^(ins|smartTag|sdt|sdtContent)$/.test(c.localName) ? inl(c) : '').join('');
  const secs = []; let html = '', title = '', docTitle = '', list = ''; const shut = () => { if (list) html += `</${list}>`; list = ''; }, push = () => { shut(); if (html.replace(/<(?!img)[^>]*>/g, '').trim()) secs.push({ title, html }); html = ''; title = ''; };
  const block = e => {
    if (e.localName === 'sdt') return [...(kid(e, 'sdtContent')?.children || [])].forEach(block);
    if (e.localName === 'tbl') { shut(); html += `<table>${kids(e, 'tr').map(r => `<tr>${kids(r, 'tc').map(c => `<td>${kids(c, 'p').map(inl).join('<br>')}</td>`).join('')}</tr>`).join('')}</table>`; return; }
    if (e.localName !== 'p') return; const pr = kid(e, 'pPr'), st = names[val(kid(pr, 'pStyle'))] || (val(kid(pr, 'pStyle')) || '').toLowerCase(), t = inl(e), bare = t.replace(/<[^>]*>/g, '').trim(), h = +st.match(/^heading ?(\d)/)?.[1], np = kid(pr, 'numPr'), id = np && val(kid(np, 'numId'));
    if (h && bare) { if (h === 1 || (h === 2 && !title && html.length > 3000)) push(); shut(); if (!title) title = new DOMParser().parseFromString(bare, 'text/html').body.textContent; html += `<h${Math.min(h + 1, 6)}>${t}</h${Math.min(h + 1, 6)}>`; return; }
    if (st === 'title' && bare) { shut(); docTitle ||= new DOMParser().parseFromString(bare, 'text/html').body.textContent; html += `<h1>${t}</h1>`; return; }
    if (id && id !== '0' && bare) { const k = num[id] === 'bullet' ? 'ul' : 'ol'; if (list !== k) { shut(); html += `<${k}>`; list = k; } html += `<li>${t}</li>`; return; }
    shut(); if (!bare && !/<img/.test(t)) return; const j = val(kid(pr, 'jc')); html += `<p${j === 'center' || j === 'right' || j === 'end' ? ` style="text-align:${j === 'center' ? 'center' : 'right'}"` : ''}${/quote/.test(st) ? ' class="quote"' : ''}>${t}</p>`;
  };
  for (const e of d.getElementsByTagName('w:body')[0]?.children || []) block(e); push();
  if (!secs.length) throw new BookError('This Word document has no text in it.');
  const core = await z.text('docProps/core.xml') || '', g = n => new DOMParser().parseFromString(core.match(new RegExp(`<dc:${n}>([^<]*)<`))?.[1] || '', 'text/html').body.textContent.trim();
  return plain(secs, { title: g('title') || docTitle || nameParts(meta.name).title, author: g('creator') }, { sizes: p => sizes[p], pic: async p => z.blob(p, TYPES[ext(p)]) });
}
async function openHtml(blob, meta) {
  const d = new DOMParser().parseFromString(decode(new Uint8Array(await blob.arrayBuffer())), 'text/html'), title = d.querySelector('title')?.textContent.trim() || d.querySelector('h1')?.textContent.trim();
  d.querySelectorAll('nav,footer,aside,header nav').forEach(e => e.remove()); const main = d.querySelector('article') || d.querySelector('main'); if (main && main.textContent.length > d.body.textContent.length * .4) d.body.replaceChildren(main);
  const author = d.querySelector('meta[name=author]')?.getAttribute('content') || '', el = clean(d, 's0'); el.querySelectorAll('[style]').forEach(e => e.removeAttribute('style')); if (el.textContent.trim().length < 2) throw new BookError('This web page has no text in it.');
  return { type: 'flow', info: { title: title || nameParts(meta.name).title, author, lang: d.documentElement.lang || 'en' }, css: '', secs: [{ href: 's0', el, cls: 'plain', len: el.textContent.length }], toc: [], fonts: async () => [], pic: async () => null };
}

/* ---------- Comics ---------- */
async function openCbz(blob, meta) {
  const z = await readZip(blob), names = z.names.filter(n => isPic(n) && !/^__MACOSX|\/\._/.test(n)).sort(naturally), sizes = meta.sizes || {}; if (!names.length) throw new BookError('There are no pictures in this comic.');
  const x = await z.text('ComicInfo.xml') || '', g = n => new DOMParser().parseFromString(x.match(new RegExp(`<${n}>([^<]*)<`))?.[1] || '', 'text/html').body.textContent.trim();
  const info = { title: g('Title') || (g('Series') ? `${g('Series')}${g('Number') ? ` ${g('Number')}` : ''}` : nameParts(meta.name).title), author: g('Writer') || nameParts(meta.name).author, lang: 'en', cover: () => z.blob(names[0], TYPES[ext(names[0])]) }; if (meta.infoOnly) return info;
  if (!meta.sizes) for (const n of names) sizes[n] = await picSize(z, n).catch(() => null) || [1000, 1500];
  return { type: 'fixed', info, sizes, css: '', toc: [], pages: names.map(n => ({ w: sizes[n][0], h: sizes[n][1], pic: n })), pic: async p => z.blob(p, TYPES[ext(p)]), fonts: async () => [] };
}

/* ---------- PDF ---------- */
let lib = null; const V = new URL('vendor/pdf/', import.meta.url).href;
const pdfjs = () => lib ||= import('./vendor/pdf/pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs'; return m; }).catch(e => { lib = null; throw e; });
async function loadPdf(blob, askPw, pw) {
  const L = await pdfjs(), first = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  const range = new L.PDFDataRangeTransport(blob.size, first); range.requestDataRange = (a, b) => { blob.slice(a, b).arrayBuffer().then(x => range.onDataRange(a, new Uint8Array(x))); };
  const task = L.getDocument({ range, disableAutoFetch: true, disableStream: true, rangeChunkSize: 262144, cMapUrl: V + 'cmaps/', cMapPacked: true, standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/', iccUrl: V + 'iccs/', password: pw || undefined, verbosity: 0 }); let used = pw;
  task.onPassword = async (set, why) => { const p = askPw ? await askPw(why === 2) : null; if (p == null) { task.destroy(); return; } used = p; set(p); };
  try { const pdf = await task.promise; pdf.usedPw = used; pdf.quit = () => task.destroy(); return pdf; } catch (e) { if (e?.name === 'PasswordException' || /destroyed/i.test(e?.message)) throw new BookError('This PDF needs its password.'); throw new BookError('This PDF is damaged, so it cannot be opened. Try downloading it again.'); }
}
export async function openPdf(blob, meta) {
  const pdf = await loadPdf(blob, meta.askPw, meta.pw), n = pdf.numPages, md = await pdf.getMetadata().catch(() => null), nm = nameParts(meta.name), mt = md?.info?.Title?.trim() || '', good = mt.length > 2 && !/untitled|^microsoft|\.(docx?|pdf|indd|tex|dvi|qxd)\b|^\W*$/i.test(mt);
  const info = { title: good ? mt : nm.title, author: (md?.info?.Author || '').trim() || nm.author, lang: /^[a-z]{2}/i.test(md?.info?.Language || '') ? md.info.Language : 'en', count: n, pw: pdf.usedPw };
  const pages = Array.from({ length: n }, () => null), get = async i => { const p = await pdf.getPage(i + 1), v = p.getViewport({ scale: 1 }); pages[i] ||= { w: v.width, h: v.height }; return p; }; await get(0);
  const texts = new Map();
  const book = { type: 'fixed', info, css: '', toc: [], pages, fonts: async () => [], pic: async () => null, pdf, close: () => pdf.quit(), size: async i => { if (!pages[i]) await get(i); return pages[i]; } };
  book.text = async i => { if (!texts.has(i)) { texts.set(i, (async () => { const p = await get(i), t = await p.getTextContent(); return { items: t.items.filter(x => x.str !== undefined), styles: t.styles, view: p.getViewport({ scale: 1 }) }; })()); if (texts.size > 60) texts.delete(texts.keys().next().value); } return texts.get(i); };
  book.plain = async i => (await book.text(i)).items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('');
  book.draw = async (i, canvas, width) => { const p = await get(i), v = p.getViewport({ scale: width / pages[i].w }); canvas.width = Math.round(v.width); canvas.height = Math.round(v.height); return p.render({ canvas, viewport: v }); };
  book.place = async dest => { try { const d = typeof dest === 'string' ? await pdf.getDestination(dest) : dest; if (!d) return -1; return typeof d[0] === 'number' ? d[0] : await pdf.getPageIndex(d[0]); } catch { return -1; } };
  book.links = async i => { const p = await get(i), v = p.getViewport({ scale: 1 }); return (await p.getAnnotations()).filter(a => a.subtype === 'Link' && (a.url || a.dest)).map(a => { const [x1, y1] = v.convertToViewportPoint(a.rect[0], a.rect[1]), [x2, y2] = v.convertToViewportPoint(a.rect[2], a.rect[3]); return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), url: /^(https?|mailto):/i.test(a.url || '') ? a.url : '', dest: a.dest }; }); };
  book.readToc = async () => { const out = [], walk = async (l, lv) => { for (const o of l || []) { out.push({ title: (o.title || '').trim(), page: await book.place(o.dest), lv }); if (out.length < 600) await walk(o.items, lv + 1); } }; await walk(await pdf.getOutline().catch(() => null), 0); return out.filter(t => t.title && t.page >= 0); };
  return book;
}
// The same PDF as flowing text. Every page start keeps a mark, so the place carries over between both views
export async function pdfFlow(book, step) {
  const n = book.pages.length, pages = []; let chars = 0;
  for (let i = 0; i < n; i++) { const t = await book.text(i); pages.push(t.items.map(x => { const [a, b] = t.view.convertToViewportPoint(x.transform[4], x.transform[5]); return { s: x.str, x: a, y: b, w: x.width, h: Math.hypot(x.transform[2], x.transform[3]) || x.height }; })); chars += t.items.reduce((s, x) => s + x.str.length, 0); if (step && i % 8 === 0) { step(i / n); await new Promise(r => setTimeout(r)); } }
  if (chars < n * 40) throw new BookError('This PDF is made of scanned pictures, so there is no text to show as book pages.');
  const blocks = flowText(pages), toc = await book.readToc(), top = toc.filter(t => t.lv === 0), starts = new Set(top.length > 1 && top.length < n * .7 ? top.map(t => t.page) : []), secs = [], key = x => x.toLowerCase().replace(/^\s*(chapter\s+)?[\divx.]+[.:)\s]+(?=\S)/, '').replace(/[^\p{L}\p{N}]/gu, ''), left = toc.map((t, i) => ({ i, k: key(t.title), page: t.page, lv: t.lv })); let cur = null, at = -1;
  for (const b of blocks) {
    const bk = b.text.length < 160 ? key(b.text) : '', hd = bk && left.find(t => t.k === bk && Math.abs(t.page - b.page) < 2); if (hd) left.splice(left.indexOf(hd), 1);
    if (!cur || (b.page !== at && (starts.has(b.page) || cur.n > 70000))) { cur = { html: '', n: 0 }; secs.push(cur); }
    let m = ''; while (at < b.page) { at++; m += `<a id="p${at}"></a>`; }
    if (hd) m += `<a id="t${hd.i}"></a>`; cur.html += hd ? `<h${hd.lv ? 3 : 2}>${m}${esc(b.text)}</h${hd.lv ? 3 : 2}>` : b.kind === 'h' ? `<h3>${m}${esc(b.text)}</h3>` : `<p>${m}${esc(b.text)}</p>`; cur.n += b.text.length;
  }
  const out = plain(secs.map(s => ({ title: '', html: s.html })), { ...book.info }); const where = new Map(); out.secs.forEach(s => s.el.querySelectorAll('a[data-id]').forEach(a => where.set(a.dataset.id, s.href)));
  const spot = p => { for (let i = p; i < n; i++) if (where.has('p' + i)) return `${where.get('p' + i)}#p${i}`; return out.secs[0].href; };
  out.toc = toc.map((t, i) => ({ title: t.title, lv: t.lv, to: where.has('t' + i) ? `${where.get('t' + i)}#t${i}` : spot(t.page) })); out.spot = spot; out.fromPdf = true; return out;
}

export async function openBook(kind, blob, meta) {
  if (kind === 'epub') return openEpub(blob, meta); if (kind === 'pdf') return openPdf(blob, meta); if (kind === 'cbz') return openCbz(blob, meta); if (kind === 'docx') return openDocx(blob, meta); if (kind === 'html') return openHtml(blob, meta);
  const t = decode(new Uint8Array(await blob.arrayBuffer())), nm = nameParts(meta.name); if (!t.trim()) throw new BookError('This file has no text in it.');
  if (kind === 'md') { const l = mdBook(t); return plain(l, { title: t.match(/^#\s+(.+)$/m)?.[1].replace(/[*_`]/g, '') || nm.title, author: nm.author }); }
  const g = n => t.slice(0, 3000).match(new RegExp(`^${n}:\\s*(.+)$`, 'm'))?.[1].trim(); return plain(textBook(t), { title: g('Title') || nm.title, author: g('Author') || nm.author });
}
