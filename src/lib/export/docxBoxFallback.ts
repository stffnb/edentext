// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// LibreOffice (26.8, probed) lays out nothing behind a table whose next paragraph has a
// DrawingML box with text in its first line. A VML box there it draws, so that box goes out
// as Word writes every one, with a VML copy as the fallback.

// Word knows both namespaces; LibreOffice knows no pair and takes the fallback.
const OPEN = '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
  + '<mc:Choice Requires="wps wp14" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing">';
const TOKEN = /<w:br\b|<\/w:p>|<w:drawing>/g;
const DRAWING = /<(\/?)w:drawing>/g;
const TAG: Record<string, string> = { ellipse: 'oval', roundRect: 'roundrect' };

const pt = (emu: string | undefined) => Math.round(Number(emu ?? 0) / 127) / 100;

// A box in the copy is its own VML one alone: LibreOffice does not end on a choice in there.
function copyOf(content: string): string {
  for (let from = content.lastIndexOf(OPEN); from >= 0; from = content.lastIndexOf(OPEN)) {
    const vml = content.indexOf('<mc:Fallback>', from), to = content.indexOf('</mc:Fallback></mc:AlternateContent>', vml);
    content = content.slice(0, from) + content.slice(vml + 13, to) + content.slice(to + 36);
  }
  return content;
}

function vmlBox(drawing: string): string {
  const at = drawing.indexOf('<w:txbxContent>'), until = drawing.lastIndexOf('</w:txbxContent>');
  const look = drawing.slice(0, at) + drawing.slice(until), shape = /<wps:spPr>[\s\S]*?<\/wps:spPr>/.exec(look)?.[0] ?? '';
  const attr = (tag: string, name: string) => new RegExp(`<${tag}\\b[^>]*? ${name}="([^"]*)"`).exec(look)?.[1];
  const line = /<a:ln\b[^>]*>[\s\S]*?<\/a:ln>/.exec(shape)?.[0] ?? '';
  const color = (xml: string) => /<a:srgbClr\b[^>]*? val="([\dA-Fa-f]{6})"/.exec(xml)?.[1];
  const fill = color(shape.replace(line, '')), stroke = color(line), rot = Number(attr('a:xfrm', 'rot') ?? 0) / 60000;
  const tag = TAG[attr('a:prstGeom', 'prst') ?? ''] ?? 'rect', vert = attr('wps:bodyPr', 'vert');
  const anchor = { ctr: 'middle', b: 'bottom' }[attr('wps:bodyPr', 'anchor') ?? ''];
  const flow = vert === 'vert' ? 'layout-flow:vertical' : vert === 'vert270' ? 'layout-flow:vertical;mso-layout-flow-alt:bottom-to-top' : '';
  const box = [flow, look.includes('<a:spAutoFit/>') ? 'mso-fit-shape-to-text:t' : ''].filter(Boolean).join(';');
  return `<w:pict><v:${tag} xmlns:v="urn:schemas-microsoft-com:vml" style="width:${pt(attr('wp:extent', 'cx'))}pt;height:${pt(attr('wp:extent', 'cy'))}pt`
    + `;mso-wrap-distance-left:0;mso-wrap-distance-right:0;mso-position-horizontal-relative:char;mso-position-vertical-relative:line${anchor ? `;v-text-anchor:${anchor}` : ''}${rot ? `;rotation:${rot}` : ''}"`
    + ` ${fill ? `fillcolor="#${fill}"` : 'filled="f"'} ${stroke ? `strokecolor="#${stroke}" strokeweight="${pt(/ w="(\d+)"/.exec(line)?.[1] ?? '9525')}pt"` : 'stroked="f"'}>`
    + `<v:textbox${box ? ` style="${box}"` : ''} inset="${['lIns', 'tIns', 'rIns', 'bIns'].map((n) => `${pt(attr('wps:bodyPr', n))}pt`).join()}">${copyOf(drawing.slice(at, until))}</w:txbxContent></v:textbox></v:${tag}></w:pict>`;
}

/** A part with the fallback for each box with text in the line right behind a table. */
export function boxesAfterTables(xml: string): string {
  // From the last table on, so one in a box is done before its box is copied.
  for (let table = xml.lastIndexOf('</w:tbl>'); table >= 0; table = table ? xml.lastIndexOf('</w:tbl>', table - 1) : -1) {
    const start = /^<\/w:tbl>(?:<w:[\w]+ [^>]*\/>)*<w:p[ >]/.exec(xml.slice(table, table + 2000));
    if (!start) continue;
    TOKEN.lastIndex = table + start[0].length;
    for (let t = TOKEN.exec(xml); t?.[0] === '<w:drawing>'; t = TOKEN.exec(xml)) {
      let depth = 1, end = t.index;
      DRAWING.lastIndex = TOKEN.lastIndex;
      for (let d = DRAWING.exec(xml); d && depth; d = depth ? DRAWING.exec(xml) : null) { depth += d[1] ? -1 : 1; end = DRAWING.lastIndex; }
      let drawing = xml.slice(t.index, end);
      if (/^<w:drawing><wp:inline\b(?:(?!<w:txbxContent>|<wpg:)[\s\S])*<w:txbxContent>/.test(drawing)) {
        drawing = `${OPEN}${drawing}</mc:Choice><mc:Fallback>${vmlBox(drawing)}</mc:Fallback></mc:AlternateContent>`;
        xml = xml.slice(0, t.index) + drawing + xml.slice(end);
      }
      TOKEN.lastIndex = t.index + drawing.length;
    }
  }
  return xml;
}
