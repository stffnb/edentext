// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The accessibility check and the readability statistics: what each finds over a
// document, and the fixes the pane offers.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { checkAccessibility, contrastRatio, fixTransaction, type A11yContext, type A11yKind } from '../../src/lib/utils/accessibility';
import { documentReadability, readabilityOf, syllables, textBlocks } from '../../src/lib/utils/readability';
import { readabilityRows } from '../../src/lib/components/readabilityRows';
import { genDoc, mulberry32 } from '../fuzzDoc';

const OK: A11yContext = { title: 'A title', language: 'en' };
const TABLE = (head = '') => `<table${head}><tr><td><p>Name</p></td><td><p>Age</p></td></tr><tr><td><p>Ada</p></td><td><p>36</p></td></tr></table>`;
const PIC = 'data:image/png;base64,AA==';
const LONG = `<p>${'word '.repeat(520)}</p>`;

// jsdom has no ResizeObserver; a text box's view fits its frame with one.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

let editors: Editor[] = [];
afterEach(() => { editors.forEach((e) => e.destroy()); editors = []; });
function make(html: string): Editor {
  const e = new Editor({ extensions, content: html });
  editors.push(e);
  return e;
}
const kinds = (html: string, ctx: A11yContext = OK) => checkAccessibility(make(html).state.doc, ctx).map((f) => f.kind);

describe('checkAccessibility', () => {
  const cases: [string, string, A11yKind[], A11yContext?][] = [
    ['a clean document', '<h1>Title</h1><p>Some text.</p>', []],
    ['no title and no language', '<p>x</p>', ['noTitle', 'noLanguage'], { title: ' ', language: 'none' }],
    ['a picture without alt text', `<p><img src="${PIC}"></p>`, ['altText']],
    ['a picture with alt text', `<p><img src="${PIC}" alt="A cat"></p>`, []],
    ['a wrapped picture', `<p><img src="${PIC}" alt="A cat" data-wrap="right"> text</p>`, ['floating']],
    ['a skipped heading level', '<h1>One</h1><h3>Three</h3>', ['headingSkip']],
    ['a first heading below level 1', '<h2>Two</h2>', ['headingSkip']],
    ['headings going back up', '<h1>A</h1><h2>B</h2><h3>C</h3><h2>D</h2><h1>E</h1>', []],
    ['an empty heading', '<h1>A</h1><h2></h2>', ['emptyHeading']],
    ['a long text without headings', LONG, ['noHeadings']],
    ['a table without header row', TABLE(), ['tableNoHeader']],
    ['a table with a repeated header row', TABLE(' data-repeat-header="true"'), []],
    ['merged cells', '<h1>T</h1><table data-repeat-header="true"><tr><td colspan="2"><p>a</p></td></tr><tr><td><p>b</p></td><td><p>c</p></td></tr></table>', ['mergedCells']],
    ['light grey text', '<p><span style="color: #BBBBBB">pale</span></p>', ['lowContrast']],
    ['dark grey text', '<p><span style="color: #555555">fine</span></p>', []],
    ['yellow text on a yellow highlight', '<p><mark data-color="#FFFF00" style="background-color: #FFFF00"><span style="color: #FFCC00">x</span></mark></p>', ['lowContrast']],
    ['a link that shows its address', '<p><a href="https://example.com/a">https://example.com/a</a></p>', ['urlLinkText']],
    ['a link with words', '<p><a href="https://example.com/a">our example</a></p>', []],
    ['tiny text', '<p><span style="font-size: 7pt">tiny</span></p>', ['smallText']],
    ['empty paragraphs for spacing', '<p>a</p><p></p><p></p><p></p><p>b</p>', ['blankParagraphs']],
    ['two empty paragraphs', '<p>a</p><p></p><p></p><p>b</p>', []],
  ];
  it.each(cases)('%s', (_name, html, want, ctx) => {
    expect(kinds(html, ctx)).toEqual(want);
  });

  it('measures contrast as WCAG does', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 1);
    expect(contrastRatio('red', 'white')).toBeCloseTo(4, 0);
  });

  it('fixes alt text, header rows, empty headings and blank runs', () => {
    const fix = (html: string, kind: A11yKind, value?: string) => {
      const e = make(html);
      const f = checkAccessibility(e.state.doc, OK).find((x) => x.kind === kind)!;
      const tr = fixTransaction(e.state, f, value);
      expect(tr).not.toBeNull();
      e.view.dispatch(tr!);
      return checkAccessibility(e.state.doc, OK).map((x) => x.kind);
    };
    expect(fix(`<p><img src="${PIC}"></p>`, 'altText', 'A cat')).toEqual([]);
    expect(fix(TABLE(), 'tableNoHeader')).toEqual([]);
    expect(fix('<h1>A</h1><h2></h2>', 'emptyHeading')).toEqual([]);
    expect(fix('<p>a</p><p></p><p></p><p></p><p></p><p>b</p>', 'blankParagraphs')).toEqual([]);
  });
});

