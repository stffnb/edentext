// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The DOCX run properties nobody draws (docxRunRaw.ts) beside what the user edits.
// That each one survives a save is docx-coverage.test.ts's.
import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { exportLanguageOf } from '../../src/lib/storage/documentLanguage';
import { openAndSave } from '../docxAudit';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

const part = (bytes: Uint8Array, name = 'document') => strFromU8(unzipSync(bytes)[`word/${name}.xml`]);

const RPR = '<w:rFonts w:hint="eastAsia"/><w:b/><w:noProof/><w:color w:val="C00000"/><w:shd w:val="pct25" w:color="C00000" w:fill="FFFF00"/><w:lang w:val="fr-FR" w:bidi="he-IL"/>';
const STYLES = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Own"><w:name w:val="Own"/><w:rPr>${RPR}</w:rPr></w:style>`
  + `<w:style w:type="character" w:customStyle="1" w:styleId="Chr"><w:name w:val="Chr"/><w:rPr>${RPR}</w:rPr></w:style>`;
const FILE = docxOf(`<w:p><w:r><w:rPr>${RPR}</w:rPr><w:t>Text</w:t></w:r><w:r><w:rPr><w:rStyle w:val="Chr"/></w:rPr><w:t>chr</w:t></w:r></w:p>`
  + '<w:p><w:pPr><w:pStyle w:val="Own"/></w:pPr><w:r><w:t>own</w:t></w:r></w:p>', { styles: STYLES });
const KEPT = [/<w:rFonts [^>]*w:hint="eastAsia"/g, /<w:shd w:val="pct25" w:color="C00000" w:fill="FFFF00"\/>/g, /<w:lang [^>]*w:bidi="he-IL"/g];
const count = (xml: string) => KEPT.map((re) => xml.match(re)?.length ?? 0);

describe('DOCX run properties nobody draws', () => {
  it('stand on the run and in the styles that state them, through a second save', async () => {
    const first = await openAndSave(FILE), second = await openAndSave(first.bytes);
    for (const { bytes } of [first, second]) {
      expect(count(part(bytes))).toEqual([1, 1, 1]);
      expect(count(part(bytes, 'styles'))).toEqual([2, 2, 2]);
    }
    if (hasXmllint) expect(validateDocx(unzipSync(first.bytes)).join('\n')).toBe('');
  });

  it('yield to what the user changes', async () => {
    const saved = async (edit: (e: Editor, sheet: ReturnType<typeof importDocx>['styles']) => void) => {
      const r = importDocx(FILE), editor = new Editor({ element: document.createElement('div'), extensions, content: r.content });
      editor.commands.setContent(editor.getHTML());
      editor.commands.setTextSelection({ from: 1, to: 5 });
      edit(editor, r.styles);
      const out = await buildDocx(editor.getJSON() as never, undefined, undefined, undefined, exportLanguageOf('en', null, null), 'A4', r.styles);
      editor.destroy();
      return out;
    };
    expect(count(part(await saved(() => {})))).toEqual([1, 1, 1]);
    const green = part(await saved((e) => e.chain().setHighlight({ color: '#00FF00' }).run()));
    expect(count(green)).toEqual([1, 0, 1]);
    expect(green).toMatch(/<w:shd [^>]*w:fill="00FF00"/);
    expect(count(part(await saved((e) => e.chain().unsetHighlight().run())))).toEqual([1, 0, 1]);
    expect(count(part(await saved((e) => e.chain().setMark('textStyle', { lang: 'ar-EG' }).run())))).toEqual([1, 1, 0]);
    const styles = await saved((_, sheet) => { sheet.paragraph['Own'].text.highlight = '#00FF00'; delete sheet.character['Chr'].text.highlight; });
    expect(count(part(styles, 'styles'))).toEqual([2, 0, 2]);
  });
});
