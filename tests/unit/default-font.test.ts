// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The font Settings names for new documents is the new document's default style, and the
// file carries it as that style's font in both formats.
import { describe, it, expect, afterEach } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_STYLE, builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { defaultFont, newDocumentStyleSheet, setDefaultFont } from '../../src/lib/storage/defaultFont.svelte';

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }] } as any;

afterEach(() => setDefaultFont({}));

describe('default font for new documents', () => {
  it('leaves the built-in sheet alone until one is set, and clears back to it', () => {
    expect(newDocumentStyleSheet()).toEqual(builtinStyleSheet());
    setDefaultFont({ fontFamily: '  Arial ', fontSizePt: 11.2 });
    expect(defaultFont()).toEqual({ fontFamily: 'Arial', fontSizePt: 11 });
    setDefaultFont({ fontFamily: '', fontSizePt: 0 });
    expect(localStorage.getItem('edentext-default-font')).toBeNull();
    expect(newDocumentStyleSheet()).toEqual(builtinStyleSheet());
  });

  it.each([
    ['odt', async (sheet: any) => importOdt(await buildOdt(doc, undefined, undefined, undefined, undefined, undefined, sheet)).styles],
    ['docx', async (sheet: any) => importDocx(await buildDocx(doc, undefined, undefined, undefined, undefined, undefined, sheet)).styles],
  ] as const)('survives a %s round trip as the default style', async (_fmt, read) => {
    setDefaultFont({ fontFamily: 'Georgia', fontSizePt: 11 });
    const styles = await read(newDocumentStyleSheet());
    expect(styles.paragraph[DEFAULT_STYLE].text).toMatchObject({ fontFamily: 'Georgia', fontSizePt: 11 });
  });
});