describe('readability', () => {
  it('counts syllables as vowel groups', () => {
    expect(syllables('readability', 'en')).toBe(5);
    expect(syllables('make', 'en')).toBe(1);
    expect(syllables('Liebe', 'de')).toBe(2);
    expect(syllables('Haus', 'de')).toBe(1);
  });

  it('scores English with Flesch and German with Amstad, none elsewhere', () => {
    const en = readabilityOf(['The cat sat on the mat. It was happy.'], 'en');
    expect(en.sentences).toBe(2);
    expect(en.wordsPerSentence).toBe(4.5);
    expect(en.formula).toBe('flesch');
    expect(en.score).toBeGreaterThan(90);
    const de = readabilityOf(['Die Katze saß auf der Matte.'], 'de');
    expect(de.formula).toBe('amstad');
    expect(de.score).toBeGreaterThan(50);
    const fr = readabilityOf(['Le chat dort.'], 'fr');
    expect(fr.score).toBeNull();
    expect(fr.syllablesPerWord).not.toBeNull();
    const ja = readabilityOf(['猫が寝ている。'], 'ja-JP');
    expect(ja.syllablesPerWord).toBeNull();
    expect(ja.score).toBeNull();
  });

  it('takes a paragraph without a full stop as a sentence', () => {
    expect(readabilityOf(['A heading', 'One. Two!', ''], 'en').sentences).toBe(3);
  });
});

// Over generated documents both never throw and agree with themselves: every finding lies in
// the document, a fix leaves a valid one with fewer findings of its kind, the counts add up.
describe('over generated documents', () => {
  const CTX: A11yContext[] = [OK, { title: '', language: '' }, { title: 'T', language: 'de', pageColor: '#000000' }];
  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('seed %i', (seed) => {
    const e = make('');
    const doc = e.schema.nodeFromJSON(genDoc(mulberry32(seed)));
    e.view.dispatch(e.state.tr.replaceWith(0, e.state.doc.content.size, doc.content));
    for (const ctx of CTX) {
      const found = checkAccessibility(e.state.doc, ctx);
      for (const f of found) {
        expect(0 <= f.from && f.from <= f.to && f.to <= e.state.doc.content.size).toBe(true);
        if (!f.fix || f.fix === 'title') continue;
        const tr = fixTransaction(e.state, f, 'Alt');
        if (!tr) continue;
        const after = e.state.apply(tr).doc;
        after.check();
        const count = (d: typeof after) => checkAccessibility(d, ctx).filter((x) => x.kind === f.kind).length;
        expect(count(after)).toBeLessThan(count(e.state.doc));
      }
    }
    const blocks = textBlocks(e.state.doc);
    for (const lang of ['en', 'de', 'zh', 'ar', '']) {
      const r = documentReadability(e.state.doc, lang);
      expect(r).toEqual(readabilityOf(blocks, lang));
      expect(r.words === 0 ? r.sentences === 0 : r.sentences >= 1).toBe(true);
      expect(Number.isFinite(r.wordsPerSentence)).toBe(true);
      if (r.score != null) expect(r.score >= 0 && r.score <= 100).toBe(true);
      expect(readabilityRows(e.state.doc, lang).every((row) => row.label && row.value)).toBe(true);
    }
  });
});
