# Digital signatures

The editor cannot sign (a browser app holds no private keys and no certificate store), but
it reads and checks the signatures of an opened file, and says so before a save drops them.

## Reading and checking (`import/signatures.ts`)

`readSignatures(bytes)` looks for `META-INF/documentsignatures.xml` (ODF) and
`_xmlsignatures/*.xml` (OOXML); an unsigned package costs one central-directory scan. Each
XMLDSig `Signature` is checked with WebCrypto:

- **References**: each `Reference` digest (SHA-1/256/384/512). A package part is read from
  the zip (OOXML's `/part?ContentType=…` form included); an XML part with a C14N transform is
  canonicalized first; OPC's `RelationshipTransform` keeps the named relationships, sorted by
  Id with `TargetMode` spelt out, then C14N. A `#id` reference (XAdES signed properties, the
  OOXML package object) is the element as a document subset; an OOXML package object's
  `Manifest` references are checked as well.
- **Signature value**: the canonical `SignedInfo`, verified with the public key of the
  embedded X.509 certificate (`readCertificate`, a minimal DER reader for the key and the
  subject's common name): RSA PKCS#1 v1.5 or ECDSA (P-256/384/521), SHA-1 to SHA-512.
- `canonicalize` implements inclusive Canonical XML 1.0 (also taken for 1.1, which differs
  only around `xml:base`) and exclusive C14N, both without comments.

The result per signature is the signer (certificate CN, else O, else e-mail), the signing
time (XAdES `SigningTime`, ODF `dc:date`, OOXML `SignatureTime`) and a status: `valid`
(digests and signature match), `changed` (a digest or the signature value does not), or
`unknown` (an algorithm, transform or reference target this check does not follow).

## In the app

`applyImport` starts the check in the background after the document is loaded (guarded by
`documentEpoch`). A signed file shows a status bar button (Signed / Signature broken /
Signed, not checked) whose title and click give the details as a notice; the notice also
appears once on open. The first Save or Save As of a signed document asks first, since the
written file carries no signature (it would no longer match); after a save the marker goes.

`tests/unit/signatures.test.ts` signs a tiny ODF package (RSA) and OOXML package (ECDSA,
manifest and relationship transform) with a throwaway key and a self-made certificate; the
canonical forms are written out by hand, and the C14N specification's example 3.3 checks the
canonicalizer.

## Limits

- "Valid" means intact, not trusted: no certificate chain, revocation or expiry check, no
  timestamp validation. The texts say so.
- Not checked against files signed by LibreOffice or Word (no such documents in the tests);
  macro signatures are ignored.
- A signature has to cover every ODF entry outside `META-INF/` and every OOXML part under
  `word/`; one that leaves such a part out (or sits beside one added later) is `unknown`,
  never `valid`. The archive is read within the import limits.
- No signing, and no signature survives a save.
