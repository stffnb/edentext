// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { formatLosses } from '../../src/lib/export/formatLosses';
import en from '../../src/lib/i18n/locales/en';
import { docxOf, roundTrips } from '../docxFixture';

type N = any;
const find = (n: N, type: string): N => n?.type === type ? n : (n?.content ?? []).map((c: N) => find(c, type)).find(Boolean);
const textOf = (n: N): string => n?.text ?? (n?.content ?? []).map(textOf).join('');
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DGM = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

const shape = (x: number, text: string) => `<dsp:sp modelId="{${text}}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>`
  + `<dsp:spPr><a:xfrm><a:off x="${x}" y="200000"/><a:ext cx="1800000" cy="900000"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>`
  + '<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></dsp:spPr>'
  + '<dsp:style><a:lnRef idx="2"><a:srgbClr val="FFFFFF"/></a:lnRef><a:fillRef idx="1"><a:srgbClr val="4472C4"/></a:fillRef><a:effectRef idx="0"><a:srgbClr val="4472C4"/></a:effectRef><a:fontRef idx="minor"><a:srgbClr val="FFFFFF"/></a:fontRef></dsp:style>'
  + `<dsp:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US" sz="2400" b="1"/><a:t>${text}</a:t></a:r></a:p></dsp:txBody></dsp:sp>`;

function smartArtDocx(withDrawing = true): Uint8Array {
  const types = 'application/vnd.openxmlformats-officedocument.drawingml.diagram';
  const files: Record<string, string> = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + `<Override PartName="/word/diagrams/data1.xml" ContentType="${types}Data+xml"/><Override PartName="/word/diagrams/layout1.xml" ContentType="${types}Layout+xml"/>`
      + `<Override PartName="/word/diagrams/quickStyle1.xml" ContentType="${types}Style+xml"/><Override PartName="/word/diagrams/colors1.xml" ContentType="${types}Colors+xml"/>`
      + '<Override PartName="/word/diagrams/drawing1.xml" ContentType="application/vnd.ms-office.drawingml.diagramDrawing+xml"/></Types>',
    'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId4" Type="${R_NS}/diagramData" Target="diagrams/data1.xml"/><Relationship Id="rId5" Type="${R_NS}/diagramLayout" Target="diagrams/layout1.xml"/>`
      + `<Relationship Id="rId6" Type="${R_NS}/diagramQuickStyle" Target="diagrams/quickStyle1.xml"/><Relationship Id="rId7" Type="${R_NS}/diagramColors" Target="diagrams/colors1.xml"/>`
      + (withDrawing ? '<Relationship Id="rId8" Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing" Target="diagrams/drawing1.xml"/>' : '')
      + '</Relationships>',
    'word/diagrams/data1.xml': `<dgm:dataModel xmlns:dgm="${DGM}" xmlns:a="${A_NS}"><dgm:ptLst><dgm:pt modelId="{1}"><dgm:t><a:p><a:r><a:t>Plan</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst>`
      + '<dgm:extLst><a:ext uri="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:dataModelExt xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" relId="rId8" minVer="http://schemas.openxmlformats.org/drawingml/2006/diagram"/></a:ext></dgm:extLst></dgm:dataModel>',
    'word/diagrams/layout1.xml': `<dgm:layoutDef xmlns:dgm="${DGM}" uniqueId="urn:microsoft.com/office/officeart/2005/8/layout/process1"/>`,
    'word/diagrams/quickStyle1.xml': `<dgm:styleDef xmlns:dgm="${DGM}" uniqueId="urn:microsoft.com/office/officeart/2005/8/quickstyle/simple1"/>`,
    'word/diagrams/colors1.xml': `<dgm:colorsDef xmlns:dgm="${DGM}" uniqueId="urn:microsoft.com/office/officeart/2005/8/colors/accent1_2"/>`,
  };
  if (withDrawing) {
    files['word/diagrams/drawing1.xml'] = `<dsp:drawing xmlns:dgm="${DGM}" xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" xmlns:a="${A_NS}">`
      + `<dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>${shape(0, 'Plan')}${shape(2400000, 'Do')}</dsp:spTree></dsp:drawing>`;
  }
  const body = '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="4200000" cy="1300000"/><wp:docPr id="1" name="Diagram 1"/>'
    + `<a:graphic><a:graphicData uri="${DGM}"><dgm:relIds xmlns:dgm="${DGM}" r:dm="rId4" r:lo="rId5" r:qs="rId6" r:cs="rId7"/></a:graphicData></a:graphic>`
    + '</wp:inline></w:drawing></w:r></w:p>';
  return docxOf(body, { files });
}

