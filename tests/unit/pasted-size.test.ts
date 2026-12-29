// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, expect, it } from 'vitest';
import { generateJSON } from '@tiptap/core';
import { buildDocx } from '../../src/lib/export/docx';
import { extensions } from '../../src/lib/editor/extensions';

describe('a pasted size beyond any file', () => {
  it('is held where a DOCX can still be written', async () => {
    const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
    const html = `<p><img src="${src}" width="1000000000" height="1000000000"></p><p><img src="${src}" width="96" height="48" data-z-index="251658240"></p>`;
    const json = generateJSON(html, extensions);
    expect((await buildDocx(json)).length).toBeGreaterThan(0);
    const pictures = JSON.stringify(json);
    expect(pictures).toContain('"width":96,"height":48');
    expect(pictures).toContain('"zIndex":251658240');
  });
});
