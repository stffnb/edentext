// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A file saved, opened and saved again says the same; the first save adds nothing of its own.
import { describe, expect, it } from 'vitest';
import { strFromU8 } from 'fflate';
import { docWith, openAndSave } from '../docxAudit';
import { docxOf } from '../docxFixture';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';

const style = (id: string, type: string, rPr: string) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${id}"/><w:rPr>${rPr}</w:rPr></w:style>`;
const styles = (lang = 'w:val="en-US" w:eastAsia="de-DE"') => `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/><w:sz w:val="22"/><w:lang ${lang}/></w:rPr></w:rPrDefault></w:docDefaults>`
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + style('Title', 'paragraph', '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>')
  + style('Loud', 'paragraph', '<w:b/><w:color w:val="C00000"/>') + style('Mark', 'character', '<w:em w:val="dot"/>');
const run = (t: string, rPr = '') => `<w:r><w:rPr>${rPr}</w:rPr><w:t>${t}</w:t></w:r>`;
const p = (pPr: string, inner: string) => `<w:p><w:pPr>${pPr}</w:pPr>${inner}</w:p>`;

async function saves(block: string, css = styles()) {
  const d = docWith(block, { styles: css });
  const one = await openAndSave(docxOf(d.body, d.parts));
  const two = await openAndSave(one.bytes);
  const xml = (s: typeof one, part = 'document') => strFromU8(s.files[`word/${part}.xml`]);
  return { one: xml(one), two: xml(two), css: [xml(one, 'styles'), xml(two, 'styles')] };
}
const runOf = (xml: string, t: string) => (xml.match(/<w:r>.*?<\/w:r>/gs) ?? []).find((r) => r.includes(`>${t}<`)) ?? '';
const runsOf = (n: any): any[] => (n.type === 'text' ? [n] : (n.content ?? []).flatMap(runsOf));

