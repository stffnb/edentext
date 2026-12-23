// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A document whose first master page carries no header at all: the watermark and the fold
// marks mint one, and a section break puts a second master page after it.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { EMPTY_PAGE_DECOR, DEFAULT_WATERMARK, type BorderPaddings, type BorderSides } from '../../src/lib/storage/pageDecor';
import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../../src/lib/storage/lineNumbering';
import { lookOf, type Look, type OwnLook } from '../../src/lib/storage/sectionLook';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { hasXmllint, validateOdt } from '../schemaValidate';
import { openAndSave } from '../docxAudit';

const doc = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
    { type: 'paragraph', attrs: { sectionBreak: true, breakBefore: 'page' }, content: [{ type: 'text', text: 'two' }] },
  ],
} as any;

// The first section has no zone of its own and the second does, so the first master page
// is written self-closing while the second carries a header.
const hf = {
  header: null, footer: null, pageCount: 2,
  sections: [{ header: null, footer: null },
    { header: { type: 'paragraph', content: [{ type: 'text', text: 'zwei' }] }, footer: null }],
} as never;

const build = (decor: unknown, foldMarks = false) => buildOdt(doc, undefined, undefined, hf, undefined,
  undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
  decor as never, undefined, undefined, foldMarks);

describe('page decor across a section break', () => {
  const watermark = { ...DEFAULT_WATERMARK, text: 'DRAFT', angle: 135 };

  it('reads the watermark back off the first page', async () => {
    const res = importOdt(await build({ ...EMPTY_PAGE_DECOR, watermark }));
    expect(res.decor.watermark).toEqual(watermark);
  });

  it('gives every master page the shape', async () => {
    const res = importOdt(await build({ ...EMPTY_PAGE_DECOR, watermark }, true));
    expect(res.decor.watermark?.text).toBe('DRAFT');
    expect(res.foldMarks).toBe(true);
  });
});

