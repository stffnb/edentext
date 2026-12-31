// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A DOCX style's aliases, link, autoRedefine and locked (docxStyleFlags.ts) across a save.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { deleteCharacterStyle, renameStyle, setStyleSheet, styleSheet } from '../../src/lib/styles/sheet.svelte';
import { openAndSave } from '../docxAudit';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

const style = (type: string, id: string, inner: string, rest = '') => `<w:style w:type="${type}" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/>${inner}${rest}<w:rPr><w:b/></w:rPr></w:style>`;
const STYLES = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + style('paragraph', 'Pair', '<w:aliases w:val="A &amp; B,C"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:link w:val="PairChar"/><w:autoRedefine/>', '<w:locked/>')
  + style('character', 'PairChar', '<w:link w:val="Pair"/>', '<w:locked/>')
  + style('paragraph', 'Half', '<w:link w:val="HalfChar"/><w:autoRedefine w:val="0"/>') + style('character', 'HalfChar', '<w:link w:val="Half"/>');
const FILE = docxOf('<w:p><w:pPr><w:pStyle w:val="Pair"/></w:pPr><w:r><w:t>a</w:t></w:r><w:r><w:rPr><w:rStyle w:val="PairChar"/></w:rPr><w:t>b</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Half"/></w:pPr><w:r><w:t>c</w:t></w:r></w:p>', { styles: STYLES });
const styleOf = (bytes: Uint8Array, name: string) => (strFromU8(unzipSync(bytes)['word/styles.xml']).match(/<w:style [\s\S]*?<\/w:style>/g) ?? []).find((s) => s.includes(`<w:name w:val="${name}"/>`)) ?? '';

describe('DOCX style flags', () => {
  it('come back in the schema\'s order, a link with a half no text uses', async () => {
    const first = await openAndSave(FILE), second = await openAndSave(first.bytes);
    for (const { bytes } of [first, second]) {
      expect(styleOf(bytes, 'Pair')).toMatch(/<w:aliases w:val="A &amp; B,C"\/><w:basedOn[^>]*><w:next[^>]*><w:link w:val="PairChar"\/><w:autoRedefine\/>.*<w:locked\/>/);
      expect(styleOf(bytes, 'PairChar')).toMatch(/<w:link w:val="Pair"\/>.*<w:locked\/>/);
      // Its character half is used nowhere: the save writes it with the paragraph style's look.
      expect(styleOf(bytes, 'HalfChar')).toMatch(/^<w:style w:type="character"[\s\S]*<w:link w:val="Half"\/>[\s\S]*<w:b\/>/);
      expect(styleOf(bytes, 'Half')).toContain('<w:link w:val="HalfChar"/>');
      expect(styleOf(bytes, 'Half')).not.toMatch(/autoRedefine/);
      const { styles } = importDocx(bytes);
      expect([styles.paragraph.Half.docx, styles.character.HalfChar]).toEqual([{ link: 'HalfChar' }, undefined]);
    }
    if (hasXmllint) expect(validateDocx(unzipSync(first.bytes)).join('\n')).toBe('');
  });

  it('follow a renamed style and let go of a deleted one', async () => {
    const r = importDocx(FILE);
    const save = () => buildDocx({ type: 'doc', content: [{ type: 'paragraph' }] } as never, undefined, undefined, undefined, undefined, undefined, styleSheet());
    setStyleSheet(r.styles);
    renameStyle('PairChar', 'New half', 'character');
    renameStyle('Pair', 'Renamed');
    let bytes = await save();
    expect(styleOf(bytes, 'Renamed')).toContain('<w:link w:val="Newhalf"/>');
    expect(styleOf(bytes, 'New half')).toContain('<w:link w:val="Renamed"/>');
    deleteCharacterStyle('New half');
    bytes = await save();
    expect(styleOf(bytes, 'Renamed')).toMatch(/<w:aliases/);
    expect(styleOf(bytes, 'Renamed')).not.toContain('<w:link');
  });

  it('take nothing but plain values', async () => {
    const { styles } = importDocx(FILE);
    styles.paragraph['Pair'].docx = { aliases: 'x"/><w:evil/>', link: 'x\u0001', autoRedefine: 'yes', locked: 1, evil: 'y' } as never;
    const xml = styleOf(await buildDocx({ type: 'doc', content: [{ type: 'paragraph' }] } as never, undefined, undefined, undefined, undefined, undefined, styles), 'Pair');
    expect(xml).toContain('<w:aliases w:val="x&quot;/&gt;&lt;w:evil/&gt;"/>');
    expect(xml).not.toMatch(/<w:evil|<w:link|autoRedefine|locked/);
  });
});
