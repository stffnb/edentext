// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Load Styles: another document's own styles replace or join this one's; a built-in the
// file left at its default does not undo this document's edit of it.
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { builtinStyleSheet, mergeLoadedStyles, DEFAULT_STYLE } from '../../src/lib/styles/styleSheet';
import { stylesOfFile } from '../../src/lib/styles/loadStyles';

const doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { styleName: 'Zitat' }, content: [{ type: 'text', text: 'x' }] }] } as any;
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
