// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Digital signatures in an opened file (ODF `META-INF/documentsignatures.xml`, OOXML
// `_xmlsignatures/*.xml`): who signed, when, and whether the file still matches. Checked
// with WebCrypto: every reference's digest, and the signature over SignedInfo with the
// public key of the certificate it carries. Whether that certificate deserves trust is
// beyond a client without trust stores, so "valid" means intact, not vouched for.
import { unzipSync } from 'fflate';
import { unzipWithinLimits } from './importLimits';

export type SignatureStatus = 'valid' | 'changed' | 'unknown';
export interface SignatureInfo {
  signer: string | null;
  date: string | null;
  status: SignatureStatus;
}

const DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const C14N = new Set(['http://www.w3.org/TR/2001/REC-xml-c14n-20010315', 'http://www.w3.org/2006/12/xml-c14n11']);
const EXC_C14N = 'http://www.w3.org/2001/10/xml-exc-c14n#';
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';
const REL_TRANSFORM = 'http://schemas.openxmlformats.org/package/2006/RelationshipTransform';
const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

const DIGESTS: Record<string, string> = {
  'http://www.w3.org/2000/09/xmldsig#sha1': 'SHA-1',
  'http://www.w3.org/2001/04/xmlenc#sha256': 'SHA-256',
  'http://www.w3.org/2001/04/xmldsig-more#sha384': 'SHA-384',
  'http://www.w3.org/2001/04/xmlenc#sha512': 'SHA-512',
};
const SIGNATURES: Record<string, { kind: 'RSA' | 'EC'; hash: string }> = {
  'http://www.w3.org/2000/09/xmldsig#rsa-sha1': { kind: 'RSA', hash: 'SHA-1' },
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256': { kind: 'RSA', hash: 'SHA-256' },
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha384': { kind: 'RSA', hash: 'SHA-384' },
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512': { kind: 'RSA', hash: 'SHA-512' },
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256': { kind: 'EC', hash: 'SHA-256' },
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha384': { kind: 'EC', hash: 'SHA-384' },
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha512': { kind: 'EC', hash: 'SHA-512' },
};

/** Thrown where a file uses something this check cannot follow: the result is "unknown". */
class Unsupported extends Error {}

// ---- Canonical XML 1.0 (inclusive) and exclusive C14N, without comments ----

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
  .replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');

// The namespaces in scope at `el`: prefix ('' for the default) to URI.
function inScope(el: Element): Map<string, string> {
  const chain: Element[] = [];
  for (let n: Node | null = el; n && n.nodeType === 1; n = n.parentNode) chain.unshift(n as Element);
  const map = new Map<string, string>();
  for (const e of chain) {
    for (const a of Array.from(e.attributes)) {
      if (a.namespaceURI !== XMLNS) continue;
      map.set(a.prefix === 'xmlns' ? a.localName : '', a.value);
    }
  }
  return map;
}

/** The canonical form of `node` (a document, or an element as a document subset). */
export function canonicalize(node: Node, exclusive = false, inclusivePrefixes: string[] = []): string {
  let out = '';
  const elementOf = (el: Element, rendered: Map<string, string>, apex: boolean) => {
    const scope = inScope(el);
    const used = new Set<string>([el.prefix ?? '']);
    for (const a of Array.from(el.attributes)) if (a.prefix && a.namespaceURI !== XMLNS && a.prefix !== 'xml') used.add(a.prefix);
    const own = new Map(rendered);
    const ns: [string, string][] = [];
    for (const [prefix, uri] of scope) {
      if (exclusive && !used.has(prefix) && !inclusivePrefixes.includes(prefix || '#default')) continue;
      const before = rendered.get(prefix) ?? '';
      if (uri === before && (rendered.has(prefix) || prefix === '' || !uri)) continue;
      if (prefix && !uri) continue;
      ns.push([prefix, uri]);
      own.set(prefix, uri);
    }
    // A default namespace undeclared below one that was rendered.
    if (!scope.has('') && rendered.get('')) { ns.push(['', '']); own.set('', ''); }
    ns.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const attrs = Array.from(el.attributes).filter((a) => a.namespaceURI !== XMLNS)
      .map((a) => ({ uri: a.namespaceURI ?? '', local: a.localName, name: a.name, value: a.value }));
    // A subset's apex takes the xml: attributes its ancestors carry (inclusive form only).
    if (apex && !exclusive) {
      for (let p = el.parentNode; p && p.nodeType === 1; p = p.parentNode) {
        for (const a of Array.from((p as Element).attributes)) {
          if (a.prefix === 'xml' && !attrs.some((b) => b.name === a.name)) attrs.push({ uri: a.namespaceURI ?? '', local: a.localName, name: a.name, value: a.value });
        }
      }
    }
    attrs.sort((a, b) => (a.uri !== b.uri ? (a.uri < b.uri ? -1 : 1) : a.local < b.local ? -1 : a.local > b.local ? 1 : 0));
    out += `<${el.tagName}`;
    for (const [prefix, uri] of ns) out += prefix ? ` xmlns:${prefix}="${escAttr(uri)}"` : ` xmlns="${escAttr(uri)}"`;
    for (const a of attrs) out += ` ${a.name}="${escAttr(a.value)}"`;
    out += '>';
    for (const c of Array.from(el.childNodes)) child(c, own);
    out += `</${el.tagName}>`;
  };
  const child = (n: Node, rendered: Map<string, string>) => {
    if (n.nodeType === 1) elementOf(n as Element, rendered, false);
    else if (n.nodeType === 3 || n.nodeType === 4) out += escText(n.nodeValue ?? '');
    else if (n.nodeType === 7) {
      const pi = n as ProcessingInstruction;
      out += `<?${pi.target}${pi.data ? ' ' + pi.data : ''}?>`;
    }
  };
  if (node.nodeType === 9) {
    const doc = node as Document;
    let afterRoot = false;
    for (const c of Array.from(doc.childNodes)) {
      if (c.nodeType === 1) { elementOf(c as Element, new Map(), false); afterRoot = true; }
      else if (c.nodeType === 7) {
        if (afterRoot) out += '\n';
        child(c, new Map());
        if (!afterRoot) out += '\n';
      }
    }
  } else elementOf(node as Element, new Map(), true);
  return out;
}

