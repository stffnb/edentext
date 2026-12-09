// One minimal hand-written DOCX per legacy feature the importer reads without a corpus file:
// VML drawings, WMF pictures and object previews, legacy form fields, document protection
// and compatibility switches. Each survives DOCX and ODT saves, and damage never throws.
import { describe, it, expect, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { convertUnsupportedImages } from '../../src/lib/import/imageFormats';
import { docxOf } from '../docxFixture';
import en from '../../src/lib/i18n/locales/en';

type N = any;

// jsdom has no canvas: a 1×1 PNG stands in for the drawing a DOCX save makes of an SVG.
vi.mock('../../src/lib/import/imageFormats', async (orig) => ({
  ...(await orig<object>()),
  svgToPngDataUrl: async () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=',
}));

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (...r: [string, string, string][]) => '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + r.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('') + '</Relationships>';
const P = (inner: string) => `<w:p><w:r><w:t xml:space="preserve">before </w:t></w:r>${inner}<w:r><w:t xml:space="preserve"> after</w:t></w:r></w:p>`;

// A 2in × 1in WMF (1440 units an inch) whose one record draws the text "x=", then EOF.
const w16 = (...ws: number[]) => ws.flatMap((v) => [v & 0xff, (v >> 8) & 0xff]);
const WMF = new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, ...w16(0, 0, 0, 2880, 1440, 1440, 0, 0, 0), ...w16(1, 9, 0x300, 0, 0, 0, 0, 0, 0),
  ...w16(7, 0, 0x0521, 2, 0x3d78, 20, 10), ...w16(3, 0, 0)]);

const pos = 'position:absolute;z-index:1;mso-position-horizontal-relative:text;mso-position-vertical-relative:text';
const vml = P(`<w:r><w:pict><v:line style="${pos}" from="0,0" to="72pt,36pt" strokecolor="red" strokeweight="2pt"><v:stroke endarrow="block"/></v:line></w:pict></w:r>`
  + `<w:r><w:pict><v:polyline style="${pos}" points="0,0,72pt,36pt,144pt,0" filled="f"/></w:pict></w:r>`
  + `<w:r><w:pict><v:curve style="${pos}" from="0,0" control1="36pt,72pt" control2="108pt,72pt" to="144pt,0" filled="f"/></w:pict></w:r>`);

const drawing = '<w:r><w:drawing><wp:inline><wp:extent cx="1828800" cy="914400"/><wp:docPr id="1" name="Picture 1"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
  + '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdWmf"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
  + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
const object = '<w:r><w:object w:dxaOrig="2880" w:dyaOrig="1440"><v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75"/>'
  + '<v:shape id="_x0000_i1025" type="#_x0000_t75" style="width:144pt;height:72pt" o:ole=""><v:imagedata r:id="rIdWmf" o:title=""/></v:shape>'
  + '<o:OLEObject Type="Embed" ProgID="Equation.3" ShapeID="_x0000_i1025" DrawAspect="Content" ObjectID="_1" r:id="rIdOle"/></w:object></w:r>';
const wmfFiles = {
  'word/_rels/document.xml.rels': rels(['rIdWmf', 'image', 'media/image1.wmf'], ['rIdOle', 'oleObject', 'embeddings/oleObject1.bin']),
  'word/media/image1.wmf': WMF,
  'word/embeddings/oleObject1.bin': new Uint8Array(16),
};

const field = (name: string, instr: string, data: string, result: string | null) =>
  `<w:bookmarkStart w:id="${name.length}" w:name="${name}"/><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="${name}"/><w:enabled/>${data}</w:ffData></w:fldChar></w:r>`
  + `<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>`
  + (result === null ? '' : `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}`)
  + `<w:r><w:fldChar w:fldCharType="end"/></w:r><w:bookmarkEnd w:id="${name.length}"/>`;
const forms = P(field('Box', 'FORMCHECKBOX', '<w:checkBox><w:sizeAuto/><w:default w:val="1"/></w:checkBox>', null)
  + field('List', 'FORMDROPDOWN', '<w:ddList><w:result w:val="1"/><w:listEntry w:val="a"/><w:listEntry w:val="b"/></w:ddList>', '')
  + field('Name', 'FORMTEXT', '<w:textInput><w:maxLength w:val="8"/></w:textInput>', '<w:r><w:t>typed</w:t></w:r>'));

const hash = ' w:cryptProviderType="rsaAES" w:cryptAlgorithmClass="hash" w:cryptAlgorithmType="typeAny" w:cryptAlgorithmSid="14" w:cryptSpinCount="100000" w:hash="abc+/=" w:salt="xyz="';
const protect = (edit: string, withHash: boolean) => `<w:documentProtection w:edit="${edit}" w:enforcement="1"${withHash ? hash : ''}/>`;
const compat = '<w:compat><w:ulTrailSpace/><w:doNotExpandShiftReturn/><w:spaceForUL/><w:adjustLineHeightInTable/>'
  + '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="11"/></w:compat>';

const text = P('<w:r><w:t>x</w:t></w:r>');
const samples: [string, string, Record<string, string | Uint8Array>?, string?][] = [
  ['VML line, polyline and curve', vml],
  ['WMF picture and object preview', `${P(drawing)}${P(object)}`, wmfFiles],
  ['legacy form fields', forms],
  ...(['readOnly', 'comments', 'forms'] as const).flatMap((edit) => [true, false].map((h) =>
    [`${edit} protection ${h ? 'with' : 'without'} a hash`, text, undefined, protect(edit, h)] as [string, string, undefined, string])),
  ['compatibility switches', text, undefined, compat],
];