describe('a DOCX saved twice', () => {
  it('leaves a theme font to the style', async () => {
    const { one, two } = await saves(p('<w:pStyle w:val="Title"/>', run('T')) + p('', run('B')));
    expect(one).not.toContain('<w:rFonts');
    expect(two).toBe(one);
  });
  it("keeps a run's language where the asian slot names a western one", async () => {
    const { one, two } = await saves(p('', run('X', '<w:lang w:val="fr-FR" w:eastAsia="es-ES"/>') + run('Y')));
    for (const x of [one, two]) expect(x).toContain('w:val="fr-FR"');
    expect(one + two).not.toContain('es-ES');
  });
  it.each(['sv-SE', 'en-AU', 'pt_BR'])('keeps the document language %s', async (tag) => {
    for (const css of (await saves(p('', run('X')), styles(`w:val="${tag}"`))).css) expect(css).toContain(`<w:lang w:val="${tag.replace('_', '-')}"`);
  });
  it("keeps a picture paragraph's mark size", async () => {
    const { one, two } = await saves(p('<w:rPr><w:sz w:val="16"/></w:rPr>', picture));
    for (const x of [one, two]) expect(x).toMatch(/<w:pPr>(?:(?!<\/w:pPr>).)*<w:sz w:val="16"\/>/s);
  });
  it.each(['', 'cell', 'cell with a floating picture'])("keeps the size a picture's line has from its style %s", async (where) => {
    const css = styles() + style('Small', 'paragraph', '<w:sz w:val="16"/>'), block = p('<w:pStyle w:val="Small"/>', (where.includes('floating') ? floating : '') + picture);
    const d = docWith(where ? `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${block}</w:tc></w:tr></w:tbl>` : block, { styles: css });
    const bytes = docxOf(d.body, d.parts), one = await openAndSave(bytes);
    const line = (n: any): any => (n.content?.some((c: any) => c.type === 'image') ? n : (n.content ?? []).map(line).find(Boolean));
    const look = (b: Uint8Array) => { const { fontSize, styleName, markRun } = line(importDocx(b).content).attrs ?? {}; return { fontSize, styleName, markRun }; };
    expect(look(one.bytes)).toEqual(look(bytes));
    if (where) expect(look(bytes).fontSize).toBe('8pt');
  });
  it("keeps a picture's size to the EMU", async () => {
    const { one, two } = await saves(p('', picture.replace('cx="360000" cy="360000"', 'cx="819150" cy="273050"')));
    for (const x of [one, two]) expect(x.match(/<wp:extent [^>]*>/)?.[0]).toMatch(/cx="81915\d" cy="2730\d\d"/);
  });
  it('keeps the paragraph style under a character style in a cell', async () => {
    const { one, two } = await saves('<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>'
      + `${p('<w:pStyle w:val="Loud"/>', run('A') + run('M', '<w:rStyle w:val="Mark"/>'))}</w:tc></w:tr></w:tbl>`);
    for (const x of [one, two]) { expect(runOf(x, 'M')).toContain('<w:b/>'); expect(runOf(x, 'M')).toContain('C00000'); }
  });
  it.each(['', 'cell'])("keeps a character style's size and font over the block's %s", async (where) => {
    const css = styles() + style('Big', 'character', '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="40"/>') + style('Quiet', 'paragraph', '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="32"/>');
    const big = (t: string) => run(t, '<w:rStyle w:val="Big"/>');
    const body = p('<w:pStyle w:val="Quiet"/>', big('M') + run('A')) + p('<w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="16"/></w:rPr>', run('B') + run('C', '<w:sz w:val="18"/>') + big('N') + '<w:r><w:br/></w:r>');
    const d = docWith(where ? `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${body}</w:tc></w:tr></w:tbl>` : body, { styles: css });
    const bytes = docxOf(d.body, d.parts), docx = await openAndSave(bytes), odt = await openAndSave(bytes, 'odt');
    for (const doc of [importDocx(bytes), importDocx(docx.bytes), importOdt(odt.bytes)]) {
      const runs = runsOf(doc.content).map((r) => r.marks ?? []).filter((m) => m.some((x: any) => x.attrs?.name === 'Big'));
      expect(runs).toHaveLength(2);
      for (const m of runs) expect(m.map((x: any) => x.type)).toEqual(['charStyle']);
    }
  });
  it('keeps the lines of a description', async () => {
    const alt = 'First line\n\nThird & last', raw = 'First line&#10;&#10;Third &amp; last';
    const box = `<w:r><w:drawing><wp:inline><wp:extent cx="900000" cy="360000"/><wp:docPr id="2" name="b" descr="${raw}"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${p('', run('in'))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    const d = docWith(p('', picture.replace('name="i"/>', `name="i" descr="${raw}"/>`)) + p('', box)
      + `<w:tbl><w:tblPr><w:tblDescription w:val="${raw}"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${p('', run('c'))}</w:tc></w:tr></w:tbl>`, { styles: styles() });
    const bytes = docxOf(d.body, d.parts), alts = (n: any): string[] => [n.attrs?.alt, n.attrs?.altText, ...(n.content ?? []).flatMap(alts)].filter(Boolean);
    for (const doc of [importDocx(bytes), importDocx((await openAndSave(bytes)).bytes), importOdt((await openAndSave(bytes, 'odt')).bytes)]) expect(alts(doc.content)).toEqual([alt, alt, alt]);
  });
  it('keeps the fill and outline of a box in a header nobody opened', async () => {
    const box = floating.replace(/<a:graphic [^]*<\/a:graphic>/, `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/><wps:spPr>PR</wps:spPr><wps:txbx><w:txbxContent>${p('', run('IN'))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic>`);
    const solid = (c: string) => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`, none = '<a:noFill/>';
    const looks = [[solid('FFFFFF'), solid('000000')], [solid('FFFFFF'), none], [none, solid('000000')], [solid('FFCC00'), solid('C00000')], [none, none]];
    const header = looks.map(([fill, line]) => p('', box.replace('PR', () => `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}<a:ln w="12700">${line}</a:ln>`))).join('');
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const d = docWith(p('', run('B')), { styles: styles(), sect: '<w:headerReference w:type="default" r:id="rIdH"/>', rels: [['rIdH', 'header', 'header1.xml']], files: { 'word/header1.xml': `<w:hdr ${ns}>${header}</w:hdr>` } });
    const bytes = docxOf(d.body, d.parts);
    const colours = (n: any): any[] => [...(n.type === 'textBox' ? [[n.attrs.fillColor, n.attrs.strokeColor]] : []), ...(n.content ?? []).flatMap(colours)];
    const was = colours(importDocx(bytes).header);
    expect(was).toHaveLength(looks.length);
    for (const r of [importDocx((await openAndSave(bytes)).bytes), importOdt((await openAndSave(bytes, 'odt')).bytes)]) expect(colours(r.header)).toEqual(was);
  });
  it('keeps upright and level lines straight, alone and in a group', async () => {
    const wsp = (cx: number, cy: number) => `<wps:wsp><wps:cNvPr id="7" name="l"/><wps:cNvCnPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>`;
    const drawing = (cx: number, cy: number, uri: string, inner: string) => p('', floating.replace('cx="360000" cy="360000"', `cx="${cx}" cy="${cy}"`)
      .replace(/<a:graphic [^]*<\/a:graphic>/, `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessing${uri}">${inner}</a:graphicData></a:graphic>`));
    const line = (cx: number, cy: number) => drawing(cx, cy, 'Shape', wsp(cx, cy));
    const group = (cx: number, cy: number) => drawing(cx, cy, 'Group', `<wpg:wgp xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/><a:chOff x="0" y="0"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm></wpg:grpSpPr>${wsp(cx, cy)}${wsp(cx, cy)}</wpg:wgp>`);
    const vml = p('', '<w:r><w:pict><v:line from="10pt,10pt" to="10pt,64pt" style="position:absolute"/></w:pict></w:r>');
    const d = docWith([line(0, 720000), line(720000, 0), group(0, 720000), group(720000, 0), vml].join(''), { styles: styles() }), bytes = docxOf(d.body, d.parts);
    const sizes = (n: any): string[] => [...(/^(textBox|frameGroup)$/.test(n.type) ? [`${n.type} ${n.attrs.width ?? 'default'}x${Math.round(n.attrs.height ?? 0)}`] : []), ...(n.content ?? []).flatMap(sizes)].map((t) => t.replace(/\.\d+/, ''));
    const was = sizes(importDocx(bytes).content);
    expect(was).toEqual(['textBox 0x76', 'textBox 75x0', ...['0x76', '75x0'].flatMap((s) => [`frameGroup ${s}`, `textBox ${s}`, `textBox ${s}`]), 'textBox 0x72']);
    for (const doc of [importDocx((await openAndSave(bytes)).bytes), importOdt((await openAndSave(bytes, 'odt')).bytes)]) expect(sizes(doc.content)).toEqual(was);
  });
  it.each(['bullet', 'lowerLetter'])('counts a split list on where its %s sub-lists look different', async (format) => {
    const level = (l: number, fmt: string, text: string) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (l + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
    const numbering = `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${level(0, 'decimal', '%1.')}${level(1, format, format === 'bullet' ? 'o' : '%2.')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
    const li = (t: string, l = 1, rPr = '<w:b/>') => p(`<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="1"/></w:numPr>`, run(t, rPr)), gap = p('', run('gap'));
    const bytes = docxOf([li('A', 1, ''), gap, li('B'), li('C'), gap, li('D'), gap, li('E', 0), li('F', 1, ''), li('G'), gap, li('H'), gap, li('I', 1, '')].join(''), { numbering });
    const lists = (n: any): any => (n.type === 'text' ? n.text : [n.attrs?.start ?? null, !!n.attrs?.continueNumbering, ...(n.content ?? []).map(lists)]);
    const was = lists(importDocx(bytes).content), docx = await openAndSave(bytes);
    for (const doc of [importDocx(docx.bytes), importDocx((await openAndSave(docx.bytes)).bytes), importOdt((await openAndSave(bytes, 'odt')).bytes)]) expect(lists(doc.content)).toEqual(was);
  });
  it('keeps a box\'s text as far from the inner side of its stroke as the file says', async () => {
    const box = (prst: string, pt: number, inset: number) => p('', `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="1800000" cy="720000"/><wp:docPr id="1" name="b"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1800000" cy="720000"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${pt ? `<a:ln w="${pt * 12700}"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>'}</wps:spPr><wps:txbx><w:txbxContent>${p('', run('in'))}</w:txbxContent></wps:txbx><wps:bodyPr lIns="${inset}" tIns="${inset}" rIns="${inset}" bIns="${inset * 2}"/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
    const cases = ['rect', 'roundRect', 'ellipse', 'diamond'].flatMap((prst) => [[prst, 0, 108000], [prst, 1, 108000], [prst, 6, 108000], [prst, 6, 36000]] as const);
    const d = docWith(cases.map((c) => box(...c)).join(''), { styles: styles() }), bytes = docxOf(d.body, d.parts);
    const boxes = (n: any): any[] => (n.type === 'textBox' ? [n.attrs] : (n.content ?? []).flatMap(boxes));
    const insets = (xml: string) => (xml.match(/<wps:bodyPr[^>]*>/g) ?? []).map((t) => ['lIns', 'tIns', 'rIns', 'bIns'].map((k) => Math.round(Number(new RegExp(`${k}="(\\d+)"`).exec(t)![1]) / 720)));
    const opened = boxes(importDocx(bytes).content);
    cases.forEach(([prst, pt, inset], i) => {
      const half = prst === 'diamond' ? 0 : (pt * 2.54) / 144;
      expect(opened[i].paddingCm ?? 0.15, `${prst} ${pt}`).toBeCloseTo(Math.max(0, inset / 360000 - half), 2);
    });
    const { files } = await openAndSave(bytes);
    expect(insets(strFromU8(files['word/document.xml']))).toEqual(insets(d.body));
    const kept = (n: any) => boxes(n).map((a) => [a.paddingCm ?? 0.15, a.paddingBottomCm ?? null]);
    expect(kept(importOdt((await openAndSave(bytes, 'odt')).bytes).content)).toEqual(kept(importDocx(bytes).content));
  });
  it('keeps a zone further from the paper\'s edge than the margin, section by section', async () => {
    const part = (tag: string, t: string) => `<?xml version="1.0"?><w:${tag} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${p('', t && run(t))}</w:${tag}>`;
    const sect = (refs: [string, string][], header: number, footer: number, margin: number) => refs.map(([zone, id]) => `<w:${zone}Reference xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" w:type="default" r:id="${id}"/>`).join('')
      + `<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${margin}" w:right="1134" w:bottom="${margin}" w:left="1134" w:header="${header}" w:footer="${footer}" w:gutter="0"/>`;
    // The first section's header is blank: there the distance stays inside the margin.
    const d = docWith(p(`<w:sectPr>${sect([['header', 'rHB'], ['footer', 'rF']], 1701, 1417, 567)}</w:sectPr>`, run('one')), {
      styles: styles(), sect: sect([['header', 'rH'], ['footer', 'rF']], 1984, 850, 1134),
      rels: [['rHB', 'header', 'header1.xml'], ['rH', 'header', 'header2.xml'], ['rF', 'footer', 'footer1.xml']],
      files: { 'word/header1.xml': part('hdr', ''), 'word/header2.xml': part('hdr', 'Top'), 'word/footer1.xml': part('ftr', 'Foot') },
    });
    const bytes = docxOf(d.body, d.parts), docx = await openAndSave(bytes);
    const pages = (strFromU8(docx.files['word/document.xml']).match(/<w:pgMar [^>]*>/g) ?? []).map((m) => ['header', 'footer', 'top', 'bottom'].map((k) => Number(new RegExp(`w:${k}="(\\d+)"`).exec(m)![1])));
    [[567, 1417, 567, 567], [1984, 850, 1134, 1134]].forEach((want, i) => want.forEach((tw, k) => expect(Math.abs(pages[i][k] - tw), `${i} ${k}: ${pages[i][k]}`).toBeLessThan(4)));
    for (const to of ['docx', 'odt'] as const) {
      const r = (to === 'odt' ? importOdt : importDocx)((await openAndSave((await openAndSave(bytes, to)).bytes, to)).bytes);
      const own = r.hfSections[1].distances;
      expect([r.footerDistanceCm, own?.header ?? r.headerDistanceCm, own?.footer ?? r.footerDistanceCm].map((v) => Math.round(v! * 10) / 10), to).toEqual([2.5, 3.5, 1.5]);
    }
  });
});

/** An in-line picture. */
const blip = '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="i"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdI"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic>';
const picture = `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="360000" cy="360000"/><wp:docPr id="1" name="i"/>${blip}</wp:inline></w:drawing></w:r>`;
const floating = picture.replace('<wp:inline ', '<wp:anchor behindDoc="0" ').replace('</wp:inline>', '</wp:anchor>')
  .replace('<wp:extent', '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent')
  .replace('<wp:docPr', '<wp:wrapNone/><wp:docPr');
