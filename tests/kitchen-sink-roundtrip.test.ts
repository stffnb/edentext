// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The one document carrying every feature at once (kitchenSink.ts) had only ever been
// written — schema-checked and rendered, never read back. Here it makes the trip.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../src/lib/export/odt';
import { importOdt } from '../src/lib/import/odt';
import { buildDocx } from '../src/lib/export/docx';
import { importDocx } from '../src/lib/import/docx';
import { normalize, leftoverSentinels, faultyParts, doubleDrawingIds, firstDiff, wordLetters, stripFontHoist, stripBoxGrowth, odtEffectFallback } from './normalize';
import { kitchenSinkDoc, kitchenSinkSheet, kitchenSinkOptions } from './kitchenSink';

type N = any;

// A floating frame is placed by its wrap, not by where its anchor sits among the runs,
// so either format may hand it back at the head of the paragraph.
const floats = (c: N) => (c.type === 'image' || c.type === 'textBox') && c.attrs?.wrap && c.attrs.wrap !== 'inline';
function hoistFloats(node: N): N {
  if (node.content?.some(floats)) node.content = [...node.content.filter(floats), ...node.content.filter((c: N) => !floats(c))];
  for (const c of node.content ?? []) hoistFloats(c);
  return node;
}

// ODF leaves a default column width implicit where DOCX always writes w:tcW.
function stripColwidth(node: N): N {
  if (node.attrs?.colwidth) {
    delete node.attrs.colwidth;
    if (!Object.keys(node.attrs).length) delete node.attrs;
  }
  for (const c of node.content ?? []) stripColwidth(c);
  return node;
}

// ODF has no section that leaves the page: naming a master page is a break (probed),
// so a section start always reads back as one.
function stripSectionBreak(node: N): N {
  if (node.attrs?.sectionBreak) delete node.attrs.breakBefore;
  for (const c of node.content ?? []) stripSectionBreak(c);
  return node;
}

const base = (n: N) => stripSectionBreak(hoistFloats(stripColwidth(stripFontHoist(normalize(structuredClone(n))))));
// DOCX has no paragraph a condition hides: the paragraph stays, shown.
function stripHiddenParagraph(node: N): N {
  if (node.content) node.content = node.content.filter((c: N) => c.type !== 'hiddenParagraph');
  for (const c of node.content ?? []) stripHiddenParagraph(c);
  return node;
}
const clean = (n: N, format = 'DOCX') => (format === 'DOCX' ? stripHiddenParagraph(stripBoxGrowth(base(n))) : base(n));

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const p = (text: string, more: N[] = []): N => ({ type: 'paragraph', content: [{ type: 'text', text }, ...more] });
const NEST: Record<string, (kids: N[]) => N> = {
  // Text beside a table: a box of one table alone is a floating table in OOXML.
  box: (kids) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 240, height: 96 },
    content: kids[0].type === 'table' ? [p('box'), ...kids] : kids }] }),
  cell: (kids) => ({ type: 'table', content: [{ type: 'tableRow', content: [
    { type: 'tableCell', content: kids }, { type: 'tableCell', content: [p('x')] }] }] }),
  // An item's further paragraph; the one after the list stands where its text would.
  list: (kids) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [...(kids[0].type === 'paragraph' ? [] : [p('item')]), ...kids, p('more')] },
    { type: 'listItem', content: [p('next')] }] }),
  cols: (kids) => ({ type: 'columns', attrs: { count: 2, gapCm: 1 }, content: kids }),
};
// Two or three levels deep. A list item holds no table, columns stand only in the body and
// no box stands right in another (the import opens one: unnestBoxes).
const NESTINGS = Object.keys(NEST).flatMap((a) => Object.keys(NEST).flatMap((b) => [[a, b], [a, b, 'box'], [a, b, 'cell']]))
  .filter((c) => !c.slice(1).includes('cols') && !c.some((k, i) => (k === 'list' || k === 'box') && c[i + 1] === (k === 'list' ? 'cell' : 'box')));
// A note anchor only where a note may stand: neither in a box nor in a header.
const nestLeaf = (note: boolean): N => p('A ', [{ type: 'text', text: 'mark', marks: [{ type: 'bookmark', attrs: { name: 'bm1' } }] },
  { type: 'image', attrs: { src: PNG, width: 48, height: 48 } },
  ...(note ? [{ type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }] : []), { type: 'text', text: ' Z' }]);
const nestNotes = { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [{ type: 'text', text: 'N' }] }] };

const o = kitchenSinkOptions();
const args = [{ top: 2, bottom: 2, left: 2, right: 2 }, 'portrait', o.hf, o.language, 'A4',
  kitchenSinkSheet(), 1.25, 'add', false, o.notesSettings, o.props, false, o.pageNumbering,
  o.decor, o.lineNumbering, false, false, true] as const;

describe.each([['ODT', buildOdt, importOdt], ['DOCX', buildDocx, importDocx]] as const)(
  'the kitchen sink survives a %s round trip', (_name, build, read) => {
    it('comes back identical, with no warnings', async () => {
      const doc = kitchenSinkDoc() as N;
      const bytes = await (build as N)(doc, ...args);
      expect(leftoverSentinels(bytes)).toEqual([]);
      expect(faultyParts(bytes)).toEqual([]);
      expect(doubleDrawingIds(bytes)).toEqual([]);
      const res = read(bytes) as N;
      expect(res.warnings ?? []).toEqual([]);
      expect(firstDiff(_name === 'ODT' ? odtEffectFallback(clean(doc, _name)) : clean(wordLetters(doc)), clean(res.content, _name))).toBeNull();
    });

    // The zones are documents of their own, and hold what only they can: the running
    // head, the page number and count.
    it('brings its header and footer back as they went out', async () => {
      const res = read(await (build as N)(kitchenSinkDoc() as N, ...args)) as N;
      for (const zone of ['header', 'footer'] as const) {
        expect(firstDiff(clean((o.hf as N)[zone]), clean(res[zone])), zone).toBeNull();
      }
    });

    // Every staging pass hoists its node out and puts it back: a box, cell, list or column
    // inside another must come back whole, in the body and in a header alike.
    it('keeps containers nested in any order', async () => {
      const bad: string[] = [];
      for (const chain of NESTINGS) for (const where of ['body', 'header'] as const) {
        if (where === 'header' && chain[0] === 'cols') continue;
        const note = where === 'body' && !chain.includes('box');
        const inner = chain.reduceRight((kids: N[], k) => [NEST[k](kids)], [nestLeaf(note)]);
        const zone = where === 'header' ? { type: 'doc', content: inner } : null;
        const doc = { type: 'doc', content: [...(zone ? [] : inner), { ...p('after'), attrs: { indent: 1.27 } }, ...(note ? [nestNotes] : [])] };
        const bytes = await (build as N)(doc, args[0], 'portrait', zone ? { header: zone, footer: null } : undefined);
        bad.push(...[...leftoverSentinels(bytes), ...faultyParts(bytes), ...doubleDrawingIds(bytes)].map((e) => `${chain} ${where}: ${e}`));
        const res = read(bytes) as N;
        const diff = firstDiff(clean(zone ?? doc, _name), clean(zone ? res.header : res.content, _name));
        if (diff) bad.push(`${chain} ${where}: ${diff}`);
      }
      expect(bad).toEqual([]);
    });
  },
);
