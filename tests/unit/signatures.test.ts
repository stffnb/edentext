// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Signed ODF and OOXML packages made here with a throwaway key: the check must find the
// signer and date, call an untouched file valid and a changed part changed. The canonical
// forms the signer digests are written out by hand, so the canonicalizer is checked
// against them rather than against itself.
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { canonicalize, readSignatures } from '../../src/lib/import/signatures';

const DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256';
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const sha = async (s: string | Uint8Array) => b64(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? strToU8(s) : s));

// Just enough DER for a self-signed certificate.
const len = (n: number) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
const tlv = (tag: number, body: number[]) => [tag, ...len(body.length), ...body];
const seq = (...xs: number[][]) => tlv(0x30, xs.flat());
const oid = (hex: string) => tlv(6, hex.match(/../g)!.map((h) => parseInt(h, 16)));
const name = (cn: string) => seq(tlv(0x31, seq(oid('550403'), tlv(0x0c, Array.from(strToU8(cn))))));

async function certificate(keys: CryptoKeyPair, cn: string, ec: boolean): Promise<string> {
  const sigAlg = ec ? seq(oid('2a8648ce3d040302')) : seq(oid('2a864886f70d01010b'), [5, 0]);
  const time = (s: string) => tlv(0x17, Array.from(strToU8(s)));
  const spki = Array.from(new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey)));
  const tbs = seq(tlv(0xa0, tlv(2, [2])), tlv(2, [1]), sigAlg, name(cn), seq(time('250101000000Z'), time('350101000000Z')), name(cn), spki);
  const sig = new Uint8Array(await crypto.subtle.sign(ec ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', keys.privateKey, new Uint8Array(tbs)));
  return b64(new Uint8Array(seq(tbs, sigAlg, tlv(3, [0, ...sig]))));
}

const ref = (uri: string, digest: string, transforms = '', type = '') =>
  `<Reference${type ? ` Type="${type}"` : ''} URI="${uri}">${transforms ? `<Transforms>${transforms}</Transforms>` : ''}<DigestMethod Algorithm="${SHA256}"></DigestMethod><DigestValue>${digest}</DigestValue></Reference>`;
const c14nTransform = `<Transform Algorithm="${C14N}"></Transform>`;

// SignedInfo as written in the file and its canonical form (the inherited default namespace).
async function signedInfo(keys: CryptoKeyPair, method: string, refs: string, ec: boolean) {
  const inner = `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod><SignatureMethod Algorithm="${method}"></SignatureMethod>${refs}`;
  const canonical = `<SignedInfo xmlns="${DSIG}">${inner}</SignedInfo>`;
  const value = await crypto.subtle.sign(ec ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', keys.privateKey, strToU8(canonical));
  return { xml: `<SignedInfo>${inner}</SignedInfo>`, value: b64(value) };
}

const CONTENT = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2"><office:body><office:text><text:p text:style-name="P1" >Hallo &amp; <text:span/></text:p></office:text></office:body></office:document-content>';
const CONTENT_C14N = '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:text><text:p text:style-name="P1">Hallo &amp; <text:span></text:span></text:p></office:text></office:body></office:document-content>';
const PICTURE = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

async function signedOdt(method = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256') {
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const XD = 'http://uri.etsi.org/01903/v1.3.2#';
  const propsInner = '<xd:SignedSignatureProperties><xd:SigningTime>2026-12-01T10:00:00Z</xd:SigningTime></xd:SignedSignatureProperties>';
  const props = `<xd:SignedProperties Id="idSignedProperties">${propsInner}</xd:SignedProperties>`;
  const propsC14n = `<xd:SignedProperties xmlns="${DSIG}" xmlns:xd="${XD}" Id="idSignedProperties">${propsInner}</xd:SignedProperties>`;
  const refs = ref('content.xml', await sha(CONTENT_C14N), c14nTransform) + ref('Pictures/a.png', await sha(PICTURE))
    + ref('#idSignedProperties', await sha(propsC14n), '', 'http://uri.etsi.org/01903#SignedProperties');
  const si = await signedInfo(keys, method, refs, false);
  const sig = `<?xml version="1.0" encoding="UTF-8"?>\n<document-signatures xmlns="urn:oasis:names:tc:opendocument:xmlns:digitalsignature:1.0"><Signature xmlns="${DSIG}" Id="sig1">${si.xml}<SignatureValue>${si.value}</SignatureValue><KeyInfo><X509Data><X509Certificate>${await certificate(keys, 'Erika Mustermann', false)}</X509Certificate></X509Data></KeyInfo><Object><xd:QualifyingProperties xmlns:xd="${XD}" Target="#sig1">${props}</xd:QualifyingProperties></Object></Signature></document-signatures>`;
  return (picture = PICTURE, extra: Record<string, Uint8Array> = {}) => zipSync({
    ...extra,
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8(CONTENT),
    'Pictures/a.png': picture,
    'META-INF/documentsignatures.xml': strToU8(sig),
  });
}

const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
const MDSSI = 'http://schemas.openxmlformats.org/package/2006/digital-signature';
const DOCUMENT = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t xml:space="preserve">Hallo </w:t></w:r></w:p></w:body></w:document>';

async function signedDocx() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="${RELS_NS}"><Relationship Target="word/document.xml" Type="${OFFICE_DOC}" Id="rId1"/><Relationship Id="rId9" Type="${MDSSI}/origin" Target="_xmlsignatures/origin.sigs"/></Relationships>`;
  const relsC14n = `<Relationships xmlns="${RELS_NS}"><Relationship Id="rId1" Target="word/document.xml" TargetMode="Internal" Type="${OFFICE_DOC}"></Relationship></Relationships>`;
  const relTransform = `<Transform Algorithm="http://schemas.openxmlformats.org/package/2006/RelationshipTransform"><mdssi:RelationshipReference xmlns:mdssi="${MDSSI}" SourceId="rId1"></mdssi:RelationshipReference></Transform>${c14nTransform}`;
  const manifest = '<Manifest>'
    + ref('/_rels/.rels?ContentType=application/vnd.openxmlformats-package.relationships+xml', await sha(relsC14n), relTransform)
    + ref('/word/document.xml?ContentType=application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml', await sha(DOCUMENT.slice(DOCUMENT.indexOf('<w:document'))), c14nTransform)
    + `</Manifest><SignatureProperties><SignatureProperty Id="idSignatureTime" Target="#idPackageSignature"><mdssi:SignatureTime xmlns:mdssi="${MDSSI}"><mdssi:Format>YYYY-MM-DDThh:mm:ssTZD</mdssi:Format><mdssi:Value>2026-11-30T08:00:00Z</mdssi:Value></mdssi:SignatureTime></SignatureProperty></SignatureProperties>`;
  const objectC14n = `<Object xmlns="${DSIG}" Id="idPackageObject">${manifest}</Object>`;
  const si = await signedInfo(keys, 'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256', ref('#idPackageObject', await sha(objectC14n), '', 'http://www.w3.org/2000/09/xmldsig#Object'), true);
  const sig = `<?xml version="1.0" encoding="UTF-8"?>\n<Signature xmlns="${DSIG}" Id="idPackageSignature">${si.xml}<SignatureValue>${si.value}</SignatureValue><KeyInfo><X509Data><X509Certificate>${await certificate(keys, 'Max Muster', true)}</X509Certificate></X509Data></KeyInfo><Object Id="idPackageObject">${manifest}</Object></Signature>`;
  return (document = DOCUMENT, extra: Record<string, Uint8Array> = {}) => zipSync({
    ...extra,
    '[Content_Types].xml': strToU8('<Types/>'),
    '_rels/.rels': strToU8(rels),
    'word/document.xml': strToU8(document),
    '_xmlsignatures/origin.sigs': new Uint8Array(),
    '_xmlsignatures/sig1.xml': strToU8(sig),
  });
}

describe('document signatures', () => {
  it('canonicalizes as the C14N specification shows (example 3.3)', () => {
    const input = `<doc>
   <e1   />
   <e2   ></e2>
   <e3   name = "elem3"   id="elem3"   />
   <e5 a:attr="out" b:attr="sorted" attr2="all" attr="I'm"
      xmlns:b="http://www.ietf.org"
      xmlns:a="http://www.w3.org"
      xmlns="http://example.org"/>
   <e6 xmlns="" xmlns:a="http://www.w3.org">
      <e7 xmlns="http://www.ietf.org">
         <e8 xmlns="" xmlns:a="http://www.w3.org">
            <e9 xmlns="" xmlns:a="http://www.ietf.org"/>
         </e8>
      </e7>
   </e6>
</doc>`;
    const expected = `<doc>
   <e1></e1>
   <e2></e2>
   <e3 id="elem3" name="elem3"></e3>
   <e5 xmlns="http://example.org" xmlns:a="http://www.w3.org" xmlns:b="http://www.ietf.org" attr="I'm" attr2="all" b:attr="sorted" a:attr="out"></e5>
   <e6 xmlns:a="http://www.w3.org">
      <e7 xmlns="http://www.ietf.org">
         <e8 xmlns="">
            <e9 xmlns:a="http://www.ietf.org"></e9>
         </e8>
      </e7>
   </e6>
</doc>`;
    expect(canonicalize(new DOMParser().parseFromString(input, 'application/xml'))).toBe(expected);
  });

  it('checks a signed ODF package: signer, date, valid, then changed', async () => {
    const make = await signedOdt();
    expect(await readSignatures(make())).toEqual([{ signer: 'Erika Mustermann', date: '2026-12-01T10:00:00Z', status: 'valid' }]);
    expect((await readSignatures(make(new Uint8Array([1, 2, 3]))))[0].status).toBe('changed');
  });

  it('checks a signed OOXML package through its manifest and relationship transform', async () => {
    const make = await signedDocx();
    expect(await readSignatures(make())).toEqual([{ signer: 'Max Muster', date: '2026-11-30T08:00:00Z', status: 'valid' }]);
    expect((await readSignatures(make(DOCUMENT.replace('Hallo', 'Hello'))))[0].status).toBe('changed');
  });

  it('never calls a signature valid that leaves a part of the document out', async () => {
    const odt = await signedOdt();
    expect((await readSignatures(odt(PICTURE, { 'styles.xml': strToU8('<x/>') })))[0].status).toBe('unknown');
    expect((await readSignatures(odt(PICTURE, { 'META-INF/manifest.xml': strToU8('<x/>') })))[0].status).toBe('valid');
    const docx = await signedDocx();
    expect((await readSignatures(docx(DOCUMENT, { 'word/styles.xml': strToU8('<x/>') })))[0].status).toBe('unknown');
    expect((await readSignatures(docx(DOCUMENT, { 'docProps/app.xml': strToU8('<x/>') })))[0].status).toBe('valid');
  });

  it('says what it cannot verify, and finds nothing in an unsigned file', async () => {
    const make = await signedOdt('urn:example:unknown-method');
    expect((await readSignatures(make()))[0]).toMatchObject({ signer: 'Erika Mustermann', status: 'unknown' });
    expect(await readSignatures(zipSync({ 'content.xml': strToU8(CONTENT) }))).toEqual([]);
  });
});
