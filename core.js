// Pure helpers without a page: tested with `node --test tests/core.test.js`
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);

/* ---------- Paths inside a book file ---------- */
export function join(base, rel) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) return rel;
  const [p, frag] = rel.split('#'), out = p.startsWith('/') ? [] : base.split('/').slice(0, -1);
  if (!p) return base + (frag ? '#' + frag : '');
  for (const s of p.split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s);
  let r = out.join('/'); try { r = decodeURIComponent(r); } catch { /* a name with a plain % */ }
  return r + (frag ? '#' + frag : '');
}

/* ---------- Zip: read from a Blob without loading all of it, write without compression ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc32(b, c = 0) { c = ~c; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
const MAX = 400 * 1024 * 1024; // one unpacked file; stops a broken or hostile zip from filling the memory
export async function readZip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer()); let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip');
  const size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true), buf = await blob.slice(at, at + size).arrayBuffer(), d = new DataView(buf), files = new Map(), dec = new TextDecoder();
  for (let i = 0; i + 46 <= d.byteLength && d.getUint32(i, true) === 0x02014b50;) {
    const nl = d.getUint16(i + 28, true), name = dec.decode(new Uint8Array(buf, i + 46, nl));
    if (!name.endsWith('/')) files.set(name, { flag: d.getUint16(i + 8, true), how: d.getUint16(i + 10, true), zip: d.getUint32(i + 20, true), len: d.getUint32(i + 24, true), at: d.getUint32(i + 42, true) });
    i += 46 + nl + d.getUint16(i + 30, true) + d.getUint16(i + 32, true);
  }
  const lower = new Map([...files.keys()].map(k => [k.toLowerCase(), k]));
  const find = n => files.get(n) || files.get(lower.get(String(n).toLowerCase()));
  async function part(n) {
    const f = find(n); if (!f) return null; if (f.flag & 1) throw new Error('locked'); if (f.len > MAX) throw new Error('big');
    const h = new DataView(await blob.slice(f.at, f.at + 30).arrayBuffer()), s = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    return { f, raw: blob.slice(s, s + f.zip) };
  }
  async function bytes(n) {
    const p = await part(n); if (!p) return null;
    if (p.f.how === 0) return new Uint8Array(await p.raw.arrayBuffer());
    if (p.f.how !== 8) throw new Error('zip');
    const rd = p.raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), out = []; let len = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; len += value.length; if (len > MAX) { rd.cancel(); throw new Error('big'); } out.push(value); }
    const all = new Uint8Array(len); let o = 0; for (const c of out) { all.set(c, o); o += c.length; } return all;
  }
  return { names: [...files.keys()], has: n => !!find(n), size: n => find(n)?.len || 0, bytes, text: async n => { const b = await bytes(n); return b && decode(b); },
    // A file stored without compression comes back as a piece of the original, so it costs no memory
    blob: async (n, type) => { const p = await part(n); return p && (p.f.how === 0 ? p.raw.slice(0, p.raw.size, type) : new Blob([await bytes(n)], { type })); } };
}
export async function writeZip(items) { // [[name, Blob]]
  const enc = new TextEncoder(), parts = [], dir = []; let at = 0, dlen = 0;
  for (const [name, b] of items) {
    const n = enc.encode(name); let crc = 0; for (let o = 0; o < b.size; o += 4194304) crc = crc32(new Uint8Array(await b.slice(o, o + 4194304).arrayBuffer()), crc);
    const head = (sig, central) => { const v = new DataView(new ArrayBuffer(central ? 46 : 30)); let i = 0; const u4 = x => { v.setUint32(i, x, true); i += 4; }, u2 = x => { v.setUint16(i, x, true); i += 2; };
      u4(sig); if (central) u2(20); u2(20); u2(0x800); u2(0); u2(0); u2(0x21); u4(crc); u4(b.size); u4(b.size); u2(n.length); u2(0); if (central) { u2(0); u2(0); u2(0); u4(0); u4(at); } return v.buffer; };
    dir.push(head(0x02014b50, true), n); dlen += 46 + n.length; parts.push(head(0x04034b50), n, b); at += 30 + n.length + b.size;
    if (at > 4e9) throw new Error('big');
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, items.length, true); e.setUint16(10, items.length, true); e.setUint32(12, dlen, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, e.buffer], { type: 'application/zip' });
}
export function decode(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/* ---------- Picture size from the first bytes, so pages can be laid out before pictures load ---------- */
export function imgSize(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  try {
    if (b[0] === 0x89 && s(1, 3) === 'PNG') return [d.getUint32(16), d.getUint32(20)];
    if (s(0, 3) === 'GIF') return [d.getUint16(6, true), d.getUint16(8, true)];
    if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') {
      if (s(12, 4) === 'VP8X') return [1 + (b[24] | b[25] << 8 | b[26] << 16), 1 + (b[27] | b[28] << 8 | b[29] << 16)];
      if (s(12, 4) === 'VP8L') { const v = d.getUint32(21, true); return [(v & 0x3fff) + 1, (v >> 14 & 0x3fff) + 1]; }
      return [d.getUint16(26, true) & 0x3fff, d.getUint16(28, true) & 0x3fff];
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let turn = false;
      for (let i = 2; i < b.length - 9;) {
        if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m === 1 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue; }
        if (m === 0xe1 && s(i + 4, 4) === 'Exif') turn = exifTurn(d, i + 10);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { const h = d.getUint16(i + 5), w = d.getUint16(i + 7); return turn ? [h, w] : [w, h]; }
        i += 2 + d.getUint16(i + 2);
      }
    }
    const t = new TextDecoder().decode(b.subarray(0, 2000));
    if (/<svg/i.test(t)) { const tag = t.match(/<svg[^>]*>/i)?.[0] || '', v = tag.match(/viewBox=["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i), w = tag.match(/\swidth=["']([\d.]+)(px)?["']/i), h = tag.match(/\sheight=["']([\d.]+)(px)?["']/i); if (w && h) return [+w[1], +h[1]]; if (v) return [+v[1], +v[2]]; }
  } catch { /* cut-off file */ }
  return null;
}
function exifTurn(d, o) { try { const le = d.getUint16(o) === 0x4949, i = o + d.getUint32(o + 4, le), n = d.getUint16(i, le); for (let k = 0; k < n; k++) if (d.getUint16(i + 2 + k * 12, le) === 0x112) return d.getUint16(i + 10 + k * 12, le) >= 5; } catch { /* no direction */ } return false; }

/* ---------- Search: ignores capitals, accents, curly quotes and line breaks ---------- */
export function fold(t) { // [folded text, where each letter came from]
  let out = ''; const map = []; let gap = true;
  for (let i = 0; i < t.length; i++) {
    let c = t[i];
    if (/\s/.test(c)) { if (!gap) { out += ' '; map.push(i); gap = true; } continue; }
    if (c === '\u00ad') continue;
    c = c === '’' || c === '‘' ? "'" : c === '“' || c === '”' ? '"' : c === '–' || c === '—' ? '-' : c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const x of c) for (let k = 0; k < x.length; k++) { out += x[k]; map.push(i); }
    if (c) gap = false;
  }
  return [out, map];
}
export function findAll(text, q, max = 200) {
  const [f, map] = fold(text), n = fold(q)[0].trim(), out = []; if (!n) return out;
  for (let i = f.indexOf(n); i >= 0 && out.length < max; i = f.indexOf(n, i + n.length)) out.push([map[i], map[i + n.length - 1] + 1]);
  return out;
}
export const snippet = (t, s, e, n = 48) => { const a = t.slice(Math.max(0, s - n), s).replace(/\s+/g, ' '), b = t.slice(e, e + n * 1.6).replace(/\s+/g, ' '); return [s > n ? '…' + a.replace(/^\S*\s/, '') : a, t.slice(s, e).replace(/\s+/g, ' '), t.length > e + n * 1.6 ? b.replace(/\s\S*$/, '') + '…' : b]; };
export function sentences(t, lang, cuts) { // cuts: places where a new paragraph starts
  if (cuts) { const l = [...new Set([0, ...cuts, t.length])].sort((a, b) => a - b), all = []; for (let i = 1; i < l.length; i++) for (const [a, b] of sentences(t.slice(l[i - 1], l[i]).replace(/\s/g, ' '), lang)) all.push([a + l[i - 1], b + l[i - 1]]); return all; }
  const out = []; let parts; t = t.replace(/([^\n])\n(?=[^\S\n]*\S)/g, '$1 '); // a line end inside a paragraph is only a space
  try { parts = [...new Intl.Segmenter(lang || 'en', { granularity: 'sentence' }).segment(t)].map(x => [x.index, x.segment]); } catch { parts = [...t.matchAll(/[^.!?\n]+[.!?]*["”’)]*\s*/g)].map(m => [m.index, m[0]]); }
  parts = parts.reduce((l, [i, s]) => { const p = l.at(-1); if (p && /(^|[\s(“"‘])(Mr|Mrs|Ms|Mme|Mlle|Dr|St|Sr|Jr|Prof|Rev|Capt|Col|Gen|Lt|Sgt|Hon|Messrs|No|vs|[A-Z])\.\s*$/.test(p[1]) && /^[A-Z\d]/.test(s)) p[1] += s; else l.push([i, s]); return l; }, []); // “Mr. Bingley” is not two sentences
  for (const [i, s] of parts) { // blank lines end a sentence too; very long ones are split at a comma
    let o = i; for (const p of s.split(/(\n\s*\n)/)) {
      let r = p, k = o; while (r.length > 260) { const c = Math.max(r.lastIndexOf(', ', 240), r.lastIndexOf('; ', 240)), at = c > 60 ? c + 2 : r.lastIndexOf(' ', 240) > 60 ? r.lastIndexOf(' ', 240) + 1 : 240; out.push([k, k + at]); r = r.slice(at); k += at; }
      out.push([k, k + r.length]); o += p.length;
    }
  }
  return out.map(([a, b]) => { while (a < b && /\s/.test(t[a])) a++; while (b > a && /\s/.test(t[b - 1])) b--; return [a, b]; }).filter(([a, b]) => /[\p{L}\p{N}]/u.test(t.slice(a, b)));
}

/* ---------- Turning a page: where the paper folds when its corner is at (px, py) ----------
   The spine is x = 0, the page is 0..W by 0..H, and the corner starts at (W, 0) or (W, H).
   front: what still lies flat. under: the opening that shows the next page. back: the flap, as a shape and a matrix. */
export const cut = (poly, mx, my, nx, ny) => { const out = [], d = p => (p[0] - mx) * nx + (p[1] - my) * ny; poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], da = d(a), db = d(b); if (da >= 0) out.push(a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }); return out; };
export function hold(W, H, top, px, py) { // paper does not stretch: keep the corner within reach of the spine
  const cy = top ? 0 : H, far = Math.hypot(W, H);
  const pull = (ox, oy, r) => { const d = Math.hypot(px - ox, py - oy); if (d > r) { px = ox + (px - ox) * r / d; py = oy + (py - oy) * r / d; } };
  pull(0, cy, W); pull(0, H - cy, far); pull(0, cy, W); return [px, py];
}
export function curl(W, H, top, px, py) {
  [px, py] = hold(W, H, top, px, py); const cy = top ? 0 : H, dx = W - px, dy = cy - py, len = Math.hypot(dx, dy); if (len < .5) return null;
  const n = [dx / len, dy / len], m = [(W + px) / 2, (cy + py) / 2], page = [[0, 0], [W, 0], [W, H], [0, H]], dot = 2 * (m[0] * n[0] + m[1] * n[1]);
  return { p: [px, py], n, m, len, under: cut(page, m[0], m[1], n[0], n[1]), front: cut(page, m[0], m[1], -n[0], -n[1]), A: [1 - 2 * n[0] * n[0], -2 * n[0] * n[1], -2 * n[0] * n[1], 1 - 2 * n[1] * n[1]], b: [dot * n[0], dot * n[1]] };
}

/* ---------- Plain text and Markdown ---------- */
const HEAD = /^\s*(?:(?:chapter|book|part|act|kabanata|kapitulo|bahagi)\s+(?:\d+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|una|ikalawa)\b.{0,70}|(?:prologue|epilogue|introduction|preface|foreword|afterword|panimula|wakas)\s*[.:]?)\s*$/i;
export function textBook(t) { // [{title, html}]
  t = t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'); const lines = t.split('\n'), filled = lines.filter(l => l.trim());
  const long = filled.filter(l => l.length > 90).length / (filled.length || 1), wrapped = long < .25 && /\n\s*\n/.test(t.trim());
  const paras = wrapped ? t.split(/\n\s*\n+/).map(p => p.replace(/^\n+|\s+$/g, '')) : lines.map(l => l.trim()); const secs = [], it = s => esc(s).replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_]{1,300}?\S|\S)_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>'); let cur = { title: '', html: '', n: 0, own: false };
  const push = () => { if (cur.html) secs.push(cur); };
  for (const p of paras) {
    if (!p.trim()) continue;
    if (p.length < 90 && HEAD.test(p.replace(/\n/g, ' '))) { push(); const h = p.trim().replace(/[.:]?\s*\n\s*/g, ': '); cur = { title: h, html: `<h2>${esc(h)}</h2>`, n: 0, own: true }; continue; }
    if (cur.n > 60000 && !cur.own) { push(); cur = { title: '', html: '', n: 0, own: false }; }
    const ls = p.split('\n'), verse = wrapped && ls.length > 1 && ls.filter(l => /^\s{2,}/.test(l)).length > ls.length * .6;
    cur.html += /^\s*([*_=~-]\s*){3,}$/.test(p) ? '<hr>' : verse ? `<p class="verse">${it(ls.map(l => l.trim()).join('\n')).replace(/\n/g, '<br>')}</p>` : `<p>${it(p.replace(/\s*\n\s*/g, ' ').trim())}</p>`; cur.n += p.length;
  }
  push(); return secs.length ? secs.map((s, i) => ({ title: s.title || (secs.length > 1 ? `Part ${i + 1}` : ''), html: s.html })) : [{ title: '', html: '<p></p>' }];
}
export function mdBook(t) {
  t = t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, ''); const L = t.split('\n'), secs = []; let html = '', title = '', i = 0;
  const inl = s => { const keep = []; s = s.replace(/`([^`]+)`/g, (_, c) => `\0${keep.push(`<code>${esc(c)}</code>`) - 1}\0`); s = esc(s).replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/(\*\*|__)(?=\S)(.+?)\1/g, '<strong>$2</strong>').replace(/(^|[^\w*])[*_](?=\S)([^*_]+?)[*_](?!\w)/g, '$1<em>$2</em>').replace(/~~(.+?)~~/g, '<del>$1</del>'); return s.replace(/\0(\d+)\0/g, (_, n) => keep[n]); };
  const push = () => { if (html.trim()) secs.push({ title, html }); html = ''; title = ''; };
  while (i < L.length) {
    const l = L[i]; let m;
    if (!l.trim()) { i++; continue; }
    if (/^(```|~~~)/.test(l)) { const f = l.slice(0, 3), b = []; i++; while (i < L.length && !L[i].startsWith(f)) b.push(L[i++]); i++; html += `<pre>${esc(b.join('\n'))}</pre>`; continue; }
    if ((m = l.match(/^(#{1,6})\s+(.+?)\s*#*$/))) { const n = m[1].length; if (n <= 2 && html.replace(/<h1>.*?<\/h1>/, '').trim()) push(); const plain = m[2].replace(/[*_`]/g, ''); if (n <= 2 && (!title || n === 1)) title = plain; html += `<h${n}>${inl(m[2])}</h${n}>`; i++; continue; }
    if (/^\s*([-*_]\s*){3,}$/.test(l)) { html += '<hr>'; i++; continue; }
    if (/^>/.test(l)) { const b = []; while (i < L.length && /^>/.test(L[i])) b.push(L[i++].replace(/^>\s?/, '')); html += `<blockquote>${b.join('\n').split(/\n\s*\n/).map(p => `<p>${inl(p.replace(/\n/g, ' '))}</p>`).join('')}</blockquote>`; continue; }
    if ((m = l.match(/^\s*([-*+]|\d+[.)])\s+/))) { const o = /\d/.test(m[1]), it = []; while (i < L.length && L[i].trim()) { const k = L[i].match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/); if (k) it.push(k[1]); else it[it.length - 1] += ' ' + L[i].trim(); i++; } html += `<${o ? 'ol' : 'ul'}>${it.map(x => `<li>${inl(x)}</li>`).join('')}</${o ? 'ol' : 'ul'}>`; continue; }
    if (/\|/.test(l) && /^\s*\|?[\s:|-]+$/.test(L[i + 1] || '') && /-/.test(L[i + 1])) { const row = x => x.trim().replace(/^\||\|$/g, '').split('|').map(c => inl(c.trim())); html += `<table><tr>${row(l).map(c => `<th>${c}</th>`).join('')}</tr>`; i += 2; while (i < L.length && /\|/.test(L[i])) html += `<tr>${row(L[i++]).map(c => `<td>${c}</td>`).join('')}</tr>`; html += '</table>'; continue; }
    const p = []; while (i < L.length && L[i].trim() && !/^(#{1,6}\s|```|~~~|>|\s*[-*+]\s)/.test(L[i])) p.push(L[i++]); if (!p.length) p.push(L[i++]); html += `<p>${inl(p.join('\n')).replace(/ {2,}\n/g, '<br>').replace(/\n/g, ' ')}</p>`;
  }
  push(); return secs.length ? secs : [{ title: '', html: '<p></p>' }];
}

/* ---------- PDF pages as flowing book text ----------
   pages: [[{s, x, y, w, h}]] in reading order, y grows downward. Returns [{page, kind: 'p' | 'h', text, join}] */
export function flowText(pages) {
  const all = pages.map(items => {
    const lines = []; let L = null;
    for (const it of items) {
      if (!it.s) continue; const same = L && Math.abs(it.y - L.y) < Math.max(it.h, L.h) * .55 && it.x > L.x1 - Math.max(it.h, 4) * 1.5 && it.x < L.x1 + Math.max(it.h, 4) * 6;
      if (same) { if (it.x > L.x1 + it.h * .18 && !/\s$/.test(L.s) && !/^\s/.test(it.s)) L.s += ' '; L.s += it.s; L.x1 = Math.max(L.x1, it.x + it.w); if (it.s.trim() && it.h > L.h) { L.h = it.h; } }
      else if (it.s.trim()) { L = { s: it.s, x: it.x, x1: it.x + it.w, y: it.y, h: it.h }; lines.push(L); }
    }
    return lines.map(l => ({ ...l, s: l.s.replace(/\s+/g, ' ').trim() })).filter(l => l.s);
  });
  const sizes = {}; for (const p of all) for (const l of p) { const k = Math.round(l.h * 2) / 2; sizes[k] = (sizes[k] || 0) + l.s.length; } const body = +(Object.entries(sizes).sort((a, b) => b[1] - a[1])[0]?.[0] || 10);
  // Page numbers and headers: the outer lines that repeat on many pages
  const key = s => s.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' '), seen = {}; const edge = p => { const o = [...p].sort((a, b) => a.y - b.y); return [...o.slice(0, 2), ...o.slice(-2)]; };
  for (const p of all) for (const k of new Set(edge(p).map(l => key(l.s)))) seen[k] = (seen[k] || 0) + 1;
  const drop = Math.max(3, all.length * .12), out = [];
  all.forEach((p, page) => {
    const ed = new Set(edge(p)), ls = p.filter(l => !(ed.has(l) && (seen[key(l.s)] >= drop || /^[-–\s]*(\d{1,4}|[ivxlc]{1,7})[-–\s]*$/i.test(l.s)))); if (!ls.length) return;
    const gaps = ls.slice(1).map((l, i) => l.y - ls[i].y).filter(g => g > 0 && g < body * 3).sort((a, b) => a - b), step = gaps[gaps.length >> 1] || body * 1.3; let prev = null;
    for (const l of ls) {
      const big = l.h > body * 1.17 && l.s.length < 140, last = out[out.length - 1], right = prev && Math.max(...ls.filter(k => Math.abs(k.x - prev.x) < body * 4).map(k => k.x1)), ends = /[.!?:;”"’)]$/.test(last?.text || '');
      if (big) { if (last?.kind === 'h' && prev && prev.h > body * 1.17 && Math.abs(prev.h - l.h) < 1.5 && l.y - prev.y < l.h * 2.2 && l.y > prev.y) last.text += ' ' + l.s; else out.push({ page, kind: 'h', text: l.s, size: l.h }); prev = l; continue; }
      let fresh = !last || last.kind === 'h';
      if (!fresh && !prev) fresh = ends && (last.short || l.x > Math.min(...ls.map(k => k.x)) + body * .8); // over a page break
      else if (!fresh) { const col = l.y < prev.y - body; const indent = l.x > prev.x + body * .7 && l.x < prev.x + body * 5, gap = l.y - prev.y > step * 1.4, short = prev.x1 < right - body * 3; fresh = col ? ends && short : gap || (indent && (ends || short)) || (short && ends); }
      if (/^([•▪●◦‣]|\(?\d{1,2}[.)])\s/.test(l.s) && prev && (l.x !== prev.x || prev.x1 < right - body * 2)) fresh = true;
      if (fresh) out.push({ page, kind: 'p', text: l.s });
      else if (/[a-z]-$/.test(last.text) && /^[a-z]/.test(l.s)) last.text = last.text.slice(0, -1) + l.s; else last.text += ' ' + l.s;
      const now = out[out.length - 1]; now.short = right ? l.x1 < right - body * 3 : false; prev = l;
    }
  });
  return out.filter(b => b.text.trim()).map(({ page, kind, text, size }) => ({ page, kind, text, size }));
}

/* ---------- Reading time ---------- */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function streak(days, goal, now = new Date()) { // days in a row that reached the goal; today counts only once reached
  let n = 0; const d = new Date(now), ok = () => (days[dayKey(d)] || 0) >= goal * 60; if (!ok()) d.setDate(d.getDate() - 1); while (ok()) { n++; d.setDate(d.getDate() - 1); } return n;
}
export const mins = s => { const m = Math.round(s / 60); return s > 0 && m < 1 ? '1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export const speed = r => { const base = 1000; return r && r.sec > 300 && r.chars > 2000 ? clamp(r.chars / (r.sec / 60), 300, 3500) : base; }; // letters per minute
export const naturally = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
export const nameParts = f => { const n = f.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim(), m = n.match(/^(.{2,80}?)\s+[-–]\s+(.{2,80})$/); return m ? { title: m[1], author: m[2] } : { title: n || 'Untitled', author: '' }; };
