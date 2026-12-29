// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The document as an EPUB 3 book: the HTML export's blocks, one XHTML file per level-1
// heading, pictures as files of their own, a navigation document from the headings.

import { MATHML_NS } from '../math/mathml';
import { strToU8, zipSync, type Zippable } from 'fflate';
import type { Node as PMNode } from '@tiptap/pm/model';
import { escHtml, fontList, htmlBody, type HtmlLook } from './textExport';

export interface EpubMeta {
  title: string;
  /** BCP 47; EPUB needs one, so an empty one is `en`. */
  lang: string;
  rtl: boolean;
  author?: string;
  subject?: string;
  description?: string;
  /** For a reproducible package in tests. */
  id?: string;
  modified?: Date;
}

const MIME_EXT: Record<string, string> = { png: 'png', jpeg: 'jpg', jpg: 'jpg', gif: 'gif', webp: 'webp', 'svg+xml': 'svg' };

function dataBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function dataUrlBytes(data: string, base64: boolean): Uint8Array | null {
  try { return base64 ? dataBytes(data) : strToU8(decodeURIComponent(data)); } catch { return null; }
}

// XML allows no control character but tab and line ends, nor U+FFFE/U+FFFF, nor half a
// surrogate pair: a document can hold them (an imported file's), the book may not.
const xmlChars = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

