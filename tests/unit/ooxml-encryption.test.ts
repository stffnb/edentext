// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { ecb } from '@noble/ciphers/aes.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { readCfb, writeCfb } from '../../src/lib/crypto/cfb';
import { encryptOoxml, decryptOoxml } from '../../src/lib/crypto/ooxml';
import { decryptPackage, isProtected, WRONG_PASSWORD, UNSUPPORTED_ENCRYPTION } from '../../src/lib/crypto/protect';
import { unsupportedType } from '../../src/lib/import/fileType';

const PW = 'geheim123';

function plainDocx(text = 'Hello'): Uint8Array {
  return zipSync({
    '[Content_Types].xml': [strToU8('<?xml version="1.0"?><Types/>'), { level: 6 }],
    '_rels/.rels': [strToU8('<?xml version="1.0"?><Relationships/>'), { level: 6 }],
    'word/document.xml': [strToU8(`<?xml version="1.0"?><w:document><w:body>${text}</w:body></w:document>`), { level: 6 }],
  });
}

// The older standard encryption, which is what LibreOffice writes for .docx: one
// AES-ECB key from an iterated SHA-1, and a verifier instead of an authenticated mode.
function standardEncrypted(password: string, plain: Uint8Array): Uint8Array {
  const concat = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  const le32 = (v: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; };
  const utf16 = (t: string) => { const b = new Uint8Array(t.length * 2); const d = new DataView(b.buffer); for (let i = 0; i < t.length; i++) d.setUint16(i * 2, t.charCodeAt(i), true); return b; };
  const salt = new Uint8Array(16).fill(9);
  let h = sha1(concat(salt, utf16(password)));
  for (let i = 0; i < 50_000; i++) h = sha1(concat(le32(i), h));
  h = sha1(concat(h, le32(0)));
  const block = (pad: number) => { const b = new Uint8Array(64).fill(pad); for (let i = 0; i < h.length; i++) b[i] = h[i] ^ pad; return sha1(b); };
  const key = concat(block(0x36), block(0x5c)).subarray(0, 32);
  const encrypt = (data: Uint8Array) => ecb(key, { disablePadding: true }).encrypt(data);

  const verifier = new Uint8Array(16).fill(4);
  const info = new Uint8Array(8 + 4 + 32 + 4 + 16 + 16 + 4 + 32);
  const view = new DataView(info.buffer);
  view.setUint16(0, 3, true); view.setUint16(2, 2, true); view.setUint32(4, 0x24, true);
  view.setUint32(8, 32, true);          // header size
  view.setUint32(12 + 8, 0x6610, true); // AES-256
  view.setUint32(12 + 16, 256, true);   // key size in bits
  const at = 12 + 32;
  view.setUint32(at, 16, true);
  info.set(salt, at + 4);
  info.set(encrypt(verifier), at + 20);
  view.setUint32(at + 36, 20, true);
  info.set(encrypt(new Uint8Array(32).map((_, i) => sha1(verifier)[i] ?? 0)), at + 40);

  const padded = new Uint8Array(Math.ceil(plain.length / 16) * 16);
  padded.set(plain);
  const stream = new Uint8Array(8 + padded.length);
  new DataView(stream.buffer).setBigUint64(0, BigInt(plain.length), true);
  stream.set(encrypt(padded), 8);
  return writeCfb([['EncryptionInfo', info], ['EncryptedPackage', stream]]);
}

describe('OOXML standard encryption', () => {
  it('reads a package encrypted the older way', async () => {
    const plain = plainDocx('Standard');
    const files = unzipSync(await decryptOoxml(standardEncrypted(PW, plain), PW));
    expect(strFromU8(files['word/document.xml'])).toContain('Standard');
  });

  it('rejects a wrong password by its verifier', async () => {
    await expect(decryptOoxml(standardEncrypted(PW, plainDocx()), 'falsch')).rejects.toThrow(WRONG_PASSWORD);
  });
});

