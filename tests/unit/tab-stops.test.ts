// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Tab stops: positions are cm from the text margin the block starts at, in DOCX and in the
// ODT written here; an ODT that counts them from the indent is converted. RTL mirrors none.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import {
  activeTabStops, parseTabStops, formatTabStops, nextStopCm, passedStopCm, sameLayout,
} from '../../src/lib/editor/extensions/tabStops';
import { Decoration } from '@tiptap/pm/view';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { setStyleSheet, styleSheet } from '../../src/lib/styles/sheet.svelte';

type N = any;

const P = (text: string, attrs?: N): N =>
  ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

const doc: N = {
  type: 'doc',
  content: [
    P('plain'),
    P('left\tcentred\tright\t12.34', { tabStops: '6c;12r;16d' }),
    P('indented\tright', { indent: 3, tabStops: '10r' }),
    P('rtl\tstart\tend', { dir: 'rtl', tabStops: '5l;10r' }),
  ],
};

const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const stopsOf = (d: N, i: number) => d.content[i].attrs?.tabStops ?? null;

describe('tab stops', () => {
  it('parses and formats the canonical attr form', () => {
    expect(parseTabStops('6c;12r;16d')).toEqual([
      { pos: 6, align: 'center', leader: null },
      { pos: 12, align: 'right', leader: null },
      { pos: 16, align: 'decimal', leader: null },
    ]);
    // Sorted, deduped by position, rounded to 0.01cm; empty becomes null.
    expect(formatTabStops([{ pos: 12, align: 'right' }, { pos: 1.004, align: 'left' }])).toBe('1l;12r');
    expect(formatTabStops([])).toBe(null);
    expect(parseTabStops(null)).toEqual([]);
  });

  it('takes the default stop CSS passes over, none it reaches itself', () => {
    expect(passedStopCm(5.073, 1.27, 0.494, false)).toBeCloseTo(5.08, 3);
    expect(passedStopCm(4.5, 1.27, 0.494, false)).toBeNaN();
    expect(passedStopCm(5.073, 1.27, 0.494, true)).toBeNaN();
  });

  it('advances to the next stop, else the next grid multiple', () => {
    // The rule a run of tabs is walked with: LibreOffice carries the run onto the next
    // line and restarts the grid there, which is what the break widget reproduces.
    expect(nextStopCm(0, [], 1.25)).toBeCloseTo(1.25, 3);
    expect(nextStopCm(1.25, [], 1.25)).toBeCloseTo(2.5, 3);
    expect(nextStopCm(1.65, [], 1.25)).toBeCloseTo(2.5, 3);
    // A custom stop right of the pen wins over the grid; past the last one the grid
    // takes over again, on its own absolute multiples rather than from that stop.
    expect(nextStopCm(1, [6, 12], 1.25)).toBeCloseTo(6, 3);
    expect(nextStopCm(6, [6, 12], 1.25)).toBeCloseTo(12, 3);
    expect(nextStopCm(12, [6, 12], 1.25)).toBeCloseTo(12.5, 3);
  });

  it('round-trips through ODF', async () => {
    const bytes = await buildOdt(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toMatch(/<style:tab-stop style:position="6cm" style:type="center"\/>/);
    // ODF's decimal stop is style:type="char" plus the separator itself.
    expect(xml).toMatch(/style:position="16cm" style:type="char" style:char="\."/);

    const back = importOdt(bytes).content as N;
    expect(stopsOf(back, 0)).toBe(null);
    expect(stopsOf(back, 1)).toBe('6c;12r;16d');
    expect(stopsOf(back, 2)).toBe('10r');
    // A right-to-left block keeps position and kind: both files measure from its start edge.
    expect(back.content[3].attrs.dir).toBe('rtl');
    expect(stopsOf(back, 3)).toBe('5l;10r');
  });

  // A file names one character for a decimal stop: the one the amounts use, else the language's.
  it('names the decimal sign of the amounts in an ODT', async () => {
    const de = { language: 'de', country: 'DE' }, en = { language: 'en', country: 'US' };
    const sheet = { ...styleSheet(), paragraph: { ...styleSheet().paragraph, Sum: { name: 'Sum', family: 'paragraph', parent: 'Standard', para: { tabStops: '9d' }, text: {} } } } as N;
    const signs = async (texts: string[], language: N, attrs: N = { tabStops: '9d.' }) => {
      const files = unzipSync(await buildOdt({ type: 'doc', content: texts.map((t) => P(`Sum\t${t}`, attrs)) } as N, margins, 'portrait',
        { footer: { type: 'doc', content: [P('Sum\t12.480,00', attrs)] } } as N, language, 'A4', sheet));
      const xml = strFromU8(files['content.xml']) + strFromU8(files['styles.xml']);
      const charOf = (name: string): string | undefined => {
        const def = new RegExp(`<style:style style:name="${name}"[\\s\\S]*?</style:style>`).exec(xml)?.[0] ?? '';
        return /style:char="([^"]*)"/.exec(def)?.[1] ?? (/parent-style-name="([^"]*)"/.exec(def) ? charOf(/parent-style-name="([^"]*)"/.exec(def)![1]) : undefined);
      };
      return [...texts, '12.480,00'].map((t) => charOf(new RegExp(`<text:p text:style-name="([^"]*)"[^>]*>(?:(?!</text:p>).)*<text:tab/>${t}<`).exec(xml)![1]));
    };
    const texts = ['12.480,00 €', '396,84', '12,480.00', '12.5', '1.234.567', '12.480', '100', '31.12.2026'];
    expect(await signs(texts, de)).toEqual([',', ',', '.', '.', ',', ',', ',', ',', ',']);
    expect(await signs(texts, en)).toEqual([',', ',', '.', '.', ',', '.', '.', '.', ',']);
    expect((await signs(['12.480', '100'], en, { tabStops: '9d', lang: 'fr-FR' })).slice(0, 2)).toEqual([',', ',']);
    // From a style: its own stop has the document's sign, a paragraph of another one its own.
    expect(await signs(texts, de, { styleName: 'Sum' })).toEqual([',', ',', '.', '.', ',', ',', ',', ',', ',']);
  });

  it('keeps any other character a file lines up at', async () => {
    const files = unzipSync(await buildOdt({ type: 'doc', content: [P('a\t9:30', { tabStops: '9d-' })] } as N, margins, 'portrait'));
    for (const char of [':', 'x', ';', '&amp;']) {
      const xml = strFromU8(files['content.xml']).replace(/style:char="[^"]*"/, `style:char="${char}"`);
      const again = await buildOdt(importOdt(zipSync({ ...files, 'content.xml': strToU8(xml) })).content as N, margins, 'portrait');
      expect(strFromU8(unzipSync(again)['content.xml'])).toMatch(new RegExp(`style:type="char" style:char="${char}" style:leader-style="dash"`));
    }
  });

  // LibreOffice counts from the indent unless the file says otherwise; ours always counts from
  // the margin, which its files written before the setting do not say.
  it('counts ODF stops from where the file does', async () => {
    const files = unzipSync(await buildOdt(doc, margins, 'portrait'));
    const item = '<config:config-item config:name="TabsRelativeToIndent" config:type="boolean">false</config:config-item>';
    const settings = strFromU8(files['settings.xml']);
    expect(settings).toContain(item);
    const foreign = strToU8(strFromU8(files['meta.xml']).replace(/<meta:generator>[^<]*/, '<meta:generator>LibreOffice/26.2'));
    const read = (over: N) => importOdt(zipSync({ ...files, ...over })).content as N;
    const without = strToU8(settings.replace(item, '')), on = strToU8(settings.replace(item, item.replace('false', 'true')));
    const cases: [N, string][] = [[{}, '10r'], [{ 'meta.xml': foreign }, '10r'], [{ 'settings.xml': without }, '10r'],
      [{ 'settings.xml': without, 'meta.xml': foreign }, '13r'], [{ 'settings.xml': on }, '13r']];
    for (const [over, want] of cases) expect([stopsOf(read(over), 2), stopsOf(read(over), 1)]).toEqual([want, '6c;12r;16d']);
    // A list item's own stop counts from the text of its level.
    const list = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [P('a\tb', { tabStops: '5l' })] }] }] } as N;
    const listed = unzipSync(await buildOdt(list, margins, 'portrait'));
    expect(strFromU8(listed['settings.xml'])).toContain(item);
    listed['settings.xml'] = strToU8(strFromU8(listed['settings.xml']).replace(item, item.replace('false', 'true')));
    expect((importOdt(zipSync(listed)).content as N).content[0].content[0].content[0].attrs.tabStops).toBe('6.27l');
    // Without a stop in an indented block nothing is said.
    const plain = unzipSync(await buildOdt({ type: 'doc', content: [doc.content[1], P('a\tb', { indent: 2 })] } as N, margins, 'portrait'));
    expect(strFromU8(plain['settings.xml'])).not.toContain('TabsRelativeToIndent');
  });

  it('round-trips through DOCX', async () => {
    const bytes = await buildDocx(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml).toMatch(/<w:tab w:val="center" w:pos="3402"\/>/);
    expect(xml).toMatch(/<w:tab w:val="decimal" w:pos="9071"\/>/);
    // The indented paragraph's stop keeps its margin-relative position.
    expect(xml).toMatch(/<w:tab w:val="right" w:pos="5669"\/>/);

    const back = importDocx(bytes).content as N;
    expect(stopsOf(back, 0)).toBe(null);
    expect(stopsOf(back, 1)).toBe('6c;12r;16d');
    expect(stopsOf(back, 2)).toBe('10r');
    // A right-to-left block keeps position and kind: both files measure from its start edge.
    expect(back.content[3].attrs.dir).toBe('rtl');
    expect(stopsOf(back, 3)).toBe('5l;10r');
  });
});

