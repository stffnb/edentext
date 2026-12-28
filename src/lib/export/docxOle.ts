// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A kept embedded object (utils/embeddedObject.ts, kind 'ole') in WordprocessingML: a
// w:object with its picture as a VML shape and the o:OLEObject naming it. Every word
// processor reads this form; only VML ties an object to its picture there.
import { writeOleObject, type EmbeddedObject } from '../utils/embeddedObject';

const NS = 'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
const SHAPE_TYPE = '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f">'
  + '<v:stroke joinstyle="miter"/><v:formulas><v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/><v:f eqn="sum 0 0 @1"/><v:f eqn="prod @2 1 2"/>'
  + '<v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/><v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/><v:f eqn="prod @7 21600 pixelWidth"/>'
  + '<v:f eqn="sum @8 21600 0"/><v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/></v:formulas>'
  + '<v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>';
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pt = (emu: number) => Math.round(emu / 127) / 100;

const FROM_H: Record<string, string> = { margin: 'margin', page: 'page', column: 'text', character: 'char', leftMargin: 'left-margin-area', rightMargin: 'right-margin-area' };
const FROM_V: Record<string, string> = { margin: 'margin', page: 'page', paragraph: 'text', line: 'line', topMargin: 'top-margin-area', bottomMargin: 'bottom-margin-area' };
const MODES: [RegExp, string][] = [[/<a:grayscl\b/, ' grayscale="t"'], [/<a:biLevel\b/, ' grayscale="t" bilevel="t"'], [/<a:lum\b[^>]*bright="70000"/, ' gain="19661f" blacklevel="22938f"']];

// The w:drawing of a picture as VML: its style, the wrap beside it and the picture's own attributes.
function vmlPicture(d: string): { style: string; wrap: string; image: string; shape: string } {
  const attr = (tag: string, name: string) => new RegExp(`<${tag}\\b[^>]*?\\s${name}="([^"]*)"`).exec(d)?.[1] ?? null;
  const num = (tag: string, name: string) => Number(attr(tag, name)) || 0;
  const css: string[] = [];
  let wrap = '';
  const [w, h] = [num('wp:extent', 'cx'), num('wp:extent', 'cy')];
  if (d.includes('<wp:anchor')) {
    const pos = (axis: 'H' | 'V') => {
      const m = new RegExp(`<wp:position${axis}\\b[^>]*relativeFrom="(\\w+)"[^>]*>\\s*(?:<wp:align>(\\w+)|<wp:posOffset>(-?\\d+))`).exec(d);
      return { from: m?.[1] ?? '', align: m?.[2] ?? null, off: pt(Number(m?.[3]) || 0) };
    };
    const [x, y] = [pos('H'), pos('V')];
    const behind = attr('wp:anchor', 'behindDoc') === '1';
    const z = Math.min(251658240, Math.max(1, num('wp:anchor', 'relativeHeight') - 251658240));
    css.push('position:absolute', `margin-left:${x.off}pt`, `margin-top:${y.off}pt`, `width:${pt(w)}pt`, `height:${pt(h)}pt`,
      `z-index:${behind ? z - 251658241 : 251658240 + z}`);
    for (const [side, key] of [['L', 'left'], ['T', 'top'], ['R', 'right'], ['B', 'bottom']]) css.push(`mso-wrap-distance-${key}:${pt(num('wp:anchor', `dist${side}`))}pt`);
    css.push(`mso-position-horizontal:${x.align ?? 'absolute'}`, `mso-position-horizontal-relative:${FROM_H[x.from] ?? 'text'}`,
      `mso-position-vertical:${y.align ?? 'absolute'}`, `mso-position-vertical-relative:${FROM_V[y.from] ?? 'text'}`);
    const side = /<wp:wrap(?:Square|Tight|Through)\b[^>]*wrapText="(\w+)"/.exec(d)?.[1];
    if (side) wrap = `<w10:wrap xmlns:w10="urn:schemas-microsoft-com:office:word" type="square"${side === 'bothSides' ? '' : ` side="${side}"`}/>`;
    else if (d.includes('<wp:wrapTopAndBottom')) wrap = '<w10:wrap xmlns:w10="urn:schemas-microsoft-com:office:word" type="topAndBottom"/>';
  } else css.push(`width:${pt(w)}pt`, `height:${pt(h)}pt`);
  const rot = num('a:xfrm', 'rot') / 60000;
  if (rot) css.push(`rotation:${Math.round(rot * 100) / 100}`);
  const flip = ['H', 'V'].filter((a) => /^(1|true)$/.test(attr('a:xfrm', `flip${a}`) ?? '')).map((a) => (a === 'H' ? 'x' : 'y')).join(' ');
  if (flip) css.push(`flip:${flip}`);
  const crop = [['l', 'left'], ['t', 'top'], ['r', 'right'], ['b', 'bottom']]
    .map(([a, name]) => [name, Math.round((num('a:srcRect', a) / 100000) * 65536)] as const).filter(([, v]) => v > 0)
    .map(([name, v]) => ` crop${name}="${v}f"`).join('');
  const alt = attr('wp:docPr', 'descr');
  return { style: css.join(';'), wrap, image: crop + (MODES.find(([re]) => re.test(d))?.[1] ?? ''),
    shape: (alt ? ` alt="${alt}"` : '') + (/<wp:anchor\b[^>]*layoutInCell="(?:0|false)"/.test(d) ? ' o:allowincell="f"' : '') };
}

