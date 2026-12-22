// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The DOCX paragraph properties nobody draws (docxParaRaw.ts) beside what the user edits.
// That each one survives a save is docx-coverage.test.ts's.
import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { exportLanguageOf } from '../../src/lib/storage/documentLanguage';
import { docxOf } from '../docxFixture';
import { openAndSave } from '../docxAudit';
import { hasXmllint, validateDocx } from '../schemaValidate';

const PPR = '<w:suppressLineNumbers/><w:pBdr><w:top w:val="single" w:sz="8" w:space="1" w:color="C00000"/><w:bar w:val="single" w:sz="8" w:space="1" w:color="C00000"/></w:pBdr>'
  + '<w:shd w:val="pct25" w:color="C00000" w:fill="FFFF00"/><w:kinsoku w:val="0"/><w:autoSpaceDE w:val="0"/><w:snapToGrid w:val="0"/><w:spacing w:before="120"/><w:ind w:left="567"/>'
  + '<w:mirrorIndents/><w:suppressOverlap/><w:jc w:val="center"/><w:textDirection w:val="tbRl"/><w:textAlignment w:val="top"/><w:textboxTightWrap w:val="allLines"/>';
const STYLES = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Own"><w:name w:val="Own"/><w:pPr>${PPR.replace('w:left="567"', 'w:left="567" w:leftChars="200"')}</w:pPr></w:style>`;
const P = (pPr: string, change = '') => `<w:p><w:pPr>${pPr}${change}</w:pPr><w:r><w:t>Text</w:t></w:r></w:p>`;
const FILE = () => docxOf(P(PPR, `<w:pPrChange w:id="1" w:author="A" w:date="2020-01-02T03:04:05Z"><w:pPr>${PPR.replace('center', 'right')}</w:pPr></w:pPrChange>`)
  + P('<w:pStyle w:val="Own"/>') + `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${P(PPR)}</w:tc></w:tr></w:tbl>${P('')}`, { styles: STYLES });
const part = (bytes: Uint8Array, name = 'document') => strFromU8(unzipSync(bytes)[`word/${name}.xml`]);
const CARRIED = /<w:(suppressLineNumbers|bar|shd|kinsoku|autoSpaceDE|snapToGrid|mirrorIndents|suppressOverlap|textDirection|textAlignment|textboxTightWrap)\b[^>]*>/g;

describe('DOCX paragraph properties nobody draws', () => {
  it('stand in the schema\'s order and stay through a second save', async () => {
    const first = await openAndSave(FILE()), second = await openAndSave(first.bytes);
    for (const name of ['document', 'styles']) {
      const had = part(FILE(), name).match(CARRIED)!;
      expect(part(first.bytes, name).match(CARRIED)?.length).toBe(had.length);
      expect(part(second.bytes, name).match(CARRIED)).toEqual(part(first.bytes, name).match(CARRIED));
    }
    if (hasXmllint) expect(validateDocx(unzipSync(first.bytes)).join('\n')).toBe('');
  });

  const edited = async (edit: (e: Editor) => void) => {
    const r = importDocx(FILE());
    const editor = new Editor({ element: document.createElement('div'), extensions, content: r.content });
    editor.commands.setContent(editor.getHTML());
    edit(editor);
    const out = await buildDocx(editor.getJSON() as never, { top: 2, right: 2, bottom: 2, left: 2 } as never, 'portrait', null as never, exportLanguageOf('en', null, null), 'A4', r.styles);
    editor.destroy();
    // The recorded change keeps the earlier properties; what counts here is the paragraph's own.
    return part(out).replace(/<w:pPrChange\b[\s\S]*?<\/w:pPrChange>/g, '').match(/<w:p>[\s\S]*?<\/w:p>/g)!;
  };

  it('yield to what the user changes', async () => {
    const at = (e: Editor, attrs: Record<string, unknown>, n = 0) => {
      const { doc, tr } = e.state;
      let pos = 0;
      for (let i = 0; i < n; i++) pos += doc.child(i).nodeSize;
      e.view.dispatch(tr.setNodeMarkup(pos, undefined, { ...doc.child(n).attrs, ...attrs }));
    };
    expect((await edited((e) => at(e, {})))[0]).toContain('w:val="pct25"');
    const filled = (await edited((e) => at(e, { backgroundColor: '#00FF00' })))[0];
    expect(filled).not.toContain('pct25');
    expect(filled).toContain('<w:mirrorIndents');
    // A style's count of characters would win over the block's own length.
    expect((await edited((e) => at(e, { indent: 3 }, 1)))[1]).toContain('w:leftChars="0"');
    const cleared = (await edited((e) => { at(e, {}); e.chain().setTextSelection(2).clearDirectFormatting().run(); }))[0];
    expect(cleared).not.toMatch(/mirrorIndents|<w:bar\b/);
    const split = await edited((e) => { at(e, {}); e.chain().setTextSelection(3).splitBlock().run(); });
    expect(split[1]).toContain('<w:mirrorIndents');
  });

  it('take nothing but the listed names and values', async () => {
    const paras = await edited((e) => e.view.dispatch(e.state.tr.setNodeMarkup(0, undefined, {
      docxParaRaw: 'mirrorIndents:val=1;kinsoku:val=0"/><w:evil;altChunk:id=rId1;textDirection:val=up;constructor:val=1;shd:val=pct25,color=red',
    })));
    expect(paras[0]).toContain('<w:mirrorIndents');
    expect(paras[0]).not.toMatch(/evil|kinsoku|altChunk|textDirection|constructor|red/);
  });
});
