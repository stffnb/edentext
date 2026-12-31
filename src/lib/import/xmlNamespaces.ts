// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A part that uses a well-known prefix without declaring it is no XML, so a parser refuses the
// whole file. Such files exist (this editor wrote xlink: undeclared in styles.xml up to 0.19),
// and the prefix leaves no doubt about what it means: the declaration is added.

const odf = (name: string) => `urn:oasis:names:tc:opendocument:xmlns:${name}:1.0`;
const ooo = 'http://openoffice.org/';
const xml = 'http://schemas.openxmlformats.org/';
const ms = 'http://schemas.microsoft.com/office/';

const SHARED: Record<string, string> = {
  dc: 'http://purl.org/dc/elements/1.1/',
  xlink: 'http://www.w3.org/1999/xlink',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
  xsd: 'http://www.w3.org/2001/XMLSchema',
};

/** The prefixes a format's parts use by convention, and the namespaces they stand for. */
export const KNOWN_PREFIXES: Record<'odt' | 'docx', Record<string, string>> = {
  odt: {
    ...SHARED,
    ...Object.fromEntries(['office', 'style', 'text', 'table', 'meta', 'chart', 'dr3d', 'form', 'script', 'config', 'presentation', 'animation', 'database', 'manifest'].map((n) => [n, odf(n)])),
    draw: odf('drawing'), number: odf('datastyle'), fo: odf('xsl-fo-compatible'), svg: odf('svg-compatible'), smil: odf('smil-compatible'), anim: odf('animation'), db: odf('database'),
    math: 'http://www.w3.org/1998/Math/MathML',
    dom: 'http://www.w3.org/2001/xml-events',
    xforms: 'http://www.w3.org/2002/xforms',
    xhtml: 'http://www.w3.org/1999/xhtml',
    grddl: 'http://www.w3.org/2003/g/data-view#',
    css3t: 'http://www.w3.org/TR/css3-text/',
    of: 'urn:oasis:names:tc:opendocument:xmlns:of:1.2',
    loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0',
    calcext: 'urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0',
    field: 'urn:openoffice:names:experimental:ooo-ms-interop:xmlns:field:1.0',
    formx: 'urn:openoffice:names:experimental:ooxml-odf-interop:xmlns:form:1.0',
    ooo: `${ooo}2004/office`, ooow: `${ooo}2004/writer`, oooc: `${ooo}2004/calc`,
    rpt: `${ooo}2005/report`, tableooo: `${ooo}2009/table`, officeooo: `${ooo}2009/office`, drawooo: `${ooo}2010/draw`,
    edentext: 'urn:edenoffice:names:edentext:1.0',
  },
  docx: {
    ...SHARED,
    w: `${xml}wordprocessingml/2006/main`,
    r: `${xml}officeDocument/2006/relationships`,
    m: `${xml}officeDocument/2006/math`,
    b: `${xml}officeDocument/2006/bibliography`,
    ds: `${xml}officeDocument/2006/customXml`,
    vt: `${xml}officeDocument/2006/docPropsVTypes`,
    mc: `${xml}markup-compatibility/2006`,
    cp: `${xml}package/2006/metadata/core-properties`,
    a: `${xml}drawingml/2006/main`,
    pic: `${xml}drawingml/2006/picture`,
    c: `${xml}drawingml/2006/chart`,
    dgm: `${xml}drawingml/2006/diagram`,
    wp: `${xml}drawingml/2006/wordprocessingDrawing`,
    dcterms: 'http://purl.org/dc/terms/',
    dcmitype: 'http://purl.org/dc/dcmitype/',
    v: 'urn:schemas-microsoft-com:vml',
    o: 'urn:schemas-microsoft-com:office:office',
    w10: 'urn:schemas-microsoft-com:office:word',
    wne: `${ms}word/2006/wordml`,
    w14: `${ms}word/2010/wordml`,
    wp14: `${ms}word/2010/wordprocessingDrawing`,
    wps: `${ms}word/2010/wordprocessingShape`,
    wpg: `${ms}word/2010/wordprocessingGroup`,
    wpc: `${ms}word/2010/wordprocessingCanvas`,
    wpi: `${ms}word/2010/wordprocessingInk`,
    w15: `${ms}word/2012/wordml`,
    w16se: `${ms}word/2015/wordml/symex`,
    w16cid: `${ms}word/2016/wordml/cid`,
    w16: `${ms}word/2018/wordml`,
    w16cex: `${ms}word/2018/wordml/cex`,
    w16sdtdh: `${ms}word/2020/wordml/sdtdatahash`,
    a14: `${ms}drawing/2010/main`,
    c14: `${ms}drawing/2007/8/2/chart`,
    dsp: `${ms}drawing/2008/diagram`,
    asvg: `${ms}drawing/2016/SVG/main`,
  },
};

const PROLOG = /^(?:\s|<\?(?:[^?]|\?(?!>))*\?>|<!--(?:[^-]|-(?!->))*-->)*<[\w:.-]+/;
const SKIPPED = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g;
const TAG = /<([\w.-]+:)?[\w.-]+((?:"[^"]*"|'[^']*'|[^<>"'])*)>/g;
const ATTRIBUTE = /([\w.-]+):[\w.-]+\s*=\s*(?:"[^"]*"|'[^']*')/g;

/** `text` with every well-known prefix it uses declared on its root; null when none was missing there. */
export function declareKnownPrefixes(text: string, format: 'odt' | 'docx'): string | null {
  const root = PROLOG.exec(text);
  if (!root) return null;
  const at = root[0].length;
  const used = new Set<string>();
  const declared = new Set<string>();
  let first = true;
  for (const [, element, attributes] of text.replace(SKIPPED, '').matchAll(TAG)) {
    if (element) used.add(element.slice(0, -1));
    if (first) for (const [, prefix] of attributes.matchAll(/\bxmlns:([\w.-]+)\s*=/g)) declared.add(prefix);
    first = false;
    if (attributes.includes(':')) for (const [, prefix] of attributes.matchAll(ATTRIBUTE)) used.add(prefix);
  }
  const known = KNOWN_PREFIXES[format];
  const missing = [...used].filter((p) => !declared.has(p) && Object.hasOwn(known, p));
  if (!missing.length) return null;
  return text.slice(0, at) + missing.map((p) => ` xmlns:${p}="${known[p]}"`).join('') + text.slice(at);
}
