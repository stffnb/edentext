// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// PDF/A-2b for the raster PDF: an sRGB output intent, XMP metadata that names the part and
// conformance and repeats the info dictionary, and a file ID, appended as one incremental
// update. The pages are JPEG and invisible text, so nothing else needs changing.
import { appendUpdate, firstFreeId, objectDict, parse, pdfText, refOf, type PdfInfo } from './pdfNav';

const s15 = (v: number) => Math.round(v * 65536);

/** A small ICC v2 display profile for sRGB (D50-adapted colorants, the sRGB tone curve). */
export function srgbIccProfile(): Uint8Array {
  const tags: [string, number[]][] = [];
  const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const be16 = (n: number) => [(n >>> 8) & 255, n & 255];
  const ascii = (str: string) => Array.from(str, (c) => c.charCodeAt(0));
  const xyz = (x: number, y: number, z: number) => [...ascii('XYZ '), 0, 0, 0, 0, ...be32(s15(x)), ...be32(s15(y)), ...be32(s15(z))];
  const name = 'sRGB IEC61966-2.1';
  // textDescriptionType: ASCII, an empty Unicode part and an empty Mac ScriptCode part.
  const desc = [...ascii('desc'), 0, 0, 0, 0, ...be32(name.length + 1), ...ascii(name), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...new Array(67).fill(0)];
  const curve: number[] = [...ascii('curv'), 0, 0, 0, 0, ...be32(1024)];
  for (let i = 0; i < 1024; i++) {
    const v = i / 1023;
    const lin = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    curve.push(...be16(Math.round(lin * 65535)));
  }
  tags.push(['desc', desc], ['cprt', [...ascii('text'), 0, 0, 0, 0, ...ascii('No copyright, use freely'), 0]],
    ['wtpt', xyz(0.9642, 1, 0.8249)],
    ['rXYZ', xyz(0.4360747, 0.2225045, 0.0139322)], ['gXYZ', xyz(0.3850649, 0.7168786, 0.0971045)], ['bXYZ', xyz(0.1430804, 0.0606169, 0.7141733)],
    ['rTRC', curve], ['gTRC', curve], ['bTRC', curve]);
  const pad = (a: number[]) => { while (a.length % 4) a.push(0); return a; };
  // The three tone curves share one copy of the data.
  let offset = 128 + 4 + tags.length * 12;
  const table: number[] = [...be32(tags.length)];
  const data: number[] = [];
  const placed = new Map<number[], number>();
  for (const [sig, body] of tags) {
    let at = placed.get(body);
    if (at === undefined) {
      at = offset + data.length;
      placed.set(body, at);
      data.push(...pad([...body]));
    }
    table.push(...ascii(sig), ...be32(at), ...be32(body.length));
  }
  const size = 128 + table.length + data.length;
  const header = [
    ...be32(size), 0, 0, 0, 0, 0x02, 0x10, 0, 0, ...ascii('mntr'), ...ascii('RGB '), ...ascii('XYZ '),
    ...be16(2024), ...be16(1), ...be16(1), 0, 0, 0, 0, 0, 0, ...ascii('acsp'), ...new Array(24).fill(0),
    0, 0, 0, 0, ...be32(s15(0.9642)), ...be32(s15(1)), ...be32(s15(0.8249)), ...new Array(48).fill(0),
  ];
  return new Uint8Array([...header, ...table, ...data]);
}

const xml = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// One char per byte of the UTF-8 encoding, as the update writer takes its objects.
const utf8Chars = (v: string) => Array.from(new TextEncoder().encode(v), (b) => String.fromCharCode(b)).join('');

const two = (n: number) => String(n).padStart(2, '0');
function dates(d: Date): { pdf: string; xmp: string } {
  const [y, mo, da, h, mi, se] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
  return {
    pdf: `(D:${y}${two(mo)}${two(da)}${two(h)}${two(mi)}${two(se)}+00'00')`,
    xmp: `${y}-${two(mo)}-${two(da)}T${two(h)}:${two(mi)}:${two(se)}+00:00`,
  };
}

/** The XMP packet: PDF/A identification plus the same title, author, subject, keywords,
 *  tool and dates as the info dictionary, which a validator compares one by one. */
