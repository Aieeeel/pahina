// The book on the desk: lays text out into pages, and turns the paper
import { clamp, curl, findAll } from './core.js';
import { el, $, $$ } from './ui.js';
import { set } from './store.js';
const GAP = 48, frame = () => new Promise(r => setTimeout(r)), poly = p => `polygon(${p.map(a => `${a[0].toFixed(1)}px ${a[1].toFixed(1)}px`).join(',')})`;
export const FONTS = { book: ['Book’s own', 'Literata, Georgia, serif'], literata: ['Literata', 'Literata, Georgia, serif'], garamond: ['Garamond', '"EB Garamond", Garamond, serif'], atkinson: ['Easy read', '"Atkinson Hyperlegible Next", Verdana, sans-serif'], system: ['Plain', 'system-ui, sans-serif'] };

/* ---------- Letters: a place in a book is (section, how many letters in) ---------- */
export function index(root) { if (root._ix) return root._ix; const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [], at = []; let n = 0; while (w.nextNode()) { nodes.push(w.currentNode); at.push(n); n += w.currentNode.data.length; } return root._ix = { nodes, at, n }; }
const nodeAt = (ix, off) => { let a = 0, b = ix.at.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (ix.at[m] <= off) a = m; else b = m - 1; } return a; };
export function rangeOf(root, a, b) { const ix = index(root); if (!ix.nodes.length) return null; a = clamp(a, 0, ix.n); b = clamp(b, a, ix.n); const i = nodeAt(ix, a), j = nodeAt(ix, Math.max(a, b - 1)), r = document.createRange(); r.setStart(ix.nodes[i], Math.min(a - ix.at[i], ix.nodes[i].length)); r.setEnd(ix.nodes[j], Math.min(b - ix.at[j], ix.nodes[j].length)); return r; }
export function offOf(root, node, off) { const ix = index(root); if (node.nodeType !== 3) { const r = document.createRange(); r.selectNodeContents(root); try { r.setEnd(node, off); } catch { return 0; } return r.toString().length; } const i = ix.nodes.indexOf(node); return i < 0 ? 0 : ix.at[i] + off; }
export const elOff = (root, e) => { const r = document.createRange(); r.selectNodeContents(root); r.setEndBefore(e); return r.toString().length; };

const LETTER = /(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}])[\p{L}\p{M}\p{N}]/u; // a selection takes whole words
export class Pages {
  constructor(host, on) {
    this.host = host; this.on = on; this.live = new Map(); this.pool = []; this.v = 0; this.marks = []; this.tmp = {}; this.urls = new Map(); this.z = 1; this.zx = this.zy = 0; this.t = null; this.zi = 0;
    host.innerHTML = '<div class="book"><div class="board"></div><div class="edges l"></div><div class="edges r"></div><div class="slots"></div><div class="ribbon" hidden></div></div><div class="gauge" aria-hidden="true"></div>';
    this.book = $('.book', host); this.slots = $('.slots', host); this.gauge = $('.gauge', host); this.blank = el('div', 'face blank flapback', '<div class="sh"></div>'); this.under = el('div', 'under'); this.cast = el('div', 'cast', '<i></i>'); this.slots.append(this.blank, this.under, this.cast); this.hush();
    this.input();
  }
  hush() { for (const e of [this.blank, this.under, this.cast]) e.style.display = 'none'; }
  async load(doc, coverUrl) {
    this.doc = doc; this.flow = doc.type === 'flow'; this.coverUrl = coverUrl; this.drop(); this.probeAt = null; this.gauge.replaceChildren();
    if (this.flow) { this.byHref = new Map(doc.secs.map((s, i) => [s.href, i])); this.len = [0]; doc.secs.forEach((s, i) => { this.len.push(this.len[i] + Math.max(1, s.len)); for (const im of s.el.querySelectorAll('img[data-src]')) { const w = +im.getAttribute('width') || 300, h = +im.getAttribute('height') || 300; im.style.setProperty('--r', (w / h).toFixed(4)); } });
      this.toc = doc.toc.map(t => { const [h, f] = t.to.split('#'), sec = this.byHref.get(h); return { ...t, sec: sec ?? -1, frag: f || '', off: sec === undefined || !f ? 0 : this.fragOff(sec, f) }; }); let last = 0; for (const t of this.toc) { if (t.sec < 0) { t.sec = last; t.off = 0; t.dead = !t.to; } last = t.sec; }
    } else this.toc = (doc.toc || []).map(t => ({ ...t, sec: t.page ?? this.doc.index?.get(t.to.split('#')[0]) ?? 0, off: 0 }));
  }
  fragOff(sec, f) { const r = this.doc.secs[sec].el, e = r.querySelector(`[data-id="${CSS.escape(f)}"]`); return e ? elOff(r, e) : 0; }
  drop() { this.t = null; this.host.classList.remove('turning'); for (const f of this.pool) { f.job?.cancel?.(); f.remove(); } this.pool = []; this.live.clear(); }
  close() { this.drop(); cancelAnimationFrame(this.raf); for (const u of this.urls.values()) u.then(x => x && !x.startsWith('data:') && URL.revokeObjectURL(x)); this.urls.clear(); for (const k of ['y', 'g', 'b', 'r', 'note', 'hit', 'say']) globalThis.CSS?.highlights?.delete('mk-' + k); this.off?.abort(); }

