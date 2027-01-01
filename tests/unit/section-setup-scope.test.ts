// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A page setup change goes to the cursor's section or to the whole document, and what
// one section got alone survives both file formats.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { EMPTY_HF_SET, type HfSet } from '../../src/lib/storage/headerFooter';
import { applySetup, applySetupSpan, pinForFirst, setupOf, shownSet, withSectionProps, type DocSetup } from '../../src/lib/components/sectionSetup';

type N = any;

const P = (text: string, attrs?: N): N =>
  ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const zone = (text: string): N => ({ type: 'doc', content: [P(text)] });

const base: DocSetup = {
  margins: { top: 2, bottom: 2, left: 2, right: 2 }, distances: { header: 1.25, footer: 1.25 },
  differentFirstPage: false, differentOddEven: false,
};
const shown = (sets: HfSet[], doc: DocSetup, count: number) =>
  Array.from({ length: count }, (_, i) => setupOf(sets, i, doc));

describe('page setup scope', () => {
  it('changes one section and leaves the others as their pages showed them', () => {
    // Three sections, none with a set yet: the middle one gets a wider left margin.
    const mid = applySetup([], base, 1, 3, 'section', { margins: { left: 4 } });
    expect(shown(mid.sections, mid.doc, 3).map((s) => s.margins.left)).toEqual([2, 4, 2]);

    // The first section alone: the later ones keep the old value as their own.
    const first = applySetup(mid.sections, mid.doc, 0, 3, 'section', { margins: { top: 5 }, differentFirstPage: true });
    expect(shown(first.sections, first.doc, 3).map((s) => s.margins.top)).toEqual([5, 2, 2]);
    expect(shown(first.sections, first.doc, 3).map((s) => s.differentFirstPage)).toEqual([true, false, false]);

    // The last one's zone distance and first page.
    const last = applySetup(first.sections, first.doc, 2, 3, 'section', { distances: { header: 0.5 }, differentFirstPage: true });
    expect(shown(last.sections, last.doc, 3).map((s) => s.distances.header)).toEqual([1.25, 1.25, 0.5]);
    expect(shown(last.sections, last.doc, 3).map((s) => s.differentFirstPage)).toEqual([true, false, true]);
  });

  it('gives one section paper, numbering or alignment of its own and no other', () => {
    // Fewer sets than sections: the later sections show the last set there is.
    for (const sets of [[], [{ ...EMPTY_HF_SET, vAlign: 'bottom' as const }]]) for (const section of [1, 2, 3]) {
      const props = { orientation: 'landscape' as const, pageNumberStart: 1, vAlign: 'center' as const, startsOn: 'odd' as const };
      const look = (all: HfSet[]) => [1, 2, 3].map((i) => { const s = shownSet(all, i); return [s?.orientation ?? null, s?.pageNumberStart ?? null, s?.vAlign ?? null, s?.startsOn ?? null]; });
      const want = look(sets);
      want[section - 1] = Object.values(props);
      expect(look(withSectionProps(sets, section, props, 4))).toEqual(want);
    }
  });

  it('changes every section, each keeping the edges the change does not name', () => {
    const one = applySetup([], base, 1, 2, 'section', { margins: { left: 4 } });
    const all = applySetup(one.sections, one.doc, 1, 2, 'document', { margins: { top: 3 }, differentOddEven: true });
    const s = shown(all.sections, all.doc, 2);
    expect(s.map((x) => x.margins.top)).toEqual([3, 3]);
    expect(s.map((x) => x.margins.left)).toEqual([2, 4]);
    expect(s.map((x) => x.differentOddEven)).toEqual([true, true]);
  });

  it('a ruler drag changes the sections it spans alone; one section stays the document', () => {
    const second = applySetupSpan([], base, 1, 1, 2, { margins: { left: 5 } });
    expect(shown(second.sections, second.doc, 2).map((s) => s.margins.left)).toEqual([2, 5]);
    const first = applySetupSpan(second.sections, second.doc, 0, 0, 2, { margins: { top: 3 } });
    expect(shown(first.sections, first.doc, 2).map((s) => s.margins.top)).toEqual([3, 2]);
    const both = applySetupSpan([], base, 0, 2, 3, { margins: { right: 1 } });
    expect(shown(both.sections, both.doc, 3).map((s) => s.margins.right)).toEqual([1, 1, 1]);
    const single = applySetupSpan([], base, 0, 0, 1, { margins: { left: 4 } });
    expect([single.sections, single.doc.margins.left]).toEqual([[], 4]);
  });

  it('a first page with its own margins: page setup changes it too, a ruler drag on the next page does not', () => {
    const rest = { top: 3, bottom: 3, left: 3, right: 3 }, marginsFirst = { top: 2, bottom: 2, left: 5, right: 1 };
    const doc = { ...base, margins: rest, marginsFirst }, sets = [{ ...EMPTY_HF_SET, margins: rest, marginsFirst }];
    const lefts = ({ sections: [s], doc: d }: ReturnType<typeof applySetup>) => [d.marginsFirst?.left, d.margins.left, s.marginsFirst?.left, s.margins?.left];
    expect(lefts(applySetupSpan(sets, doc, 0, 0, 2, { margins: { left: 4 } }))).toEqual([5, 4, 5, 3]);
    expect(lefts(applySetupSpan(sets, doc, 1, 1, 2, { margins: { left: 4 } }))).toEqual([5, 3, 5, 4]);
    expect(lefts(applySetup(sets, doc, 0, 2, 'document', { margins: { left: 4 } }))).toEqual([4, 4, 4, 4]);
    // The gutter adds to each page's own margin, and goes again from it.
    const bound = applySetup(sets, doc, 0, 2, 'document', { gutter: 1 });
    expect(lefts(bound)).toEqual([6, 4, 6, 4]);
    expect(lefts(applySetup(bound.sections, bound.doc, 0, 2, 'document', { gutter: 0 }))).toEqual([5, 3, 5, 3]);
  });

  it('a section without a set shows no first page of its own, and a change to something else adds none', () => {
    const doc = { ...base, differentFirstPage: true, differentOddEven: true };
    const titled = { ...EMPTY_HF_SET, differentFirstPage: true, differentOddEven: true, marginsFirst: { ...base.margins, top: 5 }, distancesFirst: { header: 3, footer: 3 } };
    for (const sets of [[], [titled]]) {
      const section = sets.length + 1, count = section + 1;
      expect(setupOf(sets, section, doc).differentFirstPage).toBe(false);
      const made = [applySetup(sets, doc, section, count, 'section', { margins: { left: 3 } }).sections,
        applySetup(sets, doc, 0, count, 'section', { distances: { header: 2 } }).sections, ...(sets.length ? [withSectionProps(sets, section, { orientation: 'landscape' }, count)] : [])];
      for (const all of made) {
        expect([all[section - 1].differentFirstPage, all[section - 1].differentOddEven]).toEqual([false, true]);
        expect([all[section - 1].marginsFirst, all[section - 1].distancesFirst]).toEqual([null, null]);
        expect(all.slice(0, sets.length).every((s) => s.differentFirstPage)).toBe(true);
      }
    }
  });

  it('round-trips a section with its own margins, distances and first page', async () => {
    const doc: N = { type: 'doc', content: [P('one'), P('two', { sectionBreak: true, breakBefore: 'page' })] };
    const second: HfSet = {
      ...EMPTY_HF_SET, header: zone('h2'), headerFirst: zone('first'), differentFirstPage: true,
      margins: { top: 3, bottom: 2.5, left: 4, right: 1.5 }, distances: { header: 0.8, footer: 1.25 },
    };
    const hf = { header: zone('h1'), footer: null, pageCount: 2, sections: [{ ...EMPTY_HF_SET, header: zone('h1') }, second] };
    for (const read of [importOdt(await buildOdt(doc, base.margins, 'portrait', hf as never)), await importDocx(await buildDocx(doc, base.margins, 'portrait', hf as never))]) {
      const s = read.hfSections?.[1] as HfSet;
      expect(read.margins).toMatchObject(base.margins);
      expect(s.margins).toMatchObject({ top: 3, bottom: 2.5, left: 4, right: 1.5 });
      expect(s.differentFirstPage).toBe(true);
      expect(read.hfSections?.[0].differentFirstPage).toBe(false);
      expect(s.distances?.header ?? read.headerDistanceCm).toBeCloseTo(0.8, 1);
    }
  });

  it('gives the first section its own paper and page-number format, the later ones keeping theirs', async () => {
    const was = { format: 'A4', orientation: 'portrait', pageNumberFormat: '1' } as const;
    const sets = pinForFirst([], 3, base, was, { orientation: 'landscape', pageNumberFormat: 'i' });
    expect(sets.map((s) => [s.orientation, s.pageNumberFormat])).toEqual([['portrait', '1'], ['portrait', '1']]);
    // A section with its own value keeps it.
    const own = pinForFirst([{ ...EMPTY_HF_SET, pageNumberFormat: 'A' }], 2, base, was, { pageNumberFormat: 'i' });
    expect(own[0].pageNumberFormat).toBe('A');

    const doc: N = { type: 'doc', content: [P('front'), P('body', { sectionBreak: true, breakBefore: 'page' })] };
    const hf = { header: null, footer: null, pageCount: 2, sections: [EMPTY_HF_SET, ...sets.slice(0, 1)] };
    const numbering = { format: 'i', start: 1 } as const;
    const odt = await buildOdt(doc, base.margins, 'landscape', hf as never, null, 'A4', undefined, undefined, undefined, undefined, undefined, undefined, undefined, numbering as never);
    const docx = await buildDocx(doc, base.margins, 'landscape', hf as never, null, 'A4', undefined, undefined, undefined, undefined, undefined, undefined, undefined, numbering as never);
    for (const read of [importOdt(odt), await importDocx(docx)]) {
      expect([read.orientation, read.pageNumbering?.format]).toEqual(['landscape', 'i']);
      const s = read.hfSections?.[1] as HfSet;
      expect([s.orientation ?? read.orientation, s.pageNumberFormat ?? read.pageNumbering?.format]).toEqual(['portrait', '1']);
    }
  });
});