export function pdfaXmp(info: PdfInfo, producer: string, date: Date): string {
  const d = dates(date).xmp;
  const alt = (tag: string, v?: string) => v?.trim() ? `<${tag}><rdf:Alt><rdf:li xml:lang="x-default">${xml(v.trim())}</rdf:li></rdf:Alt></${tag}>` : '';
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
<pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>
<dc:format>application/pdf</dc:format>${alt('dc:title', info.title)}${info.author?.trim() ? `<dc:creator><rdf:Seq><rdf:li>${xml(info.author.trim())}</rdf:li></rdf:Seq></dc:creator>` : ''}${alt('dc:description', info.subject)}
${info.keywords?.trim() ? `<pdf:Keywords>${xml(info.keywords.trim())}</pdf:Keywords>` : ''}<pdf:Producer>${xml(producer)}</pdf:Producer>
<xmp:CreatorTool>edentext</xmp:CreatorTool><xmp:CreateDate>${d}</xmp:CreateDate><xmp:ModifyDate>${d}</xmp:ModifyDate><xmp:MetadataDate>${d}</xmp:MetadataDate>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
}

const stream = (dict: string, body: string) => `<< ${dict} /Length ${body.length} >>\nstream\n${body}\nendstream`;

/** The finished raster PDF made PDF/A-2b: output intent, XMP metadata and a rewritten info
 *  dictionary that matches it, appended as an incremental update. */
export function makePdfA(bytes: Uint8Array, info: PdfInfo, date = new Date()): Uint8Array {
  const p = parse(bytes);
  const rootId = refOf(p.trailer, 'Root');
  if (rootId === null) throw new Error('PDF has no catalog');
  let nextId = firstFreeId(p);
  const objects = new Map<number, string>();
  const infoOld = refOf(p.trailer, 'Info');
  const oldInfo = infoOld === null ? '' : objectDict(p, infoOld);
  const producer = /\/Producer\s*\(([^()\\]*)\)/.exec(oldInfo)?.[1] || 'edentext';

  const icc = String.fromCharCode(...srgbIccProfile());
  const iccId = nextId++;
  objects.set(iccId, stream('/N 3', icc));
  const intentId = nextId++;
  objects.set(intentId, `<< /Type /OutputIntent /S /GTS_PDFA1 /OutputConditionIdentifier (sRGB IEC61966-2.1) /RegistryName (http://www.color.org) /Info (sRGB IEC61966-2.1) /DestOutputProfile ${iccId} 0 R >>`);
  // The metadata stream stays unfiltered, as PDF/A asks.
  const metaId = nextId++;
  objects.set(metaId, stream('/Type /Metadata /Subtype /XML', utf8Chars(pdfaXmp(info, producer, date))));

  const catalog = objectDict(p, rootId).slice(0, -2)
    .replace(/\/(Metadata|OutputIntents)\s+(\d+\s+0\s+R|\[[^\]]*\])/g, '')
    .replace(/\/Version\s*\/[\d.]+/, '');
  objects.set(rootId, `${catalog} /Version /1.7 /Metadata ${metaId} 0 R /OutputIntents [${intentId} 0 R] >>`);

  // The info dictionary holds exactly what the XMP repeats.
  const d = dates(date).pdf;
  const fields: [string, string | undefined][] = [['Title', info.title], ['Author', info.author], ['Subject', info.subject], ['Keywords', info.keywords]];
  let dict = '<<';
  for (const [key, v] of fields) if (v?.trim()) dict += ` /${key} ${pdfText(v.trim())}`;
  dict += ` /Creator (edentext) /Producer ${pdfText(producer)} /CreationDate ${d} /ModDate ${d} >>`;
  const infoId = infoOld ?? nextId++;
  objects.set(infoId, dict);

  // A file ID is required; one the writer gave stays, else one from the time and size.
  let id = '';
  for (let i = 0; i < 16; i++) id += ((date.getTime() / 2 ** (i * 2) + bytes.length * (i + 7)) & 255).toString(16).padStart(2, '0').toUpperCase();
  return appendUpdate(bytes, p, objects, rootId, infoId, nextId, id);
}
