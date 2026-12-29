// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';

const schema = getSchema(extensions);
const styleOf = (n: Parameters<DOMSerializer['serializeNode']>[0]) => {
  const el = DOMSerializer.fromSchema(schema).serializeNode(n) as HTMLElement;
  return [el, ...el.querySelectorAll('*')].map((e) => e.getAttribute('style') ?? '').join(';');
};

// A value written into a style adds no declaration of its own.
it.each(['1; position:fixed', '1; position:fixed; x:'])('keeps %j out of the style', (v) => {
  for (const attrs of [{ count: v }, { gapCm: v }]) expect(styleOf(schema.nodes.columns.create(attrs))).not.toContain('position');
  expect(styleOf(schema.nodes.note.create({ textAlign: v }))).not.toContain('position');
  expect(styleOf(schema.text('a', [schema.marks.textStyle.create({ fontWeight: v })]))).not.toContain('position');
});
it('keeps the values it knows', () => {
  expect(styleOf(schema.nodes.columns.create({ count: 3, gapCm: 0.8 }))).toMatch(/column-count: ?3; ?column-gap: ?0\.8cm/);
  expect(styleOf(schema.nodes.note.create({ textAlign: 'center' }))).toContain('center');
  expect(styleOf(schema.text('a', [schema.marks.textStyle.create({ fontWeight: 'normal' })]))).toContain('normal');
});
