// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js';

// The password hash of a DOCX w:documentProtection (ECMA-376 Part 4 §2.15.1.28 and its
// implementation notes): the legacy 32-bit key of the first 15 characters, its bytes reversed
// as eight hex digits, hashed in UTF-16LE after the salt, then once per spin with the counter after.

const INITIAL_CODE = [0xE1F0, 0x1D0F, 0xCC9C, 0x84C0, 0x110C, 0x0E10, 0xF1CE, 0x313E, 0x1872, 0xE139, 0xD40F, 0x84F9, 0x280C, 0xA96A, 0x4EC3];
const MATRIX = [
  [0xAEFC, 0x4DD9, 0x9BB2, 0x2745, 0x4E8A, 0x9D14, 0x2A09], [0x7B61, 0xF6C2, 0xFDA5, 0xEB6B, 0xC6F7, 0x9DCF, 0x2BBF],
  [0x4563, 0x8AC6, 0x05AD, 0x0B5A, 0x16B4, 0x2D68, 0x5AD0], [0x0375, 0x06EA, 0x0DD4, 0x1BA8, 0x3750, 0x6EA0, 0xDD40],
  [0xD849, 0xA0B3, 0x5147, 0xA28E, 0x553D, 0xAA7A, 0x44D5], [0x6F45, 0xDE8A, 0xAD35, 0x4A4B, 0x9496, 0x390D, 0x721A],
  [0xEB23, 0xC667, 0x9CEF, 0x29FF, 0x53FE, 0xA7FC, 0x5FD9], [0x47D3, 0x8FA6, 0x0F6D, 0x1EDA, 0x3DB4, 0x7B68, 0xF6D0],
  [0xB861, 0x60E3, 0xC1C6, 0x93AD, 0x377B, 0x6EF6, 0xDDEC], [0x45A0, 0x8B40, 0x06A1, 0x0D42, 0x1A84, 0x3508, 0x6A10],
  [0xAA51, 0x4483, 0x8906, 0x022D, 0x045A, 0x08B4, 0x1168], [0x76B4, 0xED68, 0xCAF1, 0x85C3, 0x1BA7, 0x374E, 0x6E9C],
  [0x3730, 0x6E60, 0xDCC0, 0xA9A1, 0x4363, 0x86C6, 0x1DAD], [0x3331, 0x6662, 0xCCC4, 0x89A9, 0x0373, 0x06E6, 0x0DCC],
  [0x1021, 0x2042, 0x4084, 0x8108, 0x1231, 0x2462, 0x48C4],
];

/** The legacy key: high word from the encryption matrix, low word the XOR verifier. */
export function legacyKey(password: string): number {
  const chars = Array.from({ length: Math.min(15, password.length) }, (_, i) => {
    const unit = password.charCodeAt(i);
    return (unit & 0xFF) || (unit >> 8) & 0xFF;
  });
  if (!chars.length) return 0;
  let high = INITIAL_CODE[chars.length - 1];
  chars.forEach((ch, i) => {
    MATRIX[15 - chars.length + i].forEach((xor, bit) => { if ((ch >> bit) & 1) high ^= xor; });
  });
  let low = 0;
  const rotate = (v: number) => ((v & 0x4000) ? 1 : 0) | ((v << 1) & 0x7FFF);
  for (let i = chars.length - 1; i >= 0; i--) low = rotate(low) ^ chars[i];
  low = (rotate(low) ^ chars.length ^ 0xCE4B) & 0xFFFF;
  return ((high << 16) | low) >>> 0;
}

const HASHES: Record<string, (b: Uint8Array) => Uint8Array> = { 'SHA-1': sha1, 'SHA-256': sha256, 'SHA-384': sha384, 'SHA-512': sha512 };
const SIDS: Record<string, string> = { 4: 'SHA-1', 12: 'SHA-256', 13: 'SHA-384', 14: 'SHA-512' };

type Hash = (b: Uint8Array) => Uint8Array;

function firstHash(h: Hash, password: string, salt: Uint8Array): Uint8Array {
  const key = legacyKey(password);
  const hex = password ? [0, 8, 16, 24].map((s) => ((key >>> s) & 0xFF).toString(16).toUpperCase().padStart(2, '0')).join('') : '';
  return h(concat(salt, Uint8Array.from([...hex].flatMap((c) => [c.charCodeAt(0), 0]))));
}

function spin(h: Hash, hash: Uint8Array, from: number, to: number): Uint8Array {
  const counter = new Uint8Array(4);
  for (let i = from; i < to; i++) {
    new DataView(counter.buffer).setUint32(0, i, true);
    hash = h(concat(hash, counter));
  }
  return hash;
}

export function wordHash(password: string, salt: Uint8Array, spinCount: number, algorithm = 'SHA-512'): Uint8Array {
  const h = HASHES[algorithm];
  return spin(h, firstHash(h, password, salt), 0, spinCount);
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The protection attributes a password gives, after `w:edit` and `w:enforcement`, as Word writes them. */
export function wordProtectionAttrs(password: string, salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16))): string {
  const spin = 100000;
  return ' w:cryptProviderType="rsaAES" w:cryptAlgorithmClass="hash" w:cryptAlgorithmType="typeAny" w:cryptAlgorithmSid="14"'
    + ` w:cryptSpinCount="${spin}" w:hash="${b64(wordHash(password, salt, spin))}" w:salt="${b64(salt)}"`;
}

/** Whether a protection's attributes (as read from the file) hold a hash at all. */
export function wordHasHash(attrs: string): boolean {
  return /\bw:(hash|hashValue)="[^"]+"/.test(attrs);
}

// The format allows ten million rounds, several seconds; the page gets a turn between slices.
const SLICE = 100_000;

/** Whether `password` opens the hash in these attributes, in either the older or the newer spelling. */
export async function wordPasswordMatches(attrs: string, password: string): Promise<boolean> {
  const get = (n: string) => new RegExp(`\\bw:${n}="([^"]*)"`).exec(attrs)?.[1];
  const hash = get('hashValue') ?? get('hash');
  const salt = get('saltValue') ?? get('salt');
  const rounds = Number(get('spinCount') ?? get('cryptSpinCount') ?? 0);
  const algorithm = get('algorithmName') ?? SIDS[get('cryptAlgorithmSid') ?? '4'];
  if (!hash || salt == null || !HASHES[algorithm] || !(rounds >= 0 && rounds <= 10_000_000)) return false;
  try {
    const h = HASHES[algorithm];
    let value = firstHash(h, password, unb64(salt));
    for (let at = 0; at < rounds; at += SLICE) {
      if (at) await new Promise((done) => setTimeout(done));
      value = spin(h, value, at, Math.min(at + SLICE, rounds));
    }
    return b64(value) === hash;
  } catch {
    return false;
  }
}
