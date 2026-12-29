// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { afterEach, describe, expect, it } from 'vitest';
import { Editor, Mark, Node } from '@tiptap/core';
import * as Y from 'yjs';
import { extensions } from '../../src/lib/editor/extensions';
import { attachYjsUndo, type YjsUndo } from '../../src/lib/editor/undoYjs';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

// Two in a shared session, one with a newer version: what the older one cannot show must
// stay for the other, whatever the older one types meanwhile.
const Callout = Node.create({ name: 'callout', group: 'block', content: 'inline*', renderHTML: () => ['aside', 0] });
const Badge = Node.create({ name: 'badge', group: 'inline', inline: true, atom: true, renderHTML: () => ['b'] });
const Sparkle = Mark.create({ name: 'sparkle', renderHTML: () => ['i', 0] });
const P = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const live: { ed: Editor; undo: YjsUndo }[] = [];
afterEach(() => { for (const c of live.splice(0)) { c.undo.detach(); c.ed.destroy(); } });

type Wire = { ed: Editor; undo: YjsUndo; ydoc: Y.Doc };
const settle = () => new Promise((r) => setTimeout(r, 20));
function pair(): [Wire, Wire] {
  const start = { type: 'doc', content: [P('Alpha.'), P('Beta.')] };
  const make = (more: (Node | Mark)[], from?: Wire): Wire => {
    const ed = new Editor({ extensions: [...extensions, ...more], content: start }), ydoc = new Y.Doc();
    if (from) Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(from.ydoc), 'relay');
    const c = { ed, ydoc, undo: attachYjsUndo(ed, ydoc, undefined, () => !from) };
    live.push(c);
    return c;
  };
  const a = make([Callout, Badge, Sparkle]), b = make([], a);
  a.ydoc.on('update', (u: Uint8Array, o: unknown) => { if (o !== 'relay') Y.applyUpdate(b.ydoc, u, 'relay'); });
  b.ydoc.on('update', (u: Uint8Array, o: unknown) => { if (o !== 'relay') Y.applyUpdate(a.ydoc, u, 'relay'); });
  return [a, b];
}

const CASES: [string, (ed: Editor) => void, string][] = [
  ['a block', (ed) => ed.commands.insertContentAt(8, { type: 'callout', content: [{ type: 'text', text: 'New' }] }), 'callout'],
  ['an inline node', (ed) => ed.commands.insertContentAt(3, { type: 'badge' }), 'badge'],
  ['a mark', (ed) => ed.chain().setTextSelection({ from: 2, to: 4 }).setMark('sparkle').run(), 'sparkle'],
];

describe('a shared session with an older version', () => {
  it.each(CASES)('keeps %s only the newer one knows', async (_name, put, has) => {
    const [a, b] = pair();
    let paused = false;
    b.undo.onPause((p) => { paused = p; });
    put(a.ed);
    await settle();
    expect(paused).toBe(true);
    b.ed.commands.insertContentAt(1, 'typed');
    b.ed.commands.undo();
    await settle();
    a.ed.commands.insertContentAt(1, 'on ');
    await settle();
    expect(JSON.stringify(a.ed.getJSON())).toContain(has);
    expect(a.ed.state.doc.textContent).toContain('Beta.');
    expect(a.ed.state.doc.textContent).toContain('on ');
    a.ed.commands.setContent({ type: 'doc', content: [P('Known again.')] });
    await settle();
    expect(paused).toBe(false);
    expect(b.ed.state.doc.textContent).toBe(a.ed.state.doc.textContent);
  });

  it('keeps a value of another kind in an attribute', async () => {
    const [a, b] = pair();
    for (const [name, value] of [['textAlign', { x: 1 }], ['indent', 'wide'], ['styleName', 7]] as [string, unknown][]) {
      const el = a.ydoc.getXmlFragment('body').get(0) as Y.XmlElement;
      el.setAttribute(name, value as string);
      await settle();
      b.ed.commands.insertContentAt(1, 'b');
      await settle();
      expect((a.ydoc.getXmlFragment('body').get(0) as Y.XmlElement).getAttribute(name)).toEqual(value);
    }
    expect(a.ed.state.doc.textContent).toBe('bbbAlpha.Beta.');
  });

  it('is refused where the versions are alike and the schemas are not, and takes one that names none', async () => {
    const { markApp, sameApp } = await import('../../src/lib/collab/session');
    const [a, b] = pair(), meta = new Y.Doc().getMap('meta');
    markApp(meta, a.ed.schema);
    expect([sameApp(meta, a.ed.schema), sameApp(meta, b.ed.schema)]).toEqual([true, false]);
    meta.delete('schema');
    expect(sameApp(meta, b.ed.schema)).toBe(true);
    meta.set('version', '0.1.0');
    expect(sameApp(meta, b.ed.schema)).toBe(false);
  });
});
