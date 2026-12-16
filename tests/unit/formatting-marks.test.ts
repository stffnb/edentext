// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { buildDecorations } from '../../src/lib/editor/extensions/formattingMarks';

const schema = getSchema(extensions);

describe('formatting marks', () => {
  it('mark spaces, tabs, no-break spaces and hyphens, soft hyphens and line breaks', () => {
    const doc = schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, [
      schema.text('a b\tc d­e‑f'), schema.nodes.hardBreak.create(), schema.text('g'),
    ]));
    const set = buildDecorations(doc);
    const found = set.find().map((d) => (d.spec.key === 'br' ? 'br' : (d as unknown as { type: { attrs: { class: string } } }).type.attrs.class));
    expect(found).toEqual(['pm-space-mark', 'pm-tab-mark', 'pm-nbsp-mark', 'pm-shy-mark', 'pm-nbhyphen-mark', 'br']);
  });
});
