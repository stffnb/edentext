// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openAccept } from '../../src/lib/import/fileType';
import { sharedText } from '../../src/lib/import/shareTarget';

describe('share target', () => {
  it('offers the app for every document it opens, and for pictures', () => {
    const { share_target } = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
    const { accept } = share_target.params.files[0];
    expect(accept).toEqual(expect.arrayContaining([...openAccept().split(','), 'image/*']));
  });

  it.each([
    [['Page', 'https://a.example/', ''], 'Page\nhttps://a.example/'],
    [['Page', 'Page https://a.example/', 'https://a.example/'], 'Page https://a.example/'],
    [['', 'Read this', 'https://a.example/'], 'Read this\nhttps://a.example/'],
    [['', ' ', ''], ''],
  ])('joins title, text and address %j', ([title, text, url], joined) => {
    expect(sharedText(title, text, url)).toBe(joined);
  });
});