  /* ---------- Sizes ---------- */
  box() {
    const vw = this.host.clientWidth, vh = this.host.clientHeight, lean = this.lean = this.host.closest('.lean') !== null, fs = this.fs = this.host.closest('.fs') !== null, cs = getComputedStyle(this.host), st = parseFloat(cs.getPropertyValue('--sat')) || 0, sb = parseFloat(cs.getPropertyValue('--sab')) || 0; let mode, W, H;
    if (!this.flow) this.ratio = (() => { const p = this.doc.pages[Math.min(1, this.doc.pages.length - 1)] || this.doc.pages[0] || { w: 2, h: 3 }; return p.w / p.h; })();
    this.pair = vw > 560 && (this.flow || this.ratio <= 1.15); this.wide = vw > vh * 1.05 && vw >= 760; /* pair: two pages fit here, wide: Automatic would show them */ mode = this.pair && set.pages !== '1' && (set.pages === '2' || this.wide) ? 'spread' : 'single';
    const sp = mode === 'spread', padX = lean ? (sp ? 14 : 0) : fs ? 22 : 46, padY = lean ? (sp ? 8 : 0) : fs ? (this.flow ? 8 : 0) : 14;
    if (this.flow && fs) { H = vh - padY * 2; W = sp ? (vw - padX * 2) / 2 : vw - padX * 2 - (lean && vw >= 600 ? 40 : 0); // full screen: the paper takes the whole screen
    } else if (this.flow) {
      H = Math.min(vh - padY * 2, 1100); W = sp ? (vw - padX * 2) / 2 : vw - padX * 2;
      if (sp) W = Math.min(W, H * (H < 520 ? 1.05 : .74)); else if (vw >= 600) W = Math.min(W - (lean ? 40 : 0), H * .74); if (sp || vw >= 600) H = Math.min(H, W * 1.62);
    } else { const mw = sp ? (vw - padX * 2) / 2 : vw - padX * 2, mh = vh - padY * 2; H = Math.min(mh, mw / this.ratio); W = H * this.ratio; }
    W = Math.floor(W); H = Math.floor(H); const full = !sp && this.flow && vw < 600;
    const ft = +((full ? 18 : fs ? clamp(W * .0325, 15, clamp(W * .0245, 20, 26)) : clamp(W * .0325, 15, 20)) * 1.085 ** set.size).toFixed(2), lh = +(ft * set.space).toFixed(2), side = (full ? 25 : W * .115) * [.6, 1, 1.45][set.margin], px = Math.round(fs && !full ? Math.max(side, (W - ft * [42, 35, 28][set.margin]) / 2) : side), /* wide paper gets wider margins, so a line stays easy to read */ pt = Math.round(full ? st + 44 : clamp(H * .088, 34, 84)), pb = Math.round(full ? sb + 42 : clamp(H * .088, 34, 84)), cw = W - px * 2, ch = Math.floor((H - pt - pb) / lh) * lh;
    return this.L = { mode, sp, W, H, fs: ft, lh, px, pt, cw, ch, full, vw, vh, lean };
  }
  async layout(pos, step, saved) { // saved: page counts from last time, by layout
    const token = this.token = {}; this.finish(); const L = this.box(); this.drop(); this.probeAt = null; this.gauge.replaceChildren(); this.book.style.width = (L.sp ? 2 : 1) * L.W + 'px'; this.book.style.height = L.H + 'px'; this.zoomTo(1);
    const v = { fs: L.fs + 'px', lh: L.lh + 'px', cw: L.cw + 'px', ch: L.ch + 'px', px: L.px + 'px', pt: L.pt + 'px', w: L.W + 'px', h: L.H + 'px', gap: GAP + 'px', ta: set.justify ? 'justify' : 'start', font: FONTS[set.font]?.[1] || FONTS.book[1] }; for (const k in v) this.host.style.setProperty('--' + k, v[k]);
    this.host.dataset.mode = L.mode; this.host.classList.toggle('full', L.full); this.host.classList.toggle('fixed', !this.flow); let out = null;
    if (this.flow) {
      const key = [5, L.cw, L.ch, L.fs, L.lh, set.font, set.own ? 1 : 0, set.justify ? 1 : 0, this.doc.secs.length, this.len.at(-1)].join('|'); let c = saved?.[key];
      if (!c) { c = { n: [], toc: [] }; let t = performance.now(); for (let i = 0; i < this.doc.secs.length; i++) { const f = this.mount(i); this.gauge.replaceChildren(f); this.heads(f); c.n.push(this.count(f)); this.toc.forEach((x, k) => { if (x.sec === i) c.toc[k] = x.off ? this.colOf(f, x.off, x.frag) : 0; }); if (performance.now() - t > 40) { step?.(i / this.doc.secs.length); await frame(); if (this.token !== token) return null; t = performance.now(); } } this.gauge.replaceChildren(); out = { key, c }; }
      this.counts = c.n; this.first = [0]; c.n.forEach((n, i) => this.first.push(this.first[i] + n)); this.N = this.first.at(-1); this.toc.forEach((t, k) => t.page = this.first[t.sec] + (c.toc[k] || 0)); this.F = [{ t: 'cover' }, ...(L.sp ? [{ t: 'end' }] : []), ...Array.from({ length: this.N }, (_, p) => ({ t: 'p', p }))]; this.lead = L.sp ? 2 : 1;
    } else { this.N = this.doc.pages.length; this.toc.forEach(t => t.page = t.sec); this.F = Array.from({ length: this.N }, (_, p) => ({ t: 'p', p })); this.lead = 0; }
    if (L.sp && this.F.length % 2 === 0) this.F.push({ t: 'blank' }); this.V = L.sp ? (this.F.length + 1) / 2 : this.F.length;
    this.v = pos?.cover ? 0 : this.viewOf(this.pageOf(pos || { sec: 0, off: 0 })); this.show(); return out || {};
  }
  mount(i) { const s = this.doc.secs[i], d = el('div', `bk flow ${set.own ? s.cls : 'plain'}${set.font === 'book' ? '' : ' myfont'}`); d.lang = this.doc.info.lang || 'en'; d.append(s.el.cloneNode(true)); d.sec = i; return d; }
  heads(f) { const s = this.doc.secs[f.sec]; if (!set.justify || s.hs) return; s.hs = true; const q = 'h1,h2,h3,h4,h5,h6', src = $$(q, s.el); $$(q, f).forEach((h, i) => { if (getComputedStyle(h).textAlign === 'justify') h.style.textAlign = src[i].style.textAlign = 'start'; }); } // titles are never stretched
  count(f) { return Math.max(1, Math.round((f.scrollWidth + GAP) / (this.L.cw + GAP))); }
  probe(sec) { for (const f of this.pool) if (f.flow?.sec === sec && !(this.t && (f === this.t.front || f === this.t.back))) return f.flow; if (this.probeAt?.sec !== sec) { this.probeAt = this.mount(sec); this.gauge.replaceChildren(this.probeAt); this.heads(this.probeAt); } return this.probeAt; }
  colOf(f, off, frag) {
    const fb = f.getBoundingClientRect(), base = fb.left, C = this.L.cw + GAP, zs = fb.width / f.offsetWidth || 1, col = r => Math.floor(((r.left - base) / zs + 2) / C); if (frag) { const e = f.querySelector(`[data-id="${CSS.escape(frag)}"]`), r = e?.getClientRects()[0]; if (r && r.height) return Math.max(0, col(r)); }
    const ix = index(f); if (!ix.nodes.length) return 0; let i = nodeAt(ix, clamp(off, 0, ix.n)); const r = document.createRange(); let k = clamp(off, 0, ix.n) - ix.at[i];
    for (let tries = 0; i < ix.nodes.length && tries < 60; i++, k = 0, tries++) { const d = ix.nodes[i].data; while (k < d.length && /\s/.test(d[k])) k++; if (k >= d.length) continue; r.setStart(ix.nodes[i], k); r.setEnd(ix.nodes[i], k + 1); const b = r.getClientRects()[0]; if (b && b.width + b.height) return Math.max(0, col(b)); }
    return Math.max(0, this.count(f) - 1);
  }
  startOff(sec, c) { if (c <= 0) return 0; if (c >= this.counts[sec]) return this.doc.secs[sec].len; const f = this.probe(sec); f._st ||= {}; if (f._st[c] !== undefined) return f._st[c]; let a = 0, b = index(f).n; while (a < b) { const m = (a + b) >> 1; if (this.colOf(f, m) >= c) b = m; else a = m + 1; } return f._st[c] = a; }

