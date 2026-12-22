// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Load Styles: another document's own styles replace or join this one's; a built-in the
// file left at its default does not undo this document's edit of it.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { docxOf } from '../docxFixture';
import { builtinStyleSheet, mergeLoadedStyles, visibleStyles, DEFAULT_STYLE, type StyleSheet } from '../../src/lib/styles/styleSheet';
import { stylesOfFile } from '../../src/lib/styles/loadStyles';

const doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { styleName: 'Zitat' }, content: [{ type: 'text', text: 'x' }] }] } as any;
const plain = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] } as any;
const source = builtinStyleSheet();
source.paragraph['Zitat'] = { name: 'Zitat', parent: DEFAULT_STYLE, next: null, para: { indentLeft: 1 } as any, text: { italic: true } };
source.paragraph[DEFAULT_STYLE].text = { ...source.paragraph[DEFAULT_STYLE].text, fontFamily: 'Georgia' };

describe.each([
  ['odt', 'vorlage.odt', () => buildOdt(doc, undefined, undefined, undefined, undefined, undefined, source)],
  // A misnamed file is read by its content.
  ['docx', 'vorlage.odt', () => buildDocx(doc, undefined, undefined, undefined, undefined, undefined, source)],
] as const)('loading styles from a %s file', (_fmt, name, build) => {
  it('adds and replaces the file\'s styles, keeps this document\'s edits of the rest', async () => {
    const mine = builtinStyleSheet();
    mine.paragraph['Heading 1'].text = { ...mine.paragraph['Heading 1'].text, fontFamily: 'Courier New' };
    mine.paragraph['Eigene'] = { name: 'Eigene', parent: DEFAULT_STYLE, next: null, para: {}, text: { bold: true } };
    const { sheet, count } = mergeLoadedStyles(mine, await stylesOfFile(await build(), name));
    expect(count).toBeGreaterThan(0);
    expect(sheet.paragraph['Zitat']?.text.italic).toBe(true);
    expect(sheet.paragraph[DEFAULT_STYLE].text.fontFamily).toBe('Georgia');
    expect(sheet.paragraph['Heading 1'].text.fontFamily).toBe('Courier New');
    expect(sheet.paragraph['Eigene']).toBeTruthy();
  });
});

// A template's styles are there to be picked, so none has to be used to stay.
describe.each([
  ['odt', (styles: StyleSheet) => buildOdt(plain, undefined, undefined, undefined, undefined, undefined, styles), importOdt],
  ['docx', (styles: StyleSheet) => buildDocx(plain, undefined, undefined, undefined, undefined, undefined, styles), importDocx],
] as const)('styles nothing in a %s file uses', (_fmt, build, read) => {
  it('stay with their chain through two saves, the built-ins with the file\'s look', async () => {
    const own = builtinStyleSheet();
    own.paragraph['Basis'] = { name: 'Basis', parent: DEFAULT_STYLE, next: null, para: { keepLines: true }, text: { italic: true } };
    own.paragraph['Kasten'] = { name: 'Kasten', parent: 'Basis', next: 'Basis', hidden: true, para: { spaceAfter: 9 }, text: { bold: true } };
    own.character['Marke & Co'] = { name: 'Marke & Co', parent: null, next: null, para: {}, text: { bold: true } };
    own.list['Schritte'] = { name: 'Schritte', levels: [{ kind: 'number', numType: 'upper-roman', marker: { bold: true } }, { kind: 'bullet', bulletChar: '–' }] };
    own.character['Etikett'] = { name: 'Etikett', parent: null, next: null, hidden: true, para: {}, text: {} };
    own.paragraph['Heading 2'].para = { ...own.paragraph['Heading 2'].para, keepLines: true };
    own.paragraph['Heading 2'].text = { ...own.paragraph['Heading 2'].text, color: '#C00000' };
    let sheet: StyleSheet = own;
    for (let i = 0; i < 2; i++) {
      sheet = read(await build(sheet)).styles;
      expect(sheet.paragraph['Kasten']).toMatchObject({ parent: 'Basis', next: 'Basis', hidden: true, para: { spaceAfter: 9 }, text: { bold: true } });
      expect(sheet.paragraph['Basis']).toMatchObject({ para: { keepLines: true }, text: { italic: true } });
      expect(sheet.character['Marke & Co']?.text.bold).toBe(true);
      expect(visibleStyles(sheet, true, null, 'character').map((s) => s.name)).toContain('Etikett');
      expect(visibleStyles(sheet, false, null, 'character').map((s) => s.name)).not.toContain('Etikett');
      expect(sheet.list['Schritte']?.levels.slice(0, 2)).toMatchObject([{ kind: 'number', numType: 'upper-roman' }, { kind: 'bullet', bulletChar: '–' }]);
      expect(sheet.paragraph['Heading 2']).toMatchObject({ para: { keepLines: true }, text: { color: '#C00000' } });
      expect(visibleStyles(sheet).map((s) => s.name)).toContain('Basis');
      expect(visibleStyles(sheet).map((s) => s.name)).not.toContain('Kasten');
      const extra = (['paragraph', 'character', 'list'] as const).flatMap((f) => Object.keys(sheet[f]).filter((n) => !own[f][n]));
      expect(extra).toEqual([]);
    }
  });
});

it('tells an author\'s DOCX style by its w:customStyle mark, without one by its name', () => {
  const style = (type: string, name: string, more = '', mark = '') =>
    `<w:style w:type="${type}"${mark} w:styleId="${name.replace(/ /g, '')}"><w:name w:val="${name}"/>${more}</w:style>`;
  const own = ' w:customStyle="1"';
  const bold = '<w:rPr><w:b/></w:rPr>';
  const { styles } = importDocx(docxOf('<w:p><w:r><w:t>x</w:t></w:r></w:p>', {
    styles: style('paragraph', 'List Paragraph') + style('paragraph', 'Body Text 2') + style('paragraph', 'Unmarked') + style('paragraph', 'Body Text 1', '', own)
      + style('character', 'Heading 1 Char', `<w:link w:val="Heading1"/>${bold}`, own) + style('character', 'Hyperlink', bold)
      + style('character', 'Unresolved Mention', bold, own) + style('character', 'Example', bold, own) + style('character', 'Footnote Characters', bold),
  }));
  const base = builtinStyleSheet();
  expect(Object.keys(styles.paragraph).filter((n) => !base.paragraph[n])).toEqual(['Unmarked', 'Body Text 1']);
  expect(Object.keys(styles.character).filter((n) => !base.character[n])).toEqual(['Example']);
});