describe('OOXML agile encryption', () => {
  it('round-trips a package', async () => {
    const encrypted = await encryptOoxml(plainDocx('Round trip'), PW);
    const files = unzipSync(await decryptOoxml(encrypted, PW));
    expect(strFromU8(files['word/document.xml'])).toContain('Round trip');
  });

  it('writes the two streams a reader looks for', async () => {
    const streams = readCfb(await encryptOoxml(plainDocx(), PW));
    expect([...streams.keys()].sort()).toEqual(['EncryptedPackage', 'EncryptionInfo']);
    const info = streams.get('EncryptionInfo')!;
    const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
    expect(view.getUint16(0, true)).toBe(4); // agile
    expect(view.getUint16(2, true)).toBe(4);
    const xml = new TextDecoder().decode(info.subarray(8));
    expect(xml).toContain('spinCount="100000"');
    expect(xml).toContain('hashAlgorithm="SHA512"');
    expect(xml).toContain('cipherChaining="ChainingModeCBC"');
    expect(xml).toContain('keyBits="256"');
    expect(xml).toContain('<dataIntegrity');
    // The stream opens with the plain package's length.
    const stream = streams.get('EncryptedPackage')!;
    const size = new DataView(stream.buffer, stream.byteOffset, stream.byteLength).getBigUint64(0, true);
    expect(Number(size)).toBe(plainDocx().length);
  });

  it('rejects a wrong password', async () => {
    const encrypted = await encryptOoxml(plainDocx(), PW);
    await expect(decryptOoxml(encrypted, 'falsch')).rejects.toThrow(WRONG_PASSWORD);
  });

  it('rejects a package modified after encryption', async () => {
    const encrypted = await encryptOoxml(plainDocx(), PW);
    const streams = readCfb(encrypted);
    const packageBytes = streams.get('EncryptedPackage')!;
    packageBytes[packageBytes.length - 1] ^= 1;
    const tampered = writeCfb([['EncryptionInfo', streams.get('EncryptionInfo')!], ['EncryptedPackage', packageBytes]]);
    await expect(decryptOoxml(tampered, PW)).rejects.toThrow(WRONG_PASSWORD);
  });

  it('survives a package longer than one segment', async () => {
    const big = plainDocx('x'.repeat(20_000));
    expect(await decryptOoxml(await encryptOoxml(big, PW), PW)).toEqual(big);
  });

  it('refuses an encryption version it cannot read', async () => {
    const encrypted = await encryptOoxml(plainDocx(), PW);
    // RC4 CryptoAPI announces itself as version 4.2 with an RC4 algorithm id.
    const info = readCfb(encrypted).get('EncryptionInfo')!;
    new DataView(info.buffer, info.byteOffset, info.byteLength).setUint16(2, 3, true);
    const { writeCfb } = await import('../../src/lib/crypto/cfb');
    const broken = writeCfb([['EncryptionInfo', info], ['EncryptedPackage', readCfb(encrypted).get('EncryptedPackage')!]]);
    await expect(decryptOoxml(broken, PW)).rejects.toThrow(UNSUPPORTED_ENCRYPTION);
  });

  it.each([['header', 8], ['key', 12 + 16], ['salt', 12 + 32]])('refuses a standard header whose %s size is out of range', async (_name, at) => {
    const streams = readCfb(standardEncrypted(PW, plainDocx()));
    const info = streams.get('EncryptionInfo')!;
    new DataView(info.buffer, info.byteOffset, info.byteLength).setUint32(at, 0xfffffff0, true);
    const broken = writeCfb([['EncryptionInfo', info], ['EncryptedPackage', streams.get('EncryptedPackage')!]]);
    await expect(decryptOoxml(broken, PW)).rejects.toThrow(UNSUPPORTED_ENCRYPTION);
  });

  it.each([
    ['no package key', (x: string) => x.replace(/encryptedKeyValue="[^"]*"/, 'encryptedKeyValue=""'), 1e9],
    ['a cut-off header', () => '', 2],
  ])('names a damaged file with %s as unreadable, not by the cipher\'s own words', async (_name, change, keep) => {
    const streams = readCfb(await encryptOoxml(plainDocx(), PW));
    const info = streams.get('EncryptionInfo')!;
    const damaged = new Uint8Array([...info.subarray(0, 8), ...strToU8(change(strFromU8(info.subarray(8))))]).slice(0, keep);
    const file = writeCfb([['EncryptionInfo', damaged], ['EncryptedPackage', streams.get('EncryptedPackage')!]]);
    await expect(decryptPackage(file, PW)).rejects.toThrow(UNSUPPORTED_ENCRYPTION);
  });

  it('is seen as protected', async () => {
    expect(isProtected(await encryptOoxml(plainDocx(), PW))).toBe('ooxml');
    expect(isProtected(plainDocx())).toBe(null);
  });
});

// A legacy binary document is the same compound file as an encrypted package, so the
// streams it holds, and for other files their first bytes, say what was opened.
describe('files that are no package', () => {
  const text = (s: string, bom = false) => new Uint8Array([...(bom ? [0xef, 0xbb, 0xbf] : []), ...strToU8(s)]);
  const big = new Uint8Array(5000).fill(7);

  it('tells a legacy binary document from an encrypted package', async () => {
    const doc = writeCfb([['WordDocument', big], ['1Table', new Uint8Array(600)], ['\u0005SummaryInformation', new Uint8Array(200)]]);
    const xls = writeCfb([['Workbook', big]]);
    const encrypted = await encryptOoxml(plainDocx(), PW);
    expect([isProtected(doc), isProtected(xls), isProtected(encrypted)]).toEqual([null, null, 'ooxml']);
    expect([unsupportedType(doc), unsupportedType(xls), unsupportedType(encrypted), unsupportedType(plainDocx())])
      .toEqual(['doc', 'office', null, null]);
  });

  it.each([
    ['letter.doc', text('{\\rtf1\\ansi Hello}'), 'rtf'],
    ['page.html', text('\n<!DOCTYPE html><html><body>Hi</body></html>', true), 'html'],
    ['fragment.odt', text('<p>Hi</p>\n<body>x</body>'), 'html'],
    ['notes.md', text('# Title\n\nSome *text* — ü'), 'markdown'],
    ['notes.odt', text('Just text, ü and 中文'), 'text'],
    ['flat.fodt', text('<?xml version="1.0"?>\n<office:document xmlns:office="x">'), 'fodt'],
    ['scan.pdf', text('%PDF-1.7\n%âãÏÓ'), 'pdf'],
    ['wide.txt', new Uint8Array([0xff, 0xfe, ...[...'Hello'].flatMap((c) => [c.charCodeAt(0), 0])]), 'text'],
    ['random.bin', new Uint8Array([0x00, 0x13, 0xff, 0x00, 0x42]), null],
  ])('names %s by its content', (name, bytes, want) => {
    expect(unsupportedType(bytes, name)).toBe(want);
  });
});