  /* ---------- Pages and places ---------- */
  pageOf(pos) { if (!this.flow) return clamp(pos.sec, 0, this.N - 1); const s = clamp(pos.sec, 0, this.counts.length - 1), n = this.counts[s]; return this.first[s] + (n > 1 && (pos.off || pos.frag) ? clamp(this.colOf(this.probe(s), pos.off || 0, pos.frag), 0, n - 1) : 0); }
  secOf(p) { let a = 0, b = this.counts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.first[m] <= p) a = m; else b = m - 1; } return [a, p - this.first[a]]; }
  posOf(p) { if (!this.flow) return { sec: p, off: 0 }; const [s, c] = this.secOf(p); return { sec: s, off: this.startOff(s, c) }; }
  span(p) { if (!this.flow) return { sec: p, a: 0, b: 1e9 }; const [s, c] = this.secOf(p); return { sec: s, a: this.startOff(s, c), b: this.startOff(s, c + 1) }; }
  viewOf(p) { const f = p + this.lead; return this.L.sp ? (f + 1) >> 1 : f; }
  at(v) { return this.L.sp ? [2 * v - 1, 2 * v] : [v]; }
  pagesAt(v = this.v) { return this.at(v).map(f => this.F[f]).filter(x => x?.t === 'p').map(x => x.p); }
  get page() { return this.pagesAt()[0] ?? 0; }
  get side() { return !this.L.sp || !this.v ? 0 : this.F?.[2 * this.v - 1]?.t === 'end' ? 1 : -1; } // of two open pages, the one to read first: -1 left, 1 right
  get cover() { return this.flow && this.v === 0; }
  loc() { return this.cover ? { sec: 0, off: 0, cover: true } : this.posOf(this.page); }
  done(pos) { return this.flow ? (this.len[pos.sec] + pos.off) / this.len.at(-1) : this.N > 1 ? pos.sec / (this.N - 1) : 1; }
  chap(p) { let r = null; for (const t of this.toc) { if (t.page <= p && t.lv < 2 && !t.dead) r = t; else if (t.page > p) break; } return r; }
  chapEnd(p) { for (const t of this.toc) if (t.page > p && t.lv < 2) return t.page; return this.N; }

  /* ---------- Sheets of paper ---------- */
  face(f, keep) {
    const F = this.F[f]; if (!F) return null; let e = this.live.get(f); if (e) return e; const spot = F.t === 'p' && this.flow ? this.secOf(F.p) : null, free = this.pool.filter(x => !keep.has(x.f)); 
    e = free.find(x => x.F.t === F.t && (F.t !== 'p' || (spot ? x.flow?.sec === spot[0] : false))) || (this.pool.length >= 9 || (free.length && F.t !== 'p') ? free.sort((a, b) => Math.abs(b.f - f) - Math.abs(a.f - f))[0] : null);
    if (!e) { e = el('div', 'face'); e.innerHTML = '<div class="pg"></div><div class="sh"></div>'; e.pg = e.firstChild; e.sh = e.lastChild; this.slots.append(e); this.pool.push(e); } else this.live.delete(e.f);
    e.f = f; this.live.set(f, e); const was = e.F; e.F = F; const right = !this.L.sp || f % 2 === 0; e.className = `face off ${F.t} ${right ? 'r' : 'l'}`; e.right = right; e.style.left = (this.L.sp && right ? this.L.W : 0) + 'px';
    if (F.t === 'p' && this.flow) this.fill(e, F.p, spot); else if (F.t === 'p') this.paint(e, F.p); else { e.flow = null; e.num = -1; e.pg.innerHTML = F.t === 'cover' ? `<img class="cv" alt="Cover" draggable="false" src="${this.coverUrl}">` : ''; if (was?.t === 'p') this.redraw(); } return e;
  }
  fill(e, p, [sec, col]) {
    if (e.flow?.sec !== sec) { e.pg.innerHTML = '<div class="hd"></div><div class="win"></div><div class="ft"></div>'; e.flow = this.mount(sec); e.pics = null; e.pg.children[1].append(e.flow); this.heads(e.flow); this.redraw(); }
    e.flow.style.transform = `translateX(${-col * (this.L.cw + GAP)}px)`; e.col = col; const c = this.chap(p), start = c?.page === p || (col === 0 && this.counts[sec] > 1); e.pg.children[0].textContent = start || (col === 0 && !c) ? '' : e.right && c ? c.title : this.doc.info.title; e.pg.children[2].textContent = p + 1;
    if (!e.pics) { const fb = e.flow.getBoundingClientRect(), zs = fb.width / e.flow.offsetWidth || 1; e.pics = $$('img[data-src]', e.flow).map(im => [im, Math.floor(((im.getBoundingClientRect().left - fb.left) / zs + 2) / (this.L.cw + GAP))]); } for (const [im, c2] of e.pics) if (!im.src && Math.abs(c2 - col) < 2) this.pic(im.dataset.src).then(u => { if (u) im.src = u; });
  }
  pic(p) { if (!this.urls.has(p)) this.urls.set(p, /^data:/.test(p) ? Promise.resolve(p) : this.doc.pic(p).then(b => b && URL.createObjectURL(b)).catch(() => null)); return this.urls.get(p); }
  async paint(e, p) {
    e.job?.cancel?.(); e.job = null; e.num = p; e.flow = null; e.zq = 0; e.pg.replaceChildren(); const sz = this.doc.size ? await this.doc.size(p).catch(() => null) : this.doc.pages[p]; if (e.num !== p) return; if (!sz) { e.pg.innerHTML = '<p class="lost">This page could not be shown.</p>'; return; }
    const k = Math.min(this.L.W / sz.w, this.L.H / sz.h), w = sz.w * k, h = sz.h * k, sh = el('div', 'sheet'); sh.style.cssText = `width:${w}px;height:${h}px;left:${(this.L.W - w) / 2}px;top:${(this.L.H - h) / 2}px`; e.sheet = { sh, w, h, k }; e.pg.replaceChildren(sh);
    const s = this.doc.pages[p]; if (s?.pic) { const i = el('img', 'comic'); i.alt = `Page ${p + 1}`; i.draggable = false; sh.append(i); const u = await this.pic(s.pic); if (u && e.num === p) i.src = u; return; }
    if (s?.sec) { const d = el('div', `bk ${s.sec.cls}`); d.style.cssText = `width:${sz.w}px;height:${sz.h}px;transform:scale(${k});transform-origin:0 0;--fs:16px`; d.append(s.sec.el.cloneNode(true)); d.sec = p; sh.append(d); e.flow = d; for (const im of $$('img[data-src]', d)) this.pic(im.dataset.src).then(u => { if (u) im.src = u; }); this.redraw(); return; }
    await this.sharp(e); if (e.num !== p) return;
    try {
      const t = await this.doc.text(p); if (e.num !== p) return; const d = el('div', 'words'), g = Pages.ctx ||= document.createElement('canvas').getContext('2d'); d.sec = p; d.lang = this.doc.info.lang;
      for (const x of t.items) { if (x.str) { const s2 = el('span'), [vx, vy] = t.view.convertToViewportPoint(x.transform[4], x.transform[5]), fh = Math.hypot(x.transform[2], x.transform[3]) || x.height || 10, fam = t.styles[x.fontName]?.fontFamily || 'sans-serif', rot = Math.atan2(x.transform[1], x.transform[0]); g.font = `${fh}px ${fam}`; const mw = g.measureText(x.str).width; s2.textContent = x.str; s2.style.cssText = `left:${vx * k}px;top:${(vy - fh * (t.styles[x.fontName]?.ascent || .85)) * k}px;font:${fh * k}px ${fam};transform:${rot ? `rotate(${-rot}rad) ` : ''}scaleX(${mw && x.width ? (x.width / mw).toFixed(4) : 1})`; d.append(s2); } if (x.hasEOL) d.append('\n'); }
      sh.append(d); e.flow = d; const links = await this.doc.links(p); if (e.num !== p) return; for (const l of links) { const a = el('a', 'plink'); a.style.cssText = `left:${l.x * k}px;top:${l.y * k}px;width:${l.w * k}px;height:${l.h * k}px`; if (l.url) a.dataset.x = l.url; else a.dest = l.dest; d.after(a); } this.redraw();
    } catch { /* a page without readable text */ }
  }
  async sharp(e) { // draw the PDF page as sharp as the screen and the zoom need
    const { sh, w, h } = e.sheet, p = e.num, q = Math.min((devicePixelRatio || 1) * this.z, Math.sqrt(15e6 / (w * h))); if (e.zq >= q * .98) return; e.zq = q; const c = el('canvas'); let job;
    try { job = await this.doc.draw(p, c, w * q); if (e.num !== p) return job.cancel(); e.job = job; await job.promise; if (e.num === p) { $('canvas', sh)?.remove(); sh.prepend(c); } } catch (x) { if (x?.name !== 'RenderingCancelledException' && e.num === p && !$('canvas', sh)) sh.innerHTML = '<p class="lost">This page could not be shown.</p>'; } finally { if (e.job === job) e.job = null; }
  }
  show() { // put the current pages on the desk and get the neighbours ready
    const now = this.at(this.v), keep = new Set(now); for (const e of this.pool) { e.style.clipPath = e.style.transform = e.style.zIndex = e.style.transformOrigin = ''; e.sh.style.background = ''; e.classList.add('off'); } this.hush();
    for (const f of now) this.face(f, keep)?.classList.remove('off'); this.dress(this.v, this.v, 0); clearTimeout(this.pre); const near = [this.v + 1, this.v - 1].filter(v => v >= 0 && v < this.V).flatMap(v => this.at(v)).filter(f => this.F[f]); near.forEach(f => keep.add(f));
    const next = () => { const f = near.find(x => !this.live.has(x)); if (f === undefined || this.t) return; this.face(f, keep); this.pre = setTimeout(next, 30); }; this.pre = setTimeout(next, 120);
  }
  dress(a, b, k) { // the parts around the pages follow the reading progress
    const { W, sp } = this.L, sh = v => sp && v === 0 ? -W / 2 : 0, x = sh(a) + (sh(b) - sh(a)) * k, g = v => this.V > 1 ? v / (this.V - 1) : 0, q = g(a) + (g(b) - g(a)) * k, thick = this.L.full ? 0 : clamp(3 + this.N / 40, 4, 13); this.shift = x;
    this.book.style.transform = `translate(${this.zx + x * this.z}px,${this.zy}px) scale(${this.z})`; const st = this.book.style, shut = sp && (a === 0 || b === 0); st.setProperty('--el', (sp && !(shut && k < 1 && a === 0) && !(b === 0) ? 1 + thick * q : 0) + 'px'); st.setProperty('--er', 1 + thick * (1 - q) + 'px'); this.book.classList.toggle('shut', sp && (this.t ? shut : a === 0)); this.book.classList.toggle('bare', !this.flow);
  }

  /* ---------- Turning ---------- */
  begin(to, top, peek) {
    if (to < 0 || to >= this.V || to === this.v) return null; this.finish(); clearTimeout(this.pre); const { sp } = this.L, dir = to > this.v ? 1 : -1, cur = this.at(this.v), nxt = this.at(to), keep = new Set([...cur, ...nxt]), G = f => this.face(f, keep); let front, back, under, still = null;
    if (sp) { front = G(cur[dir > 0 ? 1 : 0]); back = G(nxt[dir > 0 ? 0 : 1]); under = G(nxt[dir > 0 ? 1 : 0]); still = G(cur[dir > 0 ? 0 : 1]); } else if (dir > 0) { front = G(cur[0]); under = G(nxt[0]); back = this.blank; } else { front = G(nxt[0]); under = G(cur[0]); back = this.blank; }
    const mir = sp && dir < 0, rev = !sp && dir < 0, hard = this.flow && (this.v === 0 || to === 0); this.t = { to, dir, top, front, back, under, still, mir, rev, hard, peek }; for (const [e, z] of [[under, 1], [still, 1], [front, 3], [back, 5]]) if (e) { e.classList.remove('off'); e.style.display = ''; e.style.zIndex = z; }
    if (back === this.blank) { back.className = 'face blank flapback' + (hard ? ' end' : ''); back.style.left = '0px'; } this.t.P = rev ? [-this.L.W, top ? 0 : this.L.H] : [this.L.W, top ? 0 : this.L.H]; this.host.classList.add('turning'); this.fold(this.t.P); return this.t;
  }
  fold([px, py]) { // corner of the turning sheet at (px, py), measured from the spine
    const T = this.t; if (!T) return; const { W, H, sp } = this.L, { front, back, mir } = T, x0 = sp ? W : 0, k = clamp((W - px) / (2 * W), 0, 1); T.P = [px, py]; this.dress(this.v, T.to, T.rev ? 1 - k : k);
    if (T.hard) {
      const a = -180 * k, s = mir ? -1 : 1, pe = `perspective(${Math.round(W * 8)}px)`; front.style.transformOrigin = mir ? '100% 50%' : '0 50%'; front.style.transform = `${pe} rotateY(${a * s}deg)`; front.style.visibility = k < .5 ? '' : 'hidden'; front.sh.style.background = `rgba(0,0,0,${(Math.sin(Math.PI * k) * .35).toFixed(3)})`;
      if (back) { back.style.transformOrigin = sp ? (mir ? '0 50%' : '100% 50%') : '100% 50%'; back.style.left = (sp ? (mir ? W : 0) : -W) + 'px'; back.style.transform = `${pe} rotateY(${(a + 180) * s}deg)`; back.style.visibility = k < .5 ? 'hidden' : ''; back.lastChild.style.background = `rgba(0,0,0,${(Math.sin(Math.PI * k) * .3).toFixed(3)})`; } return;
    }
    const c = curl(W, H, T.top, px, py); if (!c) { front.style.clipPath = ''; back.style.visibility = 'hidden'; this.under.style.display = this.cast.style.display = 'none'; return; } back.style.visibility = '';
    const { A, b, n, m, len } = c, fx = p => mir ? [W - p[0], p[1]] : p, bx = p => mir ? p : [W - p[0], p[1]]; front.style.clipPath = c.front.length > 2 ? poly(c.front.map(fx)) : 'polygon(0 0,0 0,0 0)';
    const M = mir ? [-A[0], A[2], -A[1], A[3], -b[0], b[1]] : [-A[0], -A[2], A[1], A[3], A[0] * W + b[0], A[2] * W + b[1]], tr = `matrix(${M.map(x => +x.toFixed(5)).join(',')})`, bp = poly(c.under.map(bx)); back.style.transformOrigin = '0 0'; back.style.left = x0 + 'px'; back.style.transform = tr; back.style.clipPath = bp;
    // Light and shadow run across the fold
    const band = (el2, nx, mx, stops) => { const dx = nx, dy = n[1], L = Math.abs(W * dx) + Math.abs(H * dy), s0 = (mx - W / 2) * dx + (m[1] - H / 2) * dy + L / 2; el2.style.background = `linear-gradient(${Math.atan2(dx, -dy)}rad,${stops.map(([d, col]) => `${col} ${(s0 + d).toFixed(1)}px`).join(',')})`; };
    const r = clamp(len * .42, 8, W * .34), up = Math.sin(Math.PI * k), dk = v => `rgba(var(--shade),${v.toFixed(3)})`, lt = v => `rgba(255,255,255,${(v * +this.glow()).toFixed(3)})`;
    band(back.lastChild, mir ? n[0] : -n[0], mir ? m[0] : W - m[0], [[0, dk(.34)], [r * .1, dk(.16)], [r * .3, lt(.42)], [r * .62, dk(.07)], [r * 1.25, dk(.015)], [r * 2.4, dk(.05 * up)]]);
    band(front.lastChild, mir ? -n[0] : n[0], mir ? W - m[0] : m[0], [[-r * .8, dk(0)], [-r * .28, lt(.2)], [0, dk(.12)]]);
    const u = this.under.style; u.display = ''; u.left = (mir ? 0 : x0) + 'px'; u.clipPath = poly(c.under.map(fx)); u.zIndex = 2; band(this.under, mir ? -n[0] : n[0], mir ? W - m[0] : m[0], [[0, dk(.42)], [r * .35, dk(.2)], [r * 1.1, dk(.05)], [r * 1.9, dk(0)]]);
    const cs = this.cast.style; cs.display = this.L.lean ? 'none' : ''; cs.zIndex = 4; cs.opacity = clamp(len / 160, 0, 1) * .5; const i = this.cast.firstChild.style; i.left = x0 + 'px'; i.transform = tr; i.clipPath = bp; if (!sp) front.style.zIndex = 3;
  }
  glow() { return /night|black/.test(this.host.dataset.paper) ? .12 : 1; }
  run(from, to, ms, ease, path) { return new Promise(ok => { cancelAnimationFrame(this.raf); const T = this.t, t0 = performance.now(); T.stop = ok; const go = now => { if (this.t !== T) return ok(false); const k = clamp((now - t0) / ms, 0, 1); this.fold(path(ease(k))); if (k < 1) this.raf = requestAnimationFrame(go); else ok(true); }; this.raf = requestAnimationFrame(go); }); }
  async auto(to, top = false) { // a full turn by itself
    if (to < 0 || to >= this.V) return this.on.edge?.(to < 0 ? -1 : 1); if (this.z > 1 || set.turn === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return this.jump(to);
    const T = this.begin(to, top); if (!T) return; const { W, H, sp } = this.L, cy = top ? 0 : H, lift = H * (sp ? .13 : .1) * (top ? 1 : -1), io = t => t * t * (3 - 2 * t); this.on.sound?.();
    if (await this.run(0, 1, T.hard ? 900 : sp ? 720 : 520, io, t => { const q = T.rev ? 1 - t : t; return [W * Math.cos(Math.PI * q), cy + lift * Math.sin(Math.PI * q)]; })) this.commit();
  }
  async settle(ok) { const T = this.t; if (!T) return; const { W, H } = this.L, end = [(ok !== T.rev ? -1 : 1) * W, T.top ? 0 : H], s = T.P, far = Math.abs(end[0] - s[0]) / (2 * W); if (ok) this.on.sound?.(); if (await this.run(0, 1, 160 + 380 * far, t => 1 - (1 - t) ** 2.4, t => [s[0] + (end[0] - s[0]) * t, s[1] + (end[1] - s[1]) * t + (ok ? Math.sin(Math.PI * t) * H * .04 * (T.top ? 1 : -1) * far : 0)])) ok ? this.commit() : this.cancel(); }
  commit() { const T = this.t; if (!T) return; cancelAnimationFrame(this.raf); const was = this.v; this.clean(T); this.t = null; this.v = T.to; this.show(); this.on.turn?.(was); }
  cancel() { const T = this.t; if (!T) return; cancelAnimationFrame(this.raf); this.clean(T); this.t = null; this.show(); }
  clean(T) { this.host.classList.remove('turning'); for (const e of [T.front, T.back]) if (e) { e.style.visibility = ''; e.lastChild.style.background = ''; } if (T.back && T.back !== this.blank) T.back.style.left = (this.L.sp && T.back.right ? this.L.W : 0) + 'px'; }
  finish() { const T = this.t; if (!T) return; if (T.drag || T.peek) this.cancel(); else this.commit(); }
  jump(v) { this.finish(); const was = this.v; this.v = clamp(v, 0, this.V - 1); this.show(); if (this.z > 1) { this.zy = 1e6; if (this.L.sp) this.zx = [1e6, 0, 20 - this.L.vw / 2][this.side + 1]; this.pan(0, 0); this.crisp(); } this.on.turn?.(was); } // a zoomed page starts at its top
  next(top) { this.finish(); return this.auto(this.v + 1, top); }
  prev(top) { this.finish(); return this.auto(this.v - 1, top); }
  go(pos) { this.finish(); const v = pos.cover ? 0 : this.viewOf(pos.page ?? this.pageOf(pos)); if (v !== this.v) this.auto(v); return v; }

  /* ---------- Zoom ---------- */
  zoomTo(z, cx, cy) { z = z < 1.02 ? 1 : Math.min(z, 5); if (this.t && z !== this.z) this.finish(); const r = this.host.getBoundingClientRect(), x = (cx ?? r.left + r.width / 2) - r.left - r.width / 2, y = (cy ?? r.top + r.height / 2) - r.top - r.height / 2, k = z / this.z; this.zx = x - (x - this.zx) * k; this.zy = y - (y - this.zy) * k; this.z = z; this.pan(0, 0); this.crisp(); this.host.classList.toggle('zoomed', z > 1); this.on.zoom?.(z); }
  crisp() { clearTimeout(this.zt); this.zt = setTimeout(() => { if (this.z > 1 && this.doc.draw) for (const f of this.at(this.v)) { const e = this.live.get(f); if (e?.sheet && e.num >= 0) this.sharp(e); } }, 250); }
  zoomBy(d) { // one step in or out, or straight to 1.5; the first step keeps the page to read first in place
    const S = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5], z = d > 1 ? d : d > 0 ? S.find(x => x > this.z + .02) || 5 : S.findLast(x => x < this.z - .02) || 1, r = this.host.getBoundingClientRect(), L = this.L, first = this.z === 1 ? this.side : 0; this.zoomTo(z, r.left + r.width / 2 + first * L.W / 2, r.top + r.height * (this.z === 1 ? .12 : .4));
    if (first) { const a = L.vw / 2 + this.zx - (first < 0 ? L.W * this.z : 0), b = a + L.W * this.z; if (a < 0) this.pan(-a, 0); else if (b > L.vw) this.pan(-Math.min(a, b - L.vw), 0); } // wide pages: bring all of that page into sight
  }
  reveal({ sec, a, b }) { // while zoomed, move to these words when they are out of sight
    if (this.z <= 1) return; const h = this.host.getBoundingClientRect(); for (const f of this.at(this.v)) { const e = this.live.get(f); if (e?.flow?.sec !== sec) continue; const w = e.getBoundingClientRect(), q = [...(rangeOf(e.flow, a, b)?.getClientRects() || [])].find(x => x.width && x.left >= w.left - 2 && x.left < w.right); if (!q) continue; const dx = q.left < h.left + 20 ? h.left + 40 - q.left : q.left > h.right - 80 ? h.left + h.width * .3 - q.left : 0, dy = q.top < h.top + 50 || q.bottom > h.bottom - 90 ? h.top + h.height * .35 - q.top : 0; return this.pan(dx, dy); }
  }
  pan(dx, dy) { const L = this.L, w = (L.sp ? 2 : 1) * L.W * this.z, h = L.H * this.z, mx = Math.max(0, (w - L.vw) / 2 + 20), my = Math.max(0, (h - L.vh) / 2 + 20); if (this.z <= 1.001) this.zx = this.zy = 0; else { this.zx = clamp(this.zx + dx, -mx, mx); this.zy = clamp(this.zy + dy, -my, my); } this.book.style.transform = `translate(${this.zx + (this.shift || 0) * this.z}px,${this.zy}px) scale(${this.z})`; }

  /* ---------- Colours on the text ---------- */
  redraw() { cancelAnimationFrame(this.rd); this.rd = requestAnimationFrame(() => this.colour()); }
  colour() {
    const H = globalThis.CSS?.highlights; if (!H || !globalThis.Highlight) return; const by = { y: [], g: [], b: [], r: [], note: [], hit: [], say: [] };
    for (const f of this.pool) { if (!f.flow || f.flow.sec === undefined) continue; const s = f.flow.sec; for (const m of this.marks) if (m.sec === s && m.type === 'hl') { const r = rangeOf(f.flow, m.a, m.b); if (r) { by[m.color]?.push(r); if (m.note) by.note.push(r); } } for (const k of ['hit', 'say']) { const t = this.tmp[k]; if (t?.sec === s) { const r = rangeOf(f.flow, t.a, t.b); if (r) by[k].push(r); } } }
    for (const k in by) { if (by[k].length) { const h = new Highlight(...by[k]); h.priority = k === 'say' ? 3 : k === 'hit' ? 2 : k === 'note' ? 1 : 0; H.set('mk-' + k, h); } else H.delete('mk-' + k); }
  }
  spotAt(x, y) { let n, o; const c = document.caretPositionFromPoint?.(x, y); if (c) { n = c.offsetNode; o = c.offset; } else { const r = document.caretRangeFromPoint?.(x, y); if (r) { n = r.startContainer; o = r.startOffset; } } const root = n && (n.nodeType === 3 ? n.parentElement : n)?.closest('.bk,.words'); if (!root || root.sec === undefined || !this.host.contains(root)) return null; const off = offOf(root, n, o), r = rangeOf(root, Math.max(0, off - 1), off + 1); if (!r || ![...r.getClientRects()].some(b => x > b.left - 6 && x < b.right + 6 && y > b.top - 4 && y < b.bottom + 4)) return null; return { sec: root.sec, off }; }
  selection() { const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return null; const r = s.getRangeAt(0), root = (r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentElement : r.commonAncestorContainer).closest?.('.bk,.words'), f = root?.closest('.face'); if (!f || root.sec === undefined) return null; let a = offOf(root, r.startContainer, r.startOffset), b = offOf(root, r.endContainer, r.endOffset); const p = f.F.p, sp = this.span(p); a = Math.max(a, sp.a); b = Math.min(b, sp.b); const t = this.textOf(root.sec, root); while (a < b && /\s/.test(t[a])) a++; while (b > a && /\s/.test(t[b - 1])) b--; if (b <= a) return null; while (a > 0 && LETTER.test(t[a]) && LETTER.test(t[a - 1])) a--; while (b < t.length && LETTER.test(t[b]) && LETTER.test(t[b - 1])) b++; return { sec: root.sec, a, b, text: t.slice(a, b), page: p, edge: this.flow && b >= sp.b - 2, rects: [...rangeOf(root, a, b).getClientRects()], root }; }
  textOf(sec, root) { return root ? index(root).nodes.map(n => n.data).join('') : this.doc.secs[sec].el.textContent; }
  async textFor(sec) { return this.flow ? this.doc.secs[sec].text ||= this.doc.secs[sec].el.textContent : this.doc.plain ? this.doc.plain(sec) : this.doc.pages[sec].sec?.el.textContent || ''; }
  async *search(q, max = 300) { let n = 0; const N = this.flow ? this.doc.secs.length : this.N; for (let i = 0; i < N && n < max; i++) { const t = await this.textFor(i), l = findAll(t, q, max - n); n += l.length; yield { sec: i, hits: l, text: t, k: i / N }; } }

  /* ---------- Mouse, finger and trackpad ---------- */
  input() {
    const h = this.host, ac = this.off = new AbortController(), O = { signal: ac.signal }, pts = new Map(); let d = null, pin = null, lastW = 0, lastTap = 0;
    const local = e => { const r = this.book.getBoundingClientRect(), { W, sp } = this.L; return [(e.clientX - r.left) / this.z - (sp ? W : 0), (e.clientY - r.top) / this.z]; };
    const edge = e => { if (!this.L || this.z > 1) return 0; const [x, y] = local(e), { W, H, sp, px } = this.L; if (y < -10 || y > H + 10) return 0; const g = Math.max(26, this.flow ? px * .72 : 30); if (x > W - g && x < W + 24) return 1; if (sp && x < -W + g && x > -W - 24) return -1; return 0; };
    const drag = e => { const T = this.t; if (!T) return; const [x, y] = local(e), { H } = this.L; if (T.touch) { const dx = e.clientX - d.x; const w = (T.rev ? -this.L.W : this.L.W), s = T.mir ? -1 : 1; this.fold([w + dx * s * T.k, (T.top ? 0 : H) + (e.clientY - d.y) * .55 + (T.top ? 1 : -1) * Math.min(26, Math.abs(dx) * .22)]); } else this.fold([T.mir ? -x : x, y]); };
    const start = (dir, top, touch) => { const T = this.begin(this.v + dir, top); if (T) { T.drag = true; T.touch = touch; T.k = this.L.sp ? 1.15 : 1.75; } return T; };
    h.addEventListener('pointerdown', e => {
      if (e.button || !this.L || e.target.closest('button,input')) return; pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()]; if (this.t?.drag) this.cancel(); pin = { r: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: this.z }; d = null; return; }
      if (this.t && !this.t.peek) this.finish(); const mouse = e.pointerType === 'mouse', sel = getSelection(); d = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: performance.now(), mouse, edge: mouse ? edge(e) : 0, had: !sel.isCollapsed, id: e.pointerId, vx: 0 };
      if (d.edge && mouse && !e.target.closest('a')) { e.preventDefault(); sel.removeAllRanges(); }
      if (mouse && this.z > 1 && !e.target.closest('a')) { if (this.spotAt(e.clientX, e.clientY)) d.words = true; else { e.preventDefault(); sel.removeAllRanges(); } } // on words the mouse selects, on empty paper it moves the page
    }, O);
    addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e); if (pin && pts.size >= 2) { const [a, b] = [...pts.values()], r = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); this.zoomTo(pin.z * r / pin.r, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); return; }
      if (!d) { if (e.pointerType === 'mouse' && this.L && this.host.isConnected && !e.buttons) this.peek(e, local, h); return; } if (d.id !== e.pointerId) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.vx = d.vx * .6 + (e.clientX - d.lx) * .4; const mx = e.clientX - d.lx, my = e.clientY - d.ly; d.lx = e.clientX; d.ly = e.clientY; if (Math.hypot(dx, dy) > 6) d.moved = true; if (d.dead) return;
      if (this.z > 1) { if (d.words || !d.moved) return; if (!d.mouse && !d.pan && !getSelection().isCollapsed) { d.dead = true; return; } this.pan(d.pan ? mx : dx, d.pan ? my : dy); d.pan = true; return; } if (this.t?.drag) return drag(e); if (!d.moved) return;
      if (d.mouse) { if (d.edge) { if (this.t?.peek) { const top = this.t.top; this.cancel(); d.top = top; } const top = d.top ?? local({ clientX: d.x, clientY: d.y })[1] < this.L.H * .4; if (start(d.edge, top, false)) drag(e); else d.dead = true; } return; }
      if (!getSelection().isCollapsed || performance.now() - d.t > 480) { d.dead = true; return; } if (Math.abs(dy) > Math.abs(dx) * 1.3) { d.dead = true; if (dy > 60 || dy < -60) this.on.swipe?.(dy); return; }
      const dir = dx < 0 ? 1 : -1; if (this.v + dir < 0 || this.v + dir >= this.V) { d.dead = true; this.on.edge?.(dir); return; } if (set.turn === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches) { d.dead = true; this.jump(this.v + dir); return; } if (start(dir, local({ clientX: d.x, clientY: d.y })[1] < this.L.H * .3, true)) drag(e);
    }, O);
    const up = e => {
      pts.delete(e.pointerId); if (pin) { if (pts.size < 2) { pin = null; if (this.z < 1.08) this.zoomTo(1); } return; } const s = d; if (!s || s.id !== e.pointerId) return; d = null;
      const T = this.t; if (T?.drag) { const { W } = this.L, sg = (T.mir || T.rev ? -1 : 1), vx = s.vx * sg, x = T.rev ? -T.P[0] : T.P[0]; T.drag = false; if (e.type === 'pointercancel') return this.settle(false); return this.settle(vx < -5 || (vx < 4 && x < W * (s.mouse ? .25 : .5))); }
      if (e.type === 'pointercancel' || s.pan || s.dead) return; if (s.moved && !s.edge) return; if (performance.now() - s.t > 600 && !s.mouse) return; if (this.t?.peek) this.cancel();
      const sel = getSelection(); if (!sel.isCollapsed) return; if (s.had) { return this.on.clear?.(); } const now = performance.now(), dbl = now - lastTap < 300; lastTap = now;
      if (this.on.hit?.(e)) return; const hr = h.getBoundingClientRect(), hk = (e.clientX - hr.left) / hr.width, twice = !s.mouse && (!this.flow || this.z > 1 || (hk > .3 && hk < .7)); if (twice && dbl) { clearTimeout(this.tapT); return this.zoomTo(this.z > 1 ? 1 : this.flow ? 1.8 : 2.4, e.clientX, e.clientY); } const act = () => this.tap(e, s.mouse); if (twice) { // in a book only the middle waits for a second tap, so quick page turns stay quick
        clearTimeout(this.tapT); this.tapT = setTimeout(act, 260); } else act();
    };
    addEventListener('pointerup', up, O); addEventListener('pointercancel', up, O);
    h.addEventListener('wheel', e => { if (!this.L) return; e.preventDefault(); if (e.ctrlKey || e.metaKey) return this.zoomTo(this.z * Math.exp(-clamp(e.deltaY, -25, 25) * .01), e.clientX, e.clientY); if (this.z > 1) return this.pan(-e.deltaX, -e.deltaY); const q = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, now = performance.now(), fresh = now - lastW > 160; lastW = now; if (fresh && Math.abs(q) > 2) { if (this.t && !this.t.peek) return; q > 0 ? this.next() : this.prev(); } }, { ...O, passive: false });
    let gz = 1; for (const k of ['gesturestart', 'gesturechange', 'gestureend']) h.addEventListener(k, e => { e.preventDefault(); if (!this.L || pts.size) return; if (k === 'gesturestart') gz = this.z; else this.zoomTo(gz * e.scale, e.clientX, e.clientY); }, { ...O, passive: false }); // the trackpad in Safari
    h.addEventListener('dragstart', e => e.preventDefault(), O);
  }
  tap(e, mouse) { // the left page goes back, the right page goes on; on a touch screen the middle shows the menu
    const r = this.host.getBoundingClientRect(), { W, H, sp } = this.L, b = this.book.getBoundingClientRect(), k = (e.clientX - r.left) / r.width, top = e.clientY - b.top < H * .35; if ((!mouse || this.lean) && k > .3 && k < .7) return this.on.menu?.(); this.on.quiet?.();
    if (sp && this.v === 0) return this.next(top); const mid = sp ? b.left + W * this.z : r.left + r.width / 2; return e.clientX < mid ? this.prev(top) : this.next(top);
  }
  peek(e, local, h) { // the corner lifts a little under the mouse
    if (this.t && !this.t.peek) return; if (!this.L || this.z > 1 || set.turn === 'none' || !h.contains(e.target) || matchMedia('(prefers-reduced-motion: reduce)').matches) { if (this.t?.peek && !this.t.away) { this.t.away = true; this.settle(false); } return; }
    const [x, y] = local(e), { W, H, sp } = this.L, R = 64, right = x > W - R && x < W + 8, left = sp && x < -W + R && x > -W - 8, top = y > -8 && y < R, bot = y > H - R && y < H + 8, dir = right ? 1 : left ? -1 : 0, on = dir && (top || bot) && !(this.flow && (this.v === 0 || this.v + dir === 0)) && this.v + dir >= 0 && this.v + dir < this.V;
    if (!on) { if (this.t?.peek && !this.t.away) { this.t.away = true; this.settle(false); } return; } if (this.t?.peek && (this.t.dir !== dir || this.t.top !== top || this.t.away)) this.cancel(); const near = this.at(this.v + dir); if (!near.every(f => !this.F[f] || this.live.has(f))) return;
    const T = this.t || this.begin(this.v + dir, top, true); if (!T) return; const ax = Math.abs(x), cy = top ? 0 : H; this.fold([W - (W - ax) * .95 - 14, cy + (y - cy) * .95 + (top ? 10 : -10)]);
  }
}