/** `xml` with each w:drawing whose name holds `mark`, an index into `objects` and `mark`
 *  turned into that object; its part goes into `files`, its relationship into `rels`. */
export function applyOleObjects(files: Record<string, Uint8Array>, xml: string, rels: string, objects: EmbeddedObject[], mark: string): { xml: string; rels: string } {
  let next = Math.max(0, ...Array.from(rels.matchAll(/Id="rId(\d+)"/g), (m) => Number(m[1])));
  let typed = xml.includes('id="_x0000_t75"');
  const named = new RegExp(`${mark}(\\d+)${mark}`), all = new RegExp(`${mark}\\d+${mark}`, 'g'), end = '</w:drawing>';
  for (let m = named.exec(xml); m; m = named.exec(xml)) {
    // The picture's own drawing: a text box's, open around it, starts further up.
    const from = xml.lastIndexOf('<w:drawing>', m.index), to = xml.indexOf(end, m.index) + end.length;
    const drawing = from < 0 || to < end.length ? '' : xml.slice(from, to).replace(all, '');
    const obj = objects[Number(m[1])];
    const image = /<a:blip\b[^>]*?\br:embed="([^"]+)"/.exec(drawing)?.[1];
    if (!drawing) { xml = xml.replace(all, ''); break; }
    if (!obj?.ole || !image) { xml = xml.slice(0, from) + drawing + xml.slice(to); continue; }
    const rel = writeOleObject(files, obj);
    const rid = `rId${++next}`;
    rels = rels.replace('</Relationships>', () => `<Relationship Id="${rid}" Type="${rel.type}" Target="${escape(rel.target)}"${rel.external ? ' TargetMode="External"' : ''}/></Relationships>`);
    const { ole } = obj;
    const p = vmlPicture(drawing);
    // One number per object of the whole package, clear of the ids the other VML here uses.
    const n = Number(m[1]) + 1;
    const id = `_x0000_${drawing.includes('<wp:anchor') ? 's' : 'i'}${5000 + n}`;
    const link = /<a:hlinkClick\b[^>]*?\br:id="([^"]+)"/.exec(drawing)?.[1];
    const href = link && new RegExp(`<Relationship\\b[^>]*\\bId="${link}"[^>]*>`).exec(rels)?.[0].match(/\bTarget="([^"]*)"/)?.[1];
    const object = `<w:object ${NS}${ole.orig ? ` w:dxaOrig="${ole.orig[0]}" w:dyaOrig="${ole.orig[1]}"` : ''}>${typed ? '' : SHAPE_TYPE}`
      + `<v:shape id="${id}" type="#_x0000_t75" style="${p.style}"${p.shape}${href ? ` href="${href}"` : ''} o:ole="">`
      + `<v:imagedata xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${image}"${p.image} o:title=""/>${p.wrap}</v:shape>`
      + `<o:OLEObject Type="${ole.link ? 'Link' : 'Embed'}"${ole.progId ? ` ProgID="${escape(ole.progId)}"` : ''} ShapeID="${id}" DrawAspect="${ole.icon ? 'Icon' : 'Content'}"`
      + ` ObjectID="_${1700000000 + n}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${rid}"`
      + (ole.link ? ` UpdateMode="${ole.link.always ? 'Always' : 'OnCall'}"><o:LinkType>EnhancedMetaFile</o:LinkType><o:LockedField>false</o:LockedField>`
        + `${ole.link.codes ? `<o:FieldCodes>${escape(ole.link.codes)}</o:FieldCodes>` : ''}</o:OLEObject>` : '/>') + '</w:object>';
    typed = true;
    xml = xml.slice(0, from) + object + xml.slice(to);
  }
  return { xml, rels };
}
