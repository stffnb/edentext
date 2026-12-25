// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import * as Y from 'yjs';
import { updateYFragment } from '@tiptap/y-tiptap';
import { withMarks } from './yjsMarks';

type Text = PMNode[];
type Mapping = Map<Y.AbstractType<any>, PMNode | Text>;

// A node's children as y-tiptap pairs them with an element's: a run of text is one.
function childrenOf(node: PMNode): (PMNode | Text)[] {
  const out: (PMNode | Text)[] = [];
  node.forEach((c) => {
    const last = out.at(-1);
    if (!c.isText) out.push(c);
    else if (Array.isArray(last)) last.push(c);
    else out.push([c]);
  });
  return out;
}

const textOf = (y: Y.XmlText): string => (y.toDelta() as { insert: unknown }[]).map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('');

const forget = (mapping: Mapping, type: Y.AbstractType<any>): void => {
  mapping.delete(type);
  if (type instanceof Y.XmlElement) for (const c of type.toArray()) forget(mapping, c as Y.AbstractType<any>);
};

const shellOf = (p: PMNode | Text): Y.XmlElement | Y.XmlText => {
  if (Array.isArray(p)) return new Y.XmlText();
  const shell = new Y.XmlElement(p.type.name);
  for (const [k, v] of Object.entries(p.attrs)) if (v !== null) shell.setAttribute(k, v);
  return shell;
};

// Where children are told apart by what they are, not by where they stand: notes and leaves.
const keyed = (node: PMNode): boolean => node.type.name === 'noteSection' || node.inlineContent;

// A note and its anchor stay themselves with another number or text.
const sameNote = (y: Y.AbstractType<any>, p: PMNode | Text): boolean => y instanceof Y.XmlElement && !Array.isArray(p)
  && y.nodeName === p.type.name && /^note(Ref)?$/.test(y.nodeName) && y.getAttribute('id') === p.attrs.id;

type Gap = { y: number; p: number; old: number; now: number };
// What differs between the longest run of children both sides share, in order.
function gapsOf<A, B>(ys: A[], ps: B[], same: (y: A, p: B) => boolean): Gap[] {
  const n = ys.length, m = ps.length, w = m + 1;
  if (!n || !m || n * m > 250_000) return [{ y: 0, p: 0, old: n, now: m }];
  const eq = ys.map((y) => ps.map((p) => same(y, p)));
  const len = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i * w + j] = eq[i][j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
  const out: Gap[] = [];
  let i = 0, j = 0, y = 0, p = 0;
  const close = () => { if (i > y || j > p) out.push({ y, p, old: i - y, now: j - p }); };
  while (i < n && j < m) {
    if (eq[i][j]) { close(); y = ++i; p = ++j; } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++; else j++;
  }
  i = n; j = m;
  close();
  return out;
}

/**
 * Before y-tiptap writes `node`: children that only came or only went are put in or taken out at
 * their place. It would write one of two leaves side by side (pictures, note anchors) over the
 * other, and an undo of either author would reach the wrong one. Returns whether any were.
 */
export function alignChildren(ydoc: Y.Doc, el: Y.XmlFragment, node: PMNode, meta: { mapping: Mapping }): boolean {
  const { mapping } = meta;
  const ys = el.toArray() as Y.AbstractType<any>[], ps = childrenOf(node);
  const same = (y: Y.AbstractType<any>, p: PMNode | Text): boolean => {
    const known = mapping.get(y);
    // Text by its letters: y-tiptap writes another format in place.
    if (Array.isArray(p)) return y instanceof Y.XmlText && textOf(y) === p.map((n) => n.text).join('');
    return !!known && !Array.isArray(known) && (known === p || withMarks(known) === p);
  };
  const least = Math.min(ys.length, ps.length);
  let left = 0, right = 0;
  while (left < least && same(ys[left], ps[left])) left++;
  while (left + right < least && same(ys[ys.length - 1 - right], ps[ps.length - 1 - right])) right++;
  const old = ys.length - left - right, now = ps.length - left - right;
  const gaps = keyed(node) ? gapsOf(ys.slice(left, left + old), ps.slice(left, left + now), (y, p) => same(y, p) || sameNote(y, p)) : [{ y: 0, p: 0, old, now }];
  // y-tiptap pairs what is left by its place, so every gap has to come out even.
  const uneven = gaps.filter((g) => g.old !== g.now);
  if (uneven.length && uneven.every((g) => !g.old || (!g.now && ys.slice(left + g.y, left + g.y + g.old).every((y) => y instanceof Y.XmlElement)))) {
    for (const g of uneven.reverse()) {
      if (g.old) {
        for (const y of ys.slice(left + g.y, left + g.y + g.old)) forget(mapping, y);
        el.delete(left + g.y, g.old);
        continue;
      }
      const shells = ps.slice(left + g.p, left + g.p + g.now).map(shellOf);
      el.insert(left + g.y, shells);
      // One with children is filled, and mapped, as y-tiptap writes its parent.
      shells.forEach((shell, i) => { const p = ps[left + g.p + i]; if (!Array.isArray(p) && !p.childCount) mapping.set(shell, p); });
    }
    return true;
  }
  let any = false;
  if (old === now) {
    for (let i = left; i < left + old; i++) {
      const y = ys[i], p = ps[i];
      if (!(y instanceof Y.XmlElement) || Array.isArray(p) || y.nodeName !== p.type.name || same(y, p) || !alignChildren(ydoc, y, p, meta)) continue;
      // y-tiptap maps an element equal by now without mapping what it holds.
      updateYFragment(ydoc, y, p, meta as never);
      any = true;
    }
  }
  return any;
}