// The parts of a result these features live in: drawings, pictures, controls and settings.
function features(r: N): unknown {
  const out: unknown[] = [];
  const r1 = (v: unknown) => (typeof v === 'number' ? Math.round(v) : v ?? null);
  (function walk(n: N) {
    const a = n.attrs ?? {};
    if (n.type === 'textBox') out.push(['shape', a.shapeKind ?? a.shapePath ?? 'box', r1(a.width), r1(a.height), a.strokeColor ?? null]);
    else if (n.type === 'image') out.push(['image', /^data:image\//.test(a.src), r1(a.width), r1(a.height)]);
    else if (n.type === 'contentControl') out.push(['control', a.kind, a.tag ?? null, !!a.checked, a.text ?? '', (a.items ?? []).length]);
    for (const c of n.content ?? []) walk(c);
  })(r.content);
  const e = r.editRestriction;
  return { out, restriction: e ? [e.mode, !!e.word] : null, carried: r.docxProtection ?? null, compat: r.docxCompat ?? [], justify: r.justifyBeforeBreak };
}

// The editor's own save of an opened file: its settings go back with its tree.
const save = (r: N, build: typeof buildDocx | typeof buildOdt) => (build as N)(r.content, r.margins ?? undefined, r.orientation, undefined, undefined, r.format ?? undefined,
  ...Array(16).fill(undefined), r.recordLock, r.justifyShrink, r.justifyBeforeBreak, r.docxCompat ?? [], r.docxProtection ?? null, r.editRestriction ?? null);

const open = async (bytes: Uint8Array) => importDocx(bytes, await convertUnsupportedImages(bytes)) as N;

describe.each(samples)('the %s sample', (_, body, files, settings) => {
  const bytes = docxOf(body, { files, settings });

  it('imports what it holds, and a DOCX save keeps it', async () => {
    const first = await open(bytes);
    const want = features(first) as N;
    expect(want.out.length + (want.restriction ? 1 : 0) + want.compat.length).toBeGreaterThan(0);
    const again = await open(await save(first, buildDocx));
    expect(features(again)).toEqual(want);
    expect(features(await open(await save(again, buildDocx)))).toEqual(want);
  });

  // ODF has no compatibility switches; they live on in the DOCX the next save writes.
  it('keeps its drawings, controls and protection through ODT', async () => {
    const first = await open(bytes);
    const { out, restriction } = features(first) as N;
    const back = features(importOdt(await save(first, buildOdt))) as N;
    expect([back.out, back.restriction]).toEqual([out, restriction]);
  });

  // Deterministic damage: a truncated part, a dangling relationship, nonsense values and
  // unknown elements. Each opens, perhaps with a warning, and still saves, or is refused
  // with the app's own message.
  it('opens damaged copies without throwing', async () => {
    const parts = unzipSync(bytes);
    const docXml = strFromU8(parts['word/document.xml']);
    const variants: Record<string, string | Uint8Array | null>[] = [
      { 'word/document.xml': docXml.slice(0, Math.floor(docXml.length * 0.6)) },
      ...Object.keys(parts).filter((p) => /\.(xml|rels)$/.test(p) && p !== 'word/document.xml')
        .map((p) => ({ [p]: strFromU8(parts[p]).slice(0, Math.floor(parts[p].length / 2)) })),
      ...Object.keys(parts).filter((p) => p.startsWith('word/media/') || p.startsWith('word/embeddings/')).map((p) => ({ [p]: null })),
      ...Object.keys(parts).filter((p) => p.startsWith('word/media/')).map((p) => ({ [p]: parts[p].slice(0, 30) })),
      { 'word/document.xml': docXml.replace(/(w:val|w:edit|points|from|to|style|w:enforcement|cx|cy)="[^"]*"/g, '$1="-x;9e99"') },
      { 'word/document.xml': docXml.replace(/(w:val|points|from|to|style|cx|cy)="[^"]*"/g, '$1=""') },
      { 'word/document.xml': docXml.replace(/<(w:r|v:\w+|w:ffData|w:checkBox|w:ddList)>/g, '<$1><w:bogus w:val="1"><x:y xmlns:x="urn:x"/></w:bogus>') },
      { 'word/document.xml': docXml.replace(/<\/w:(ffData|r)>/g, '<w:unknownThing/></w:$1>') },
      ...(settings ? [
        { 'word/settings.xml': strFromU8(parts['word/settings.xml']).replace(/w:(edit|enforcement|val|hash|salt|cryptSpinCount)="[^"]*"/g, 'w:$1="%%"') },
        { 'word/settings.xml': strFromU8(parts['word/settings.xml']).replace(/<w:(compat|documentProtection)\b/, '<w:$1><w:strange/></w:$1><w:$1') },
      ] : []),
    ];
    for (const v of variants) {
      const damaged: Record<string, Uint8Array> = { ...parts };
      for (const [k, val] of Object.entries(v)) {
        if (val === null) delete damaged[k];
        else damaged[k] = typeof val === 'string' ? strToU8(val) : val;
      }
      const zip = zipSync(damaged);
      let r: N;
      try { r = await open(zip); } catch (e) {
        // A file past repair is refused with the message the app shows, nothing rawer.
        if (Object.values(en.importError).includes((e as Error).message)) continue;
        throw new Error(`${Object.keys(v)[0]}: ${(e as Error).stack}`);
      }
      await expect(save(r, buildDocx)).resolves.toBeInstanceOf(Uint8Array);
      await expect(save(r, buildOdt)).resolves.toBeInstanceOf(Uint8Array);
    }
  });
});
