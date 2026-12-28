// Run: node --test tests/core.test.js
import test from 'node:test'; import assert from 'node:assert/strict'; import { deflateRawSync } from 'node:zlib';
import * as C from '../app/core.js';
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m || ''} ${a} is not ${b}`);
const area = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
test('zip: what goes in comes out, also from packed files', async () => {
  const z = await C.readZip(await C.writeZip([['a/ñ.txt', new Blob(['Kumusta'])], ['empty', new Blob([])]]));
  assert.deepEqual(z.names, ['a/ñ.txt', 'empty']); assert.equal(await z.text('a/ñ.txt'), 'Kumusta'); assert.equal((await z.bytes('empty')).length, 0); assert.equal(await z.bytes('none'), null);
  const raw = Buffer.from('page '.repeat(500)), d = deflateRawSync(raw), n = Buffer.from('x.txt'), h = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(5, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(5, 28);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(51, 12); e.writeUInt32LE(35 + d.length, 16);
  assert.equal(await (await C.readZip(new Blob([h, n, d, c, n, e]))).text('x.txt'), raw.toString());
  await assert.rejects(C.readZip(new Blob(['this is not a zip file at all'])));
});
test('a turning page keeps its size and never tears off the spine', () => {
  const W = 400, H = 600; assert.equal(C.curl(W, H, false, W, H), null, 'a flat page has no fold');
  for (const top of [true, false]) for (let x = -W; x < W; x += 57) for (let y = -100; y < H + 100; y += 61) {
    const c = C.curl(W, H, top, x, y); if (!c) continue;
    near(area(c.under) + area(c.front), W * H, 'the two parts make the whole page'); near(c.A[0] * c.A[3] - c.A[1] * c.A[2], -1, 'the back is a mirror, not stretched');
    const cy = top ? 0 : H, q = [c.A[0] * W + c.A[2] * cy + c.b[0], c.A[1] * W + c.A[3] * cy + c.b[1]]; near(q[0], c.p[0]); near(q[1], c.p[1]);
    assert.ok(Math.hypot(c.p[0], c.p[1] - cy) <= W + 1e-6 && Math.hypot(c.p[0], c.p[1] - (H - cy)) <= Math.hypot(W, H) + 1e-6, 'paper does not stretch');
    for (const p of c.front.filter(p => p[0] < 1e-6)) assert.ok(p[0] > -1e-6);
  }
});
test('search ignores accents, capitals, curly quotes and line ends', () => {
  const t = 'Si José ay\nnag-aral.  “Don’t go,” he said.';
  for (const q of ['jose AY NAG', "don't", '"Don’t go']) { const [r] = C.findAll(t, q); assert.ok(r, q); }
  assert.equal(t.slice(...C.findAll(t, 'jose')[0]), 'José'); assert.equal(t.slice(...C.findAll('ﬁne ' + t, 'fine')[0]).length, 3); assert.deepEqual(C.findAll(t, '  '), []);
});
test('sentences for reading aloud', () => {
  const s = (t, c) => C.sentences(t, 'en', c).map(([a, b]) => t.slice(a, b));
  assert.deepEqual(s('Mr. Bingley came. He\nsmiled at J. Austen. Why?'), ['Mr. Bingley came.', 'He\nsmiled at J. Austen.', 'Why?']);
  assert.deepEqual(s('Chapter One It rained', [11]), ['Chapter One', 'It rained']); assert.ok(s('word, '.repeat(200)).every(x => x.length <= 262)); assert.deepEqual(s(' ... '), []);
});
test('plain text and Markdown become safe chapters', () => {
  const b = C.textBook('Chapter 1\n\nOne line\nof text.\n\nChapter 2\n\n<script>alert(1)</script>'); assert.equal(b.length, 2); assert.match(b[0].html, /One line of text/); assert.doesNotMatch(b[1].html, /<script/);
  const m = C.mdBook('# Plan\n\n- **buy**\n- sell\n\n[x](javascript:alert(1)) <img src=x onerror=1>\n\n## Next\n\n|a|b|\n|-|-|\n|1|2|'); assert.equal(m.length, 2); assert.match(m[0].html, /<li><strong>buy<\/strong><\/li>/); assert.doesNotMatch(m[0].html, /javascript:|<img/); assert.match(m[1].html, /<td>1<\/td>/);
  assert.equal(C.textBook('').length, 1);
});
test('a PDF as book text: joins lines, drops page numbers and headers', () => {
  const w = ['', 'mango', 'river', 'candle', 'window'], pg = n => [['My Header', 20], [`The ${w[n]} is a long line of body text that goes`, 60], [`on to the next ${w[n]} line and is hyphen-`, 74], [`ated here by ${w[n]}.`, 88], [String(n), 700]].map(([s, y]) => ({ s, x: 50, y, w: s.length * 5, h: 10 }));
  const t = C.flowText([1, 2, 3, 4].map(pg)).map(b => b.text).join('\n'); assert.match(t, /goes on to the next river line and is hyphenated here by river\./); assert.doesNotMatch(t, /My Header|^\d$/m);
});
test('days in a row', () => {
  const now = new Date(2026, 11, 28, 9), k = n => C.dayKey(new Date(2026, 11, 28 - n));
  assert.equal(C.streak({ [k(1)]: 1200, [k(2)]: 1300 }, 20, now), 2, 'today still open'); assert.equal(C.streak({ [k(0)]: 1200, [k(1)]: 1200, [k(3)]: 9999 }, 20, now), 2); assert.equal(C.streak({}, 20, now), 0);
});
test('paths inside a book stay inside it', () => { assert.equal(C.join('OEBPS/text/a.xhtml', '../img/b.png'), 'OEBPS/img/b.png'); assert.doesNotMatch(String(C.join('a.xhtml', '../../../etc/x')), /\.\./); });