describe('SmartArt', () => {
  it('opens as a group of its drawing\'s shapes and keeps the diagram for DOCX', async () => {
    const doc = importDocx(smartArtDocx()).content as N;
    const group = find(doc, 'frameGroup');
    expect(group.content.map(textOf)).toEqual(['Plan', 'Do']);
    expect(group.content[0].attrs.shapeKind).toBe('roundRect');
    expect(group.attrs.object?.kind).toBe('smartArt');
    expect(formatLosses(doc, 'odt')).toContain('smartArt');
    expect(formatLosses(doc, 'docx')).not.toContain('smartArt');

    // Every part goes back in with its relationship and content type, the drawing named from the data.
    const files = unzipSync(await buildDocx(doc, undefined, 'portrait', undefined, null, 'A4'));
    const rels = strFromU8(files['word/_rels/document.xml.rels']);
    const drawingRel = /Id="(rId\d+)"[^>]*diagramDrawing/.exec(rels)?.[1];
    expect(strFromU8(files['word/document.xml'])).toContain('dgm:relIds');
    expect(strFromU8(files['word/diagrams/data1.xml'])).toContain(`relId="${drawingRel}"`);
    expect(strFromU8(files['[Content_Types].xml'])).toContain('/word/diagrams/layout1.xml');
    const [docx, odt] = await roundTrips(doc);
    expect(find(docx, 'frameGroup').attrs.object?.kind).toBe('smartArt');
    expect(find(docx, 'frameGroup').content.map(textOf)).toEqual(['Plan', 'Do']);
    // ODF gets the shapes alone.
    expect(find(odt, 'frameGroup').content.map(textOf)).toEqual(['Plan', 'Do']);
    expect(find(odt, 'frameGroup').attrs.object ?? null).toBeNull();
  });

  it('writes the shapes instead once they were edited', async () => {
    const doc = importDocx(smartArtDocx()).content as N;
    find(find(doc, 'frameGroup'), 'text').text = 'Think';
    const files = unzipSync(await buildDocx(doc, undefined, 'portrait', undefined, null, 'A4'));
    expect(strFromU8(files['word/document.xml'])).not.toContain('dgm:relIds');
    const back = importDocx(await buildDocx(doc, undefined, 'portrait', undefined, null, 'A4')).content as N;
    expect(find(back, 'frameGroup').content.map(textOf)).toEqual(['Think', 'Do']);
    expect(find(back, 'frameGroup').attrs.object ?? null).toBeNull();
  });

  it('stays a diagram in a table of a text box, a header and a footnote', async () => {
    const t = (text: string) => ({ type: 'text', text }), p = (...content: N[]) => ({ type: 'paragraph', content }), doc = (...content: N[]) => ({ type: 'doc', content });
    const box = (...content: N[]) => ({ type: 'textBox', attrs: { width: 500, height: 200 }, content });
    const cell = (...content: N[]) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content }] }] });
    const art = () => structuredClone(find(importDocx(smartArtDocx()).content, 'frameGroup'));
    for (const [body, header] of [
      [doc(p(box(cell(p(art())), p())))],
      [doc(p(t('b'))), doc(p(t('h'), art()))],
      [doc(p(t('b'))), doc(p(t('h'), box(cell(p(art())), p())))],
      [doc(p(t('b'), { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }),
        { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [t('n '), art()] }] })],
    ] as [N, N?][]) {
      const back = importDocx(await buildDocx(body, undefined, 'portrait', header && { header, footer: null } as N)) as N;
      const group = find(back.content, 'frameGroup') ?? find(back.header, 'frameGroup');
      expect(group?.attrs.object?.kind).toBe('smartArt');
      expect(group.content.map(textOf)).toEqual(['Plan', 'Do']);
      expect(formatLosses(body, 'docx', undefined, [header])).toEqual([]);
      expect(formatLosses(body, 'odt', undefined, [header])).toEqual(['smartArt']);
    }
    // The file holds it in a box's own text too, where the import opens a group with boxes.
    const inBox = await buildDocx(doc(p(box(p(t('a'), art())))), undefined, 'portrait', undefined, null, 'A4');
    expect(strFromU8(unzipSync(inBox)['word/document.xml'])).toContain('dgm:relIds');
    expect(importDocx(inBox).warnings).toContain(en.importWarn.textBoxFlattened);
  });

  it('is a placeholder with a warning where the file saved no drawing', () => {
    const result = importDocx(smartArtDocx(false));
    expect(find(result.content, 'frameGroup')).toBeUndefined();
    expect(find(result.content, 'image')?.attrs.width).toBeGreaterThan(0);
    expect(result.warnings).toContain(en.importWarn.smartArtReplaced);
  });
});