// Border and line numbers per section (storage/sectionLook.ts). ODF numbers a document's
// lines: a section without them says so on its paragraphs, a restart on its first one.
describe('the look of each section', () => {
  const NONE = DEFAULT_LINE_NUMBERING;
  const lines = (restart: LineNumbering['restart'], start?: number, interval = 1): LineNumbering => ({ ...NONE, on: true, interval, restart, ...(start ? { start } : {}) });
  const border = (color: string, paddingCm = 0.2) => ({ widthPt: 1, color, paddingCm });
  const RED = border('#c00000'), BLUE = border('#0000c0', 0.5);
  const P = (text: string, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
  const TABLE = (attrs = {}) => ({ type: 'table', attrs, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [P('cell')] }] }] });
  const OPEN = { sectionBreak: true, breakBefore: 'page' };
  const save = (looks: OwnLook[], content = looks.flatMap((_, i) => [P(`a${i}`, i ? OPEN : {}), P(`b${i}`)]) as unknown[], margins?: unknown) => {
    const [first, ...rest] = looks;
    const header = (first as { header?: unknown }).header ?? null;
    return buildOdt({ type: 'doc', content } as never, margins as never, undefined, { header, footer: null, pageCount: 1, sections: [{ ...EMPTY_HF_SET, header }, ...rest.map((l) => ({ ...EMPTY_HF_SET, ...l }))] } as never,
      undefined, undefined, undefined, undefined, undefined, first.rtl ?? undefined, undefined, undefined, undefined, undefined,
      { ...EMPTY_PAGE_DECOR, border: first.border || null }, first.lineNumbering ?? undefined);
  };
  const read = (bytes: Uint8Array): Look[] => {
    const r = importOdt(bytes);
    const doc: Look = { border: r.decor.border, lineNumbering: r.lineNumbering, rtl: r.rtl };
    return r.hfSections.map((s, i) => lookOf(i ? s : null, doc));
  };
  const xml = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);

  // The line numbers saved, and what they read as where ODF cannot hold them.
  const CASES: [string, LineNumbering[], LineNumbering[]?][] = [
    ['none in the second', [lines('continuous'), NONE, lines('continuous')]],
    ['only in the second', [NONE, lines('continuous', undefined, 5)]],
    ['a restart in each', [lines('section'), lines('section'), lines('section', 7)]],
    ['a count that begins later and goes on', [lines('continuous', 4), lines('continuous', 4)]],
    ['by page, and by section', [lines('page'), lines('section'), lines('page', 3)]],
    ['by page after a count that goes on', [lines('continuous'), lines('page')], [lines('continuous'), lines('section')]],
    ['one interval a document', [NONE, lines('section', 3, 2), lines('continuous', undefined, 5)], [NONE, lines('section', 3, 2), lines('continuous', undefined, 2)]],
  ];
  it.each(CASES)('line numbers: %s', async (_name, saved, want = saved) => {
    const bytes = await save(saved.map((lineNumbering) => ({ lineNumbering })));
    if (hasXmllint) expect(validateOdt(unzipSync(bytes)).join('\n')).toBe('');
    expect(read(bytes).map((l) => l.lineNumbering)).toEqual(want);
  });

  it('borders keep the text where it is, whichever section has one', async () => {
    const margins = { top: 2, bottom: 2.5, left: 3, right: 2 };
    for (const borders of [[null, RED], [RED, false, BLUE], [RED, null, BLUE]] as OwnLook['border'][][]) {
      const bytes = await save(borders.map((b) => ({ border: b })), undefined, margins);
      if (hasXmllint) expect(validateOdt(unzipSync(bytes)).join('\n')).toBe('');
      expect(read(bytes).map((l) => l.border)).toEqual(borders.map((b, i) => (b === false ? null : b ?? (i ? borders[0] : null))));
      const r = importOdt(bytes);
      expect([r.margins, ...r.hfSections.slice(1).map((s) => s.margins)]).toEqual(borders.map(() => expect.objectContaining(margins)));
    }
  });

  // ODF measures a border from the text only: the distance from the page's edge is the margin
  // there, the rest is padding, and a first page alone is a master page of its own.
  const EDGE = { ...RED, paddingCm: 0.85, from: 'page' as const }, FIRST = { pages: 'first' as const }, REST = { pages: 'rest' as const };
  const ZONE = { type: 'doc', content: [P('zone')] };
  // Four distances, and margins under which the line is as far from every edge.
  const UNEVEN = { ...RED, paddingCm: 0.2, paddings: [0.2, 0.4, 0.7, 1.2] as BorderPaddings }, EDGES = { ...EDGE, paddings: [0.85, 0.5, 0.3, 1] as BorderPaddings };
  const THIN = { widthPt: 0.5, color: '#0000c0' }, THICK = { widthPt: 3, color: '#c00000', line: 'double' as const };
  const BOTTOM = { ...THIN, paddingCm: 0.3, sides: [null, null, THIN, null] as BorderSides };
  const MIXED = { ...THIN, paddingCm: 0.3, sides: [THIN, THICK, null, THIN] as BorderSides }, LEFT = { ...THICK, paddingCm: 0.3, sides: [null, null, null, THICK] as BorderSides };
  const PLACED: [string, OwnLook['border'][], { mirrored?: true; left?: number }?][] = [
    ['four distances from the text', [UNEVEN, { ...UNEVEN, ...FIRST }]],
    ['four distances from the text, mirrored', [UNEVEN], { mirrored: true }],
    ['four distances from the page edge', [EDGES, { ...EDGES, ...REST }]],
    ['four distances from the page edge, mirrored', [EDGES], { mirrored: true }],
    ['on some sides', [BOTTOM, MIXED, RED, { ...LEFT, ...FIRST }]],
    ['on some sides, mirrored', [LEFT, MIXED, BOTTOM], { mirrored: true }],
    ['on some sides from the page edge', [{ ...LEFT, from: 'page' }, { ...MIXED, from: 'page', ...REST }]],
    ['on some sides from the page edge, mirrored', [{ ...MIXED, from: 'page' }, { ...LEFT, from: 'page' }], { mirrored: true }],
    ['from the page edge', [EDGE]],
    ['from the page edge, mirrored', [EDGE], { mirrored: true }],
    ['on the first page', [{ ...RED, ...FIRST }]],
    ['on the rest, from the page edge', [{ ...EDGE, ...REST }]],
    ['another in each section', [{ ...EDGE, ...FIRST }, { ...BLUE, ...REST }, { ...EDGE, ...REST }, false, { ...BLUE, ...FIRST }]],
    ['the same in each section', [{ ...EDGE, ...FIRST }, null]],
    ['further in than a margin', [EDGE, { ...EDGE, ...FIRST }], { left: 0.5 }],
  ];
  it.each(PLACED)('border %s: kept over two saves, the text where it was', async (_name, borders, page) => {
    const margins = { top: 2, bottom: 2.5, left: 3, right: 2, ...page };
    for (const header of [null, ZONE]) {
      let bytes = await save(borders.map((border) => ({ border, header }) as OwnLook), undefined, margins);
      const want = borders.map((b, i) => (b === false ? null : b ?? (i ? borders[0] : null)));
      for (let pass = 0; pass < 2; pass++) {
        if (hasXmllint) expect(validateOdt(unzipSync(bytes)).join('\n')).toBe('');
        const r = importOdt(bytes);
        expect(read(bytes).map((l) => l.border)).toEqual(want);
        expect([r.margins, ...r.hfSections.slice(1).map((s) => s.margins ?? r.margins)]).toEqual(borders.map(() => expect.objectContaining(margins)));
        bytes = (await openAndSave(bytes, 'odt')).bytes;
      }
    }
  });

  it('puts the line at its distance from the edge, and reads that without the mark of its own', async () => {
    const bytes = await save([{ border: EDGE }], undefined, { top: 2, bottom: 2.5, left: 3, right: 2 });
    const sides = ['top', 'bottom', 'left', 'right'];
    const layout = /<style:page-layout-properties [^>]*fo:border="[^>]*>/.exec(xml(bytes, 'styles.xml'))![0];
    expect(sides.map((s) => new RegExp(`fo:margin-${s}="([^"]*)"`).exec(layout)?.[1])).toEqual(sides.map(() => '0.85cm'));
    // LibreOffice's own file says it by the paddings alone.
    const files = unzipSync(bytes);
    files['styles.xml'] = strToU8(strFromU8(files['styles.xml']).replace(/ edentext:border-distance="[^"]*"/, ''));
    expect(read(zipSync(files))[0].border).toEqual(EDGE);
  });

  it('a section opening with a table or a list counts from its first line of text', async () => {
    const list = { type: 'bulletList', attrs: {}, content: [{ type: 'listItem', content: [P('item', OPEN)] }] };
    for (const opener of [[TABLE(OPEN), P('after')], [list]]) {
      const bytes = await save([{ lineNumbering: lines('continuous') }, { lineNumbering: lines('section', 5) }, { lineNumbering: NONE }],
        [P('one'), ...opener, TABLE(OPEN), P('three')]);
      expect(read(bytes).map((l) => l.lineNumbering)).toEqual([lines('continuous'), lines('section', 5), NONE]);
    }
  });

  it('adds nothing where the sections agree', async () => {
    const agree = await save([{ border: RED, lineNumbering: lines('page') }, {}]);
    expect(xml(agree, 'content.xml')).not.toMatch(/number-lines|line-number/);
    expect(xml(agree, 'styles.xml').match(/<style:page-layout /g)).toHaveLength(1);
  });

  // Every block's direction is against the document's, in the body and in a zone, and the
  // file names the one LibreOffice would take from the section instead.
  it.each([[false, true], [true, false], [false, true, false], [true, true], [false, false]])('direction of the sections: %s, %s', async (...rtl) => {
    const texts = (i: number, open = {}) => [P(`p${i}`, open), P(`r${i}`, { dir: 'rtl' }), P(`l${i}`, { dir: 'ltr' }), P(`c${i}`, { textAlign: 'center' }), TABLE(), TABLE({ dir: rtl[0] ? 'ltr' : 'rtl' }),
      { type: 'bulletList', attrs: {}, content: [{ type: 'listItem', content: [P(`i${i}`)] }] }];
    const content = rtl.flatMap((_, i) => texts(i, i ? OPEN : {}));
    const zone = { type: 'doc', content: [P('head'), P('own', { dir: rtl[0] ? 'ltr' : 'rtl' }), TABLE()] };
    const looks = rtl.map((r) => ({ rtl: r === rtl[0] ? null : r, header: zone }) as OwnLook);
    looks[0] = { rtl: rtl[0] };
    const bytes = await save(looks, content);
    if (hasXmllint) expect(validateOdt(unzipSync(bytes)).join('\n')).toBe('');
    expect(read(bytes).map((l) => l.rtl)).toEqual(rtl);
    const runs = (n: any): string[] => [...(/^(paragraph|table)$/.test(n.type) ? [`${n.type}:${n.attrs?.dir ?? '-'}:${n.attrs?.textAlign ?? '-'}`] : []), ...(n.content ?? []).flatMap(runs)];
    // One naming the document's own direction reads as naming none.
    const same = (list: string[]) => list.map((x) => x.replace(rtl[0] ? ':rtl:' : ':ltr:', ':-:'));
    const r = importOdt(bytes);
    expect(runs(r.content)).toEqual(same(content.flatMap(runs)));
    for (const s of r.hfSections.slice(1)) expect(runs(s.header)).toEqual(same(runs(zone)));
  });
});
