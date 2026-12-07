// A page setup change goes to the cursor's section or to the whole document, and what
// one section got alone survives both file formats.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { EMPTY_HF_SET, type HfSet } from '../../src/lib/storage/headerFooter';
import { applySetup, setupOf, type DocSetup } from '../../src/lib/components/sectionSetup';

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

  it('changes every section, each keeping the edges the change does not name', () => {
    const one = applySetup([], base, 1, 2, 'section', { margins: { left: 4 } });
    const all = applySetup(one.sections, one.doc, 1, 2, 'document', { margins: { top: 3 }, differentOddEven: true });
    const s = shown(all.sections, all.doc, 2);
    expect(s.map((x) => x.margins.top)).toEqual([3, 3]);
    expect(s.map((x) => x.margins.left)).toEqual([2, 4]);
    expect(s.map((x) => x.differentOddEven)).toEqual([true, true]);
  });

  it('a section created by the change shows the first-page setting the document had', () => {
    const doc = { ...base, differentFirstPage: true };
    const out = applySetup([], doc, 1, 2, 'section', { margins: { left: 3 } });
    expect(setupOf(out.sections, 1, out.doc).differentFirstPage).toBe(true);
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
});
