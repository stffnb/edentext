import { describe, expect, it } from 'vitest';
import { legacyKey, wordPasswordMatches, wordProtectionAttrs } from '../../src/lib/crypto/wordProtection';

describe('DOCX protection hash', () => {
  // ECMA-376 Part 4's own example: "Example" gives the key 0x64CEED7E.
  it('derives the legacy key of the specification\'s example', () => {
    expect(legacyKey('Example')).toBe(0x64CEED7E);
    expect(legacyKey('')).toBe(0);
  });

  it('checks a password against the hash it wrote, in either spelling of the attributes', () => {
    const attrs = wordProtectionAttrs('Geheim', new Uint8Array(16).fill(7));
    expect(attrs).toContain('w:cryptAlgorithmSid="14"');
    expect(wordPasswordMatches(attrs, 'Geheim')).toBe(true);
    expect(wordPasswordMatches(attrs, 'geheim')).toBe(false);
    const newer = attrs.replace('w:hash=', 'w:hashValue=').replace('w:salt=', 'w:saltValue=')
      .replace('w:cryptSpinCount=', 'w:spinCount=').replace('w:cryptAlgorithmSid="14"', 'w:algorithmName="SHA-512"');
    expect(wordPasswordMatches(newer, 'Geheim')).toBe(true);
    // Only the first fifteen characters count.
    const long = wordProtectionAttrs('abcdefghijklmnopq');
    expect(wordPasswordMatches(long, 'abcdefghijklmnoXYZ')).toBe(true);
  });
});
