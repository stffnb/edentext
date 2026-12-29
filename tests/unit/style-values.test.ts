// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { getSchema } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { rtfDocument } from '../../src/lib/export/rtf';
import { asFillGradient, asShapeShadow, isShapeKind } from '../../src/lib/utils/shapes';
import { builtinStyleSheet, styleCss, type Style } from '../../src/lib/styles/styleSheet';
import { tableStyleCss, previewCellCss, type TableStyle } from '../../src/lib/styles/tableStyles';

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

// What a check may let through: a number, colour, border, quote, bracket or keyword, then more.
const HEADS = ['1', '1)', '1cm', '#ffffff', 'red', '1pt solid #ff0000', 'min:1pt', 'left', 'x"', "x'", 'x\\'];
const GRADIENT = (v: unknown) => [{ angle: v, stops: [{ pos: 0, color: '#ffffff' }, { pos: 1, color: '#000000' }] }, { angle: 0, stops: [{ pos: v, color: v }, { pos: 1, color: v }] }];
const SHADOW = (v: unknown) => [{ x: v, y: v, blur: v, opacity: v, color: '#000000' }, { x: 1, y: 1, blur: 1, opacity: 1, color: v }];
// An object that answers `v` to every name, for attributes that hold one.
const every = (v: string) => new Proxy({}, { get: (_t, key) => (key === Symbol.toPrimitive || key === 'toString' ? () => v : typeof key === 'symbol' || key === 'toJSON' ? undefined : v) });
const isFixed = (el: Element) => (el as HTMLElement).style?.position === 'fixed';

it('lets no attribute of any node or mark add a declaration', () => {
  const serializer = DOMSerializer.fromSchema(schema), found = new Set<string>();
  for (const [name, type] of [...Object.entries(schema.nodes), ...Object.entries(schema.marks)]) {
    if (name === 'text') continue;
    for (const attr of Object.keys(type.spec.attrs ?? {})) for (const head of HEADS) {
      const v = `${head};position:fixed;x:`;
      for (const value of [v, every(v), ...GRADIENT(v), ...SHADOW(v)]) {
        let el: HTMLElement;
        try {
          el = serializer.serializeNode('contentMatch' in type ? type.create({ [attr]: value }) : schema.text('a', [type.create({ [attr]: value })])) as HTMLElement;
        } catch { continue; } // a value of the wrong kind altogether draws nothing
        if (el.nodeType === 1 && [el, ...el.querySelectorAll('*')].some(isFixed)) found.add(`${name}.${attr}`);
      }
    }
  }
  expect([...found]).toEqual([]);
});

// What a stored document may hold where a text, a number or an object of another shape is due.
const WRONG = [5, true, 'x', 'constructor', {}, [], [null], { stops: 5, angle: 1 }, { angle: 1, stops: [null, null] }, { color: 5 }];

// A throw while drawing leaves the user without the document, at every reload.
it('draws every node and mark whatever one of its attributes holds', () => {
  const serializer = DOMSerializer.fromSchema(schema), found = new Set<string>();
  for (const [name, type] of [...Object.entries(schema.nodes), ...Object.entries(schema.marks)]) {
    if (name === 'text') continue;
    for (const attr of Object.keys(type.spec.attrs ?? {})) for (const value of WRONG) {
      try {
        serializer.serializeNode('contentMatch' in type ? type.createAndFill({ [attr]: value })! : schema.text('a', [type.create({ [attr]: value })]));
      } catch (e) { found.add(`${name}.${attr}: ${(e as Error).message}`); }
    }
  }
  expect([...found]).toEqual([]);
});
it('takes no other object for a shape, a gradient or a shadow', () => {
  for (const v of WRONG) expect([isShapeKind(v), asFillGradient(v), asShapeShadow(v)]).toEqual([false, null, null]);
});
it('saves a font, a size, a link and a shape of the wrong structure', async () => {
  const styled = (attrs: Record<string, unknown>, type = 'textStyle') => ({ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type, attrs }] }] });
  const box = (attrs: Record<string, unknown>) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs, content: [{ type: 'paragraph' }] }] });
  const margins = { top: 2, right: 2, bottom: 2, left: 2 }, found = new Set<string>();
  for (const v of WRONG) for (const block of [styled({ fontFamily: v }), styled({ fontFamilyAsian: v }), styled({ fontSize: v }), styled({ href: v }, 'link'), box({ shapeKind: v }), box({ fillGradient: v }), box({ shadow: v }), box({ shapePath: v })]) {
    const doc = schema.nodeFromJSON({ type: 'doc', content: [block] });
    for (const [n, save] of Object.entries([() => buildOdt(doc.toJSON(), margins, 'portrait'), () => buildDocx(doc.toJSON(), margins, 'portrait'), () => rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins }, { title: 'T' }, builtinStyleSheet())])) {
      try { await save(); } catch (e) { found.add(`${n} ${JSON.stringify(block.content[0])}: ${(e as Error).message}`); }
    }
  }
  expect([...found]).toEqual([]);
}, 60_000);

it('lets no value of a style add a declaration or a rule', () => {
  const source = readFileSync('src/lib/styles/styleSheet.ts', 'utf8');
  const keysOf = (type: string) => [...new RegExp(`export type ${type} = \\{\\n([\\s\\S]*?)\\n\\};`).exec(source)![1].matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
  const breaks = (css: string) => {
    const el = document.head.appendChild(document.createElement('style'));
    el.textContent = css;
    const rules = [...el.sheet!.cssRules] as CSSStyleRule[];
    el.remove();
    return rules.some((r) => r.style?.position === 'fixed' || r.selectorText === '.evil');
  };
  expect(breaks('a{} .evil{position:fixed}')).toBe(true);
  const found = new Set<string>();
  const look = { para: { spaceBefore: 1, borderTop: '1pt solid #ff0000', borderLeft: '1pt solid #ff0000' }, text: { bold: true } };
  for (const part of ['para', 'text', 'style'] as const) for (const key of keysOf({ para: 'ParaProps', text: 'TextProps', style: 'Style' }[part])) {
    if (['name', 'para', 'text'].includes(key)) continue;
    for (const head of HEADS) for (const v of [`${head};position:fixed;x:`, `${head}{} .evil{position:fixed} x`, `${head}} .evil{position:fixed} x{`]) for (const value of [v, every(v)]) {
      const style = { name: 'X', parent: null, next: null, para: { ...look.para }, text: { ...look.text } } as unknown as Style;
      Object.assign(part === 'style' ? style : style[part], { [key]: value });
      const table = { name: 'T', regions: { headerRow: { text: style.text, fill: value, borders: { top: value } } } } as unknown as TableStyle;
      const sheet = builtinStyleSheet();
      const css: (() => boolean)[] = [
        () => breaks(styleCss({ ...sheet, paragraph: { X: style }, character: {} })), () => breaks(styleCss({ ...sheet, paragraph: {}, character: { X: style } })),
        () => breaks(tableStyleCss({ T: table })), () => breaks(`a{${previewCellCss(table, 0, 0, 2, 2)}}`),
      ];
      for (const run of css) try { if (run()) found.add(`${part}.${key}`); } catch { /* not a string where one is due */ }
    }
  }
  expect([...found]).toEqual([]);
}, 60_000);