// ---- Certificates (just enough DER for the key and the subject's name) ----

interface Der { tag: number; start: number; end: number; head: number }
function derAt(b: Uint8Array, at: number): Der {
  const tag = b[at];
  let len = b[at + 1];
  let start = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + b[start + i];
    start += n;
  }
  return { tag, start, end: start + len, head: at };
}
function derKids(b: Uint8Array, d: Der): Der[] {
  const kids: Der[] = [];
  for (let at = d.start; at < d.end;) { const k = derAt(b, at); kids.push(k); at = k.end; }
  return kids;
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function derString(b: Uint8Array, d: Der): string {
  const body = b.subarray(d.start, d.end);
  if (d.tag === 0x1e) {
    let s = '';
    for (let i = 0; i + 1 < body.length; i += 2) s += String.fromCharCode(body[i] * 256 + body[i + 1]);
    return s;
  }
  if (d.tag === 0x14) return Array.from(body, (c) => String.fromCharCode(c)).join('');
  return new TextDecoder().decode(body);
}

interface Certificate { spki: Uint8Array; keyOid: string; curveOid: string | null; subject: string | null }
export function readCertificate(der: Uint8Array): Certificate {
  const tbs = derKids(der, derKids(der, derAt(der, 0))[0]);
  const i = tbs[0].tag === 0xa0 ? 1 : 0;
  const subjectName = tbs[i + 4], spkiDer = tbs[i + 5];
  const names = new Map<string, string>();
  for (const set of derKids(der, subjectName)) {
    for (const pair of derKids(der, set)) {
      const [oid, value] = derKids(der, pair);
      names.set(hex(der.subarray(oid.start, oid.end)), derString(der, value));
    }
  }
  const alg = derKids(der, derKids(der, spkiDer)[0]);
  return {
    spki: der.slice(spkiDer.head, spkiDer.end),
    keyOid: hex(der.subarray(alg[0].start, alg[0].end)),
    curveOid: alg[1]?.tag === 0x06 ? hex(der.subarray(alg[1].start, alg[1].end)) : null,
    // Common name, else organisation, else e-mail address.
    subject: names.get('550403') ?? names.get('55040a') ?? names.get('2a864886f70d010901') ?? null,
  };
}

const CURVES: Record<string, string> = { '2a8648ce3d030107': 'P-256', '2b81040022': 'P-384', '2b81040023': 'P-521' };

// ---- Verification ----

const base64 = (s: string) => Uint8Array.from(atob(s.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
const utf8 = (s: string) => new TextEncoder().encode(s);
const kids = (el: Element, local: string) => Array.from(el.children).filter((c) => c.localName === local && c.namespaceURI === DSIG);
const kid = (el: Element | undefined, local: string) => (el ? kids(el, local)[0] : undefined);

function byId(doc: Document, id: string): Element | null {
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    if (el.getAttribute('Id') === id || el.getAttribute('ID') === id || el.getAttribute('id') === id) return el;
  }
  return null;
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Unsupported('XML does not parse');
  return doc;
}

// An OPC relationships part after the RelationshipTransform: the chosen relationships,
// sorted by Id, with their target mode spelt out (ECMA-376 part 2).
function relationshipTransform(xml: string, transform: Element): string {
  const ids = new Set<string>(), types = new Set<string>();
  for (const c of Array.from(transform.children)) {
    if (c.localName === 'RelationshipReference') ids.add(c.getAttribute('SourceId') ?? '');
    if (c.localName === 'RelationshipsGroupReference') types.add(c.getAttribute('SourceType') ?? '');
  }
  const rels = Array.from(parseXml(xml).getElementsByTagNameNS(RELS_NS, 'Relationship'))
    .filter((r) => ids.has(r.getAttribute('Id') ?? '') || types.has(r.getAttribute('Type') ?? ''))
    .sort((a, b) => ((a.getAttribute('Id') ?? '') < (b.getAttribute('Id') ?? '') ? -1 : 1));
  let out = `<Relationships xmlns="${RELS_NS}">`;
  for (const r of rels) {
    out += `<Relationship Id="${escAttr(r.getAttribute('Id') ?? '')}" Target="${escAttr(r.getAttribute('Target') ?? '')}" TargetMode="${escAttr(r.getAttribute('TargetMode') ?? 'Internal')}" Type="${escAttr(r.getAttribute('Type') ?? '')}"></Relationship>`;
  }
  return out + '</Relationships>';
}

// A package reference's part path, without OOXML's `?ContentType=…`.
const partOf = (uri: string) => decodeURIComponent(uri.split('?')[0]).replace(/^\//, '');

async function digestOf(ref: Element, sigDoc: Document, signature: Element, parts: Record<string, Uint8Array>): Promise<boolean> {
  const uri = ref.getAttribute('URI') ?? '';
  const algo = DIGESTS[kid(ref, 'DigestMethod')?.getAttribute('Algorithm') ?? ''];
  const expected = kid(ref, 'DigestValue')?.textContent ?? '';
  if (!algo) throw new Unsupported('digest method');
  const transforms = kids(kid(ref, 'Transforms') ?? signature.ownerDocument.createElement('x'), 'Transform');
  let data: Uint8Array;
  if (uri.startsWith('#') || uri === '') {
    const target = uri === '' ? sigDoc.documentElement : byId(sigDoc, uri.slice(1));
    if (!target) throw new Unsupported('reference target');
    let exclusive = false, prefixes: string[] = [];
    for (const t of transforms) {
      const a = t.getAttribute('Algorithm') ?? '';
      if (a === EXC_C14N) {
        exclusive = true;
        prefixes = (t.getElementsByTagName('*')[0]?.getAttribute('PrefixList') ?? '').split(/\s+/).filter(Boolean);
      } else if (!C14N.has(a) && a !== ENVELOPED) throw new Unsupported('transform');
      if (a === ENVELOPED && target.contains(signature)) throw new Unsupported('enveloped signature');
    }
    data = utf8(canonicalize(target, exclusive, prefixes));
  } else {
    const path = partOf(uri);
    const raw = parts[path];
    if (!raw) return false;
    data = raw;
    let xml: string | null = null;
    for (const t of transforms) {
      const a = t.getAttribute('Algorithm') ?? '';
      if (a === REL_TRANSFORM) xml = relationshipTransform(xml ?? new TextDecoder().decode(raw), t);
      else if (C14N.has(a) || a === EXC_C14N) data = utf8(canonicalize(parseXml(xml ?? new TextDecoder().decode(raw)), a === EXC_C14N));
      else throw new Unsupported('transform');
    }
    if (xml !== null && !transforms.some((t) => C14N.has(t.getAttribute('Algorithm') ?? ''))) data = utf8(xml);
  }
  const got = new Uint8Array(await crypto.subtle.digest(algo, data as BufferSource));
  return btoa(String.fromCharCode(...got)) === expected.replace(/\s+/g, '');
}

function signingTime(signature: Element): string | null {
  for (const el of Array.from(signature.getElementsByTagName('*'))) {
    if (el.localName === 'SigningTime' || el.localName === 'date') return el.textContent?.trim() || null;
    if (el.localName === 'SignatureTime') {
      const v = Array.from(el.children).find((c) => c.localName === 'Value');
      if (v?.textContent?.trim()) return v.textContent.trim();
    }
  }
  return null;
}

// The parts a signature has to cover to call the document intact: an ODF package's every
// entry outside META-INF (LibreOffice signs them all), an OOXML package's every part in
// word/ (Word signs the document and what it draws on). Another part added beside a
// signature, or one it leaves out, could change what is shown under the signer's name.
function mustCover(parts: Record<string, Uint8Array>): string[] {
  const odf = !!parts['mimetype'] || !!parts['content.xml'];
  return Object.keys(parts).filter((p) => !p.endsWith('/') && (odf ? p !== 'mimetype' && !p.startsWith('META-INF/') : p.startsWith('word/')));
}

async function checkSignature(signature: Element, sigDoc: Document, parts: Record<string, Uint8Array>): Promise<SignatureInfo> {
  const info: SignatureInfo = { signer: null, date: signingTime(signature), status: 'unknown' };
  try {
    const signedInfo = kid(signature, 'SignedInfo');
    const certText = signature.getElementsByTagNameNS(DSIG, 'X509Certificate')[0]?.textContent;
    if (!signedInfo || !certText) throw new Unsupported('no SignedInfo or certificate');
    const cert = readCertificate(base64(certText));
    info.signer = cert.subject;
    const method = SIGNATURES[kid(signedInfo, 'SignatureMethod')?.getAttribute('Algorithm') ?? ''];
    const c14n = kid(signedInfo, 'CanonicalizationMethod')?.getAttribute('Algorithm') ?? '';
    if (!method || !(C14N.has(c14n) || c14n === EXC_C14N)) throw new Unsupported('signature method');

    let intact = true;
    const covered = new Set<string>();
    for (const ref of kids(signedInfo, 'Reference')) {
      covered.add(partOf(ref.getAttribute('URI') ?? ''));
      if (!(await digestOf(ref, sigDoc, signature, parts))) intact = false;
      // An OOXML package object lists the parts in a manifest of its own.
      const target = ref.getAttribute('URI')?.startsWith('#') ? byId(sigDoc, ref.getAttribute('URI')!.slice(1)) : null;
      for (const manifest of target ? Array.from(target.getElementsByTagNameNS(DSIG, 'Manifest')) : []) {
        for (const r of kids(manifest, 'Reference')) {
          covered.add(partOf(r.getAttribute('URI') ?? ''));
          if (!(await digestOf(r, sigDoc, signature, parts))) intact = false;
        }
      }
    }

    const algorithm = method.kind === 'RSA'
      ? { name: 'RSASSA-PKCS1-v1_5', hash: method.hash }
      : { name: 'ECDSA', namedCurve: CURVES[cert.curveOid ?? ''] ?? '' };
    if (method.kind === 'RSA' ? cert.keyOid !== '2a864886f70d010101' : !CURVES[cert.curveOid ?? '']) throw new Unsupported('key type');
    const key = await crypto.subtle.importKey('spki', cert.spki as BufferSource, algorithm, false, ['verify']);
    const value = base64(kid(signature, 'SignatureValue')?.textContent ?? '');
    const signed = utf8(canonicalize(signedInfo, c14n === EXC_C14N));
    const ok = await crypto.subtle.verify(method.kind === 'RSA' ? algorithm : { name: 'ECDSA', hash: method.hash }, key, value as BufferSource, signed as BufferSource);
    if (!ok || !intact) info.status = 'changed';
    // Intact, but over part of the document only: what it leaves out is not vouched for.
    else if (mustCover(parts).some((p) => !covered.has(p))) throw new Unsupported('parts left unsigned');
    else info.status = 'valid';
  } catch (err) {
    if (!(err instanceof Unsupported)) console.warn('[signatures] could not check a signature:', err);
    info.status = 'unknown';
  }
  return info;
}

const isSignaturePart = (name: string) =>
  name === 'META-INF/documentsignatures.xml' || /^_xmlsignatures\/[^/]+\.xml$/.test(name);

/** The document signatures of an ODF or OOXML package, each checked; empty when unsigned. */
export async function readSignatures(bytes: Uint8Array): Promise<SignatureInfo[]> {
  let parts: Record<string, Uint8Array>;
  try {
    if (!Object.keys(unzipSync(bytes, { filter: (f) => isSignaturePart(f.name) })).length) return [];
    parts = unzipWithinLimits(bytes);
  } catch {
    return [];
  }
  const out: SignatureInfo[] = [];
  for (const name of Object.keys(parts).filter(isSignaturePart).sort()) {
    let doc: Document;
    try { doc = parseXml(new TextDecoder().decode(parts[name])); } catch { continue; }
    for (const signature of Array.from(doc.getElementsByTagNameNS(DSIG, 'Signature'))) {
      out.push(await checkSignature(signature, doc, parts));
    }
  }
  return out;
}