// A tab layout equal to the live decorations is not dispatched again, and with it the
// page recalc it asks for: a rounding step in an advance is the same layout.
const tab = (pos: number, width: number, leader: string | null = null) =>
  Decoration.inline(pos, pos + 1, {}, { width, leader });
const wrap = (pos: number) => Decoration.widget(pos, () => document.createElement('br'), { key: 'tab-wrap' });

describe('sameLayout', () => {
  const live = [tab(10, 72.14), tab(40, 30, '.'), wrap(55)];
  it('ignores a sub-pixel change in an advance', () => {
    expect(sameLayout({ widths: [{ pos: 40, width: 30, leader: '.' }, { pos: 10, width: 72.15, leader: null }], breaks: [55], labels: [] }, live)).toBe(true);
  });
  it('sees a moved tab, a wider advance, a new leader, a new wrap or a turned direction', () => {
    expect(sameLayout({ widths: [{ pos: 10, width: 72.14, leader: null, rtl: true }, { pos: 40, width: 30, leader: '.' }], breaks: [55], labels: [] }, live)).toBe(false);
    expect(sameLayout({ widths: [{ pos: 11, width: 72.14, leader: null }, { pos: 40, width: 30, leader: '.' }], breaks: [55], labels: [] }, live)).toBe(false);
    expect(sameLayout({ widths: [{ pos: 10, width: 80, leader: null }, { pos: 40, width: 30, leader: '.' }], breaks: [55], labels: [] }, live)).toBe(false);
    expect(sameLayout({ widths: [{ pos: 10, width: 72.14, leader: null }, { pos: 40, width: 30, leader: '-' }], breaks: [55], labels: [] }, live)).toBe(false);
    expect(sameLayout({ widths: [{ pos: 10, width: 72.14, leader: null }, { pos: 40, width: 30, leader: '.' }], breaks: [55, 60], labels: [] }, live)).toBe(false);
  });
});

it('the ruler has the indents a style lends, each until the block sets its own', () => {
  const sheet = styleSheet(), editor = new Editor({ element: document.createElement('div'), extensions });
  setStyleSheet({ ...sheet, paragraph: { ...sheet.paragraph, Hang: { name: 'Hang', text: {}, para: { indent: 3, indentFirst: -2, indentRight: 1 } } } } as never);
  const at = (attrs: N) => {
    editor.commands.setContent({ type: 'doc', content: [P('1.\ttext', { styleName: 'Hang', ...attrs })] });
    return activeTabStops(editor.state);
  };
  expect(at({})).toMatchObject({ indent: 3, indentFirst: -2, indentRight: 1 });
  expect(at({ indent: 0, indentFirst: 0.5 })).toMatchObject({ indent: 0, indentFirst: 0.5, indentRight: 1 });
  editor.destroy();
  setStyleSheet(sheet);
});