const XHTML_HEAD = (title: string, lang: string, extra = '') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escHtml(lang)}" xml:lang="${escHtml(lang)}">
<head>
<meta charset="utf-8"/>
<title>${escHtml(title)}</title>
<link rel="stylesheet" type="text/css" href="style.css"/>${extra}
</head>
`;

/** The document as the bytes of an `.epub` file. */
export function epubPackage(doc: PMNode, look: HtmlLook, meta: EpubMeta): Uint8Array {
  const lang = meta.lang || 'en';
  const host = htmlBody(doc, look);

  // Pictures carried as data become files; one the book cannot hold (a web address) its alt text.
  const pictures = new Map<string, { path: string; mime: string; bytes: Uint8Array }>();
  for (const img of Array.from(host.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? '';
    // Base64 or percent-encoded (an SVG's usual spelling), with parameters such as a charset.
    const m = /^data:image\/([\w.+-]+)((?:;[^;,]*)*?)(;base64)?,(.*)$/is.exec(src);
    const bytes = m && MIME_EXT[m[1].toLowerCase()] ? dataUrlBytes(m[4], !!m[3]) : null;
    if (!m || !bytes) { img.replaceWith(img.getAttribute('alt') ?? ''); continue; }
    const type = m[1].toLowerCase();
    if (!pictures.has(src)) pictures.set(src, { path: `images/picture${pictures.size + 1}.${MIME_EXT[type]}`, mime: `image/${type === 'jpg' ? 'jpeg' : type}`, bytes });
    img.setAttribute('src', pictures.get(src)!.path);
    if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
  }

  // EPUB style sheets may not set `direction` or `unicode-bidi`: a run's direction is its
  // `dir`, an override a `bdo`.
  for (const el of Array.from(host.querySelectorAll<HTMLElement>('[style*="direction"], [style*="unicode-bidi"]'))) {
    const dir = el.style.direction, override = el.style.unicodeBidi === 'bidi-override';
    el.style.removeProperty('direction');
    el.style.removeProperty('unicode-bidi');
    if (!el.getAttribute('style')?.trim()) el.removeAttribute('style');
    if (dir === 'rtl' || dir === 'ltr') el.setAttribute('dir', dir);
    if (override && el.localName === 'span' && el.hasAttribute('dir')) {
      const bdo = el.ownerDocument.createElement('bdo');
      for (const a of Array.from(el.attributes)) bdo.setAttribute(a.name, a.value);
      bdo.append(...Array.from(el.childNodes));
      el.replaceWith(bdo);
    }
  }

  // Notes as the book's own: a reference is a `noteref`, a footnote an `aside` after the block
  // of its reference (so in its chapter, which a reader shows in a pop-up), an endnote stays at the end.
  for (const a of Array.from(host.querySelectorAll('a[href^="#note-"]'))) {
    a.setAttribute('epub:type', 'noteref');
    a.setAttribute('role', 'doc-noteref');
  }
  for (const note of Array.from(host.querySelectorAll('div[id^="note-"]'))) {
    const end = note.querySelector('[data-note-kind]')?.getAttribute('data-note-kind') === 'endnote';
    const aside = note.ownerDocument.createElement('aside');
    aside.id = note.id;
    aside.setAttribute('epub:type', end ? 'endnote' : 'footnote');
    if (!end) aside.setAttribute('role', 'doc-footnote');
    aside.append(...Array.from(note.childNodes));
    let block: Element | null = end ? null : host.querySelector(`a[href="#${note.id.replace(/["\\]/g, "\\$&")}"]`);
    while (block && block.parentElement !== host) block = block.parentElement;
    note.remove();
    // After the notes already placed there, so they keep their order.
    while (block?.nextElementSibling?.localName === 'aside') block = block.nextElementSibling;
    if (block) block.after(aside);
    else (host.lastElementChild ?? host).append(aside);
  }
  // The rule and the box the footnotes left, once they are all gone.
  const last = host.lastElementChild;
  if (last?.localName === 'div' && !last.childNodes.length && last.previousElementSibling?.localName === 'hr') {
    last.previousElementSibling.remove();
    last.remove();
  }

  // A chapter opens at each top-level level-1 heading; what stands before the first is one too.
  const chapters: { nodes: Node[]; title: string }[] = [];
  for (const node of Array.from(host.childNodes)) {
    const h1 = node.nodeName === 'H1';
    if (!chapters.length || (h1 && chapters[chapters.length - 1].nodes.some((n) => n.nodeType === 1))) {
      chapters.push({ nodes: [], title: '' });
    }
    const chapter = chapters[chapters.length - 1];
    if (h1 && !chapter.title) chapter.title = xmlChars(node.textContent ?? '').trim();
    chapter.nodes.push(node);
  }
  if (!chapters.length) chapters.push({ nodes: [], title: '' });
  const file = (i: number) => `chapter${i + 1}.xhtml`;

  // Headings get ids for the navigation; links into another chapter name its file.
  const where = new Map<string, string>();
  const toc: { title: string; href: string; subs: { title: string; href: string }[] }[] = [];
  let anchor = 0;
  chapters.forEach((ch, i) => {
    const entry = { title: ch.title || meta.title, href: file(i), subs: [] as { title: string; href: string }[] };
    toc.push(entry);
    for (const n of ch.nodes) {
      if (!(n instanceof Element)) continue;
      for (const el of [n, ...Array.from(n.querySelectorAll('[id], h2'))]) {
        if (el.nodeName === 'H2' && !el.id) el.id = `h${++anchor}`;
        if (el.id) where.set(el.id, file(i));
        if (el.nodeName === 'H2' && n === el && el.textContent?.trim()) entry.subs.push({ title: (el.textContent ?? '').trim(), href: `${file(i)}#${el.id}` });
      }
    }
  });
  const xml = new XMLSerializer();
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`),
  };
  const dir = meta.rtl ? ' dir="rtl"' : '';
  chapters.forEach((ch, i) => {
    for (const n of ch.nodes) {
      if (!(n instanceof Element)) continue;
      for (const a of Array.from(n.querySelectorAll('a[href^="#"]'))) {
        const target = a.getAttribute('href')!.slice(1);
        if (where.has(target) && where.get(target) !== file(i)) a.setAttribute('href', `${where.get(target)}#${target}`);
      }
    }
    const body = ch.nodes.map((n) => xml.serializeToString(n)).join('\n')
      .replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
    files[`OEBPS/${file(i)}`] = strToU8(xmlChars(`${XHTML_HEAD(ch.title || meta.title, lang)}<body${dir}>\n${body}\n</body>\n</html>\n`));
  });
  const navList = toc.map((e) => `<li><a href="${escHtml(e.href)}">${escHtml(e.title)}</a>${e.subs.length
    ? `<ol>${e.subs.map((s) => `<li><a href="${escHtml(s.href)}">${escHtml(s.title)}</a></li>`).join('')}</ol>` : ''}</li>`).join('\n');
  files['OEBPS/nav.xhtml'] = strToU8(xmlChars(`${XHTML_HEAD(meta.title, lang)}<body${dir}>
<nav epub:type="toc" id="toc"><h1>${escHtml(meta.title)}</h1>
<ol>
${navList}
</ol></nav>
</body>
</html>
`));
  files['OEBPS/style.css'] = strToU8(`body { font-family: ${fontList(look.body.fontFamily)}; font-size: ${look.body.fontSize}; }
table { border-collapse: collapse; }
img { max-width: 100%; height: auto; }
`);
  for (const p of pictures.values()) files[`OEBPS/${p.path}`] = [p.bytes, { level: 0 }];

  const id = meta.id ?? `urn:uuid:${uuid()}`;
  const modified = (meta.modified ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  // The first chapter's first picture is the cover a library shows.
  const cover = chapters[0].nodes.map((n) => (n instanceof Element ? (n.localName === 'img' ? n : n.querySelector('img')) : null)).find(Boolean)?.getAttribute('src');
  // An NCX besides the navigation document, for reading systems of EPUB 2.
  let order = 0;
  const point = (title: string, href: string, inner = '') => `<navPoint id="n${++order}" playOrder="${order}"><navLabel><text>${escHtml(title)}</text></navLabel><content src="${escHtml(href)}"/>${inner}</navPoint>`;
  files['OEBPS/toc.ncx'] = strToU8(xmlChars(`<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${escHtml(lang)}">
<head><meta name="dtb:uid" content="${escHtml(id)}"/></head>
<docTitle><text>${escHtml(meta.title)}</text></docTitle>
<navMap>
${toc.map((e) => point(e.title, e.href, e.subs.map((s) => point(s.title, s.href)).join(''))).join('\n')}
</navMap>
</ncx>
`));
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="style.css" media-type="text/css"/>',
    // A chapter holding a formula declares its MathML, as EPUB 3 asks.
    ...chapters.map((ch, i) => `<item id="c${i + 1}" href="${file(i)}" media-type="application/xhtml+xml"${
      ch.nodes.some((n) => n instanceof Element && (n.localName === 'math' || !!n.getElementsByTagNameNS(MATHML_NS, 'math').length)) ? ' properties="mathml"' : ''}/>`),
    ...[...pictures.values()].map((p, i) => `<item id="p${i + 1}" href="${p.path}" media-type="${p.mime}"${p.path === cover ? ' properties="cover-image"' : ''}/>`),
  ];
  const dc = (tag: string, v: string | undefined) => (v?.trim() ? `\n<dc:${tag}>${escHtml(v.trim())}</dc:${tag}>` : '');
  files['OEBPS/content.opf'] = strToU8(xmlChars(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${escHtml(lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${escHtml(id)}</dc:identifier>
<dc:title>${escHtml(meta.title)}</dc:title>
<dc:language>${escHtml(lang)}</dc:language>${dc('creator', meta.author)}${dc('subject', meta.subject)}${dc('description', meta.description)}
<meta property="dcterms:modified">${modified}</meta>${cover ? `\n<meta name="cover" content="p${[...pictures.values()].findIndex((p) => p.path === cover) + 1}"/>` : ''}
</metadata>
<manifest>
${items.join('\n')}
</manifest>
<spine toc="ncx"${meta.rtl ? ' page-progression-direction="rtl"' : ''}>
${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('\n')}
</spine>
</package>
`));
  return zipSync(files);
}

// A random (version 4) UUID; crypto.randomUUID is missing outside a secure context (plain HTTP).
function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return [...b].map((v) => v.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}
