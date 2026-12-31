// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { AllSelection, Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Mapping, ReplaceStep, type Step } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from '../undo';
import { removedSections, sectionOpenerIn, sectionOpeners, sectionSpot } from '../../utils/sectionOpener';
import type { HfSet } from '../../storage/headerFooter';
import { takeStateSteps } from './stateHistory';

/** Meta of an edit that lifts the blocks `from`…`to` out and puts them back elsewhere. They
 *  keep their page setup; with `into`, a block of the section they join, only whole sections do. */
export const MOVED_BLOCKS = 'movedBlocks';
export type MovedBlocks = { from: number; to: number; into?: number };

/** Meta of an edit that opens a section or sets how one begins: the page setups of all sections past the first after it. */
export const SECTION_SETUP = 'sectionSetup';

/** One section after a move: whose page setup it shows, whether it was cut off that section
 *  (it counts on, without a first page of its own), and whether it stood after the one before already. */
export type SectionPart = { section: number; copy: boolean; beside: boolean };
type Rearranged = { steps: Step[]; joined: number[] };
type Options = { onOpened: (sections: HfSet[]) => Step[]; onRemoved: (sections: number[]) => Step[]; onMoved: (parts: SectionPart[], count: number, join: boolean) => Rearranged };

const skipped = (tr: Transaction) => !tr.docChanged || isUndoRedo(tr) || !!tr.getMeta(ySyncPluginKey);
const inMove = ({ attrs: { revMark } }: PMNode) => !!(revMark?.insertion?.moveId ?? revMark?.deletion?.moveId);
const breaksPage = (node: PMNode) => node.attrs.breakBefore === 'page';
type Section = { from: number; to: number; opener: PMNode | null };

function sectionsOf(doc: PMNode): Section[] {
  const at = sectionOpeners(doc);
  const end = doc.lastChild?.type.name === 'noteSection' ? doc.content.size - doc.lastChild.nodeSize : doc.content.size;
  return [{ top: 0, node: null }, ...at].map((o, i) => ({ from: o.top, to: at[i]?.top ?? end, opener: o.node }));
}

// Whether an edit took whole sections out, all others beginning where they did: their page
// setups go with them. Any other lost break joins two sections (`removedSections`).
function emptied(tr: Transaction, was: Section[]): Section[] {
  const after = new Set(sectionOpeners(tr.doc).map((o) => o.top));
  const gone = was.filter((s) => s.to > s.from && tr.mapping.map(s.from, -1) === tr.mapping.map(s.to, 1));
  const left = was.filter((s) => !gone.includes(s));
  return gone.length && left.some((s) => s.to > s.from) && left.every((s) => !s.opener || after.has(tr.mapping.map(s.from, 1))) ? gone : [];
}

// Whether an edit deleted text, not just what stood between two sections. A document put in
// place of the whole one brings its own setups, unlike what is typed over Select All.
const cutsText = (tr: Transaction, old: EditorState) => !skipped(tr) && tr.steps.some((step, i) => {
  if (!(step instanceof ReplaceStep)) return false;
  if (step.to - step.from === tr.docs[i].content.size && (tr.getMeta('preventUpdate') !== undefined || !(old.selection instanceof AllSelection))) return false;
  let found = false;
  tr.docs[i].nodesBetween(step.from, step.to, (node) => { found ||= node.isInline || node.isAtom; return !found; });
  return found;
});

// A section opened inside another one: a part of it, with the page setup it has.
function split(trs: readonly Transaction[], state: EditorState, was: Section[], onMoved: Options['onMoved']): Transaction | null {
  const maps = new Mapping(trs.flatMap((tr) => tr.mapping.maps));
  const kept = was.map((s) => (s.opener ? maps.mapResult(s.from, 1) : null));
  const parts: SectionPart[] = [{ section: 0, copy: false, beside: true }];
  for (const { top } of sectionOpeners(state.doc)) {
    const own = kept.findIndex((k) => !!k && !k.deleted && k.pos === top);
    parts.push({ section: own < 0 ? kept.findLastIndex((k) => !k || k.pos <= top) : own, copy: own < 0, beside: true });
  }
  const out = state.tr;
  for (const step of [...onMoved(parts, was.length, false).steps, ...takeStateSteps()]) out.step(step);
  return out.steps.length ? out : null;
}

// Puts a marker exactly where two neighbours' sections differ, each block in the section it
// was in, and has the app bring the page setups into that order.
function rearrange(trs: readonly Transaction[], state: EditorState, was: Section[], mover: Transaction | undefined, join: boolean, onMoved: Options['onMoved']): Transaction | null {
  const maps = trs.flatMap((t) => t.mapping.maps), back = new Mapping(maps).invert();
  const meta = mover?.getMeta(MOVED_BLOCKS) as MovedBlocks | undefined;
  const sectionAt = (pos: number) => Math.max(0, was.findLastIndex((s) => s.from <= pos));
  const inside = (s: Section) => !!meta && s.from >= meta.from && s.to <= meta.to;
  let start = -1, done = 0;
  for (const tr of trs) for (const step of tr.steps) {
    done++;
    if (tr === mover && step instanceof ReplaceStep && step.slice.size > 0) start = new Mapping(maps.slice(done)).map(step.from, -1);
  }
  const size = meta ? meta.to - meta.from : 0;

  const blocks: { pos: number; node: PMNode; old: number; section: number; moved: boolean }[] = [];
  state.doc.forEach((node, pos) => {
    if (node.type.name === 'noteSection') return;
    const moved = start >= 0 && pos >= start && pos < start + size;
    // A block put in place of others is in the section where what it replaced began.
    const at = back.mapResult(pos, 1);
    const old = moved ? meta!.from + pos - start : at.deletedAcross ? back.map(pos, -1) : at.pos;
    let section = sectionAt(old);
    if (moved && meta!.into != null && !inside(was[section])) section = sectionAt(meta!.into);
    // A block that can carry no marker stays with the one before it.
    const prev = blocks[blocks.length - 1];
    if (prev && prev.section !== section && !sectionSpot(node, pos)) section = prev.section;
    blocks.push({ pos, node, old, section, moved });
  });

  const starts = blocks.filter((b, i) => !i || blocks[i - 1].section !== b.section);
  // The part that stayed is the section itself, the moved or later one its continuation.
  const itself = new Map<number, number>();
  const partOf = (i: number) => blocks.slice(blocks.indexOf(starts[i]), i + 1 < starts.length ? blocks.indexOf(starts[i + 1]) : blocks.length);
  starts.forEach((b, i) => { if (!itself.has(b.section) && partOf(i).some((x) => !x.moved)) itself.set(b.section, i); });
  starts.forEach((b, i) => { if (!itself.has(b.section)) itself.set(b.section, i); });
  const parts = starts.map((b, i): SectionPart => {
    const prev = blocks[blocks.indexOf(b) - 1];
    return {
      section: b.section, copy: itself.get(b.section) !== i && !(b.moved && inside(was[b.section])),
      beside: !!prev && was[b.section].from === b.old && prev.old + prev.node.nodeSize === b.old,
    };
  });

  const same = parts.length === was.length && parts.every((p, i) => p.section === i);
  const { steps, joined } = same ? { steps: [], joined: [] } : onMoved(parts, was.length, join);
  const out = state.tr;
  // No page began between two sections that flowed on, so none need begin between them now.
  const flows = (a: number, b: number) => was.slice(Math.min(a, b) + 1, Math.max(a, b) + 1).every((s) => !breaksPage(s.opener!));
  // A break stood there for the section, unless the document's chapters begin pages anyway.
  const paged = (node: PMNode) => {
    let found = false;
    trs[0].before.forEach((n) => { found ||= n.type === node.type && n.attrs.level === node.attrs.level && n.attrs.sectionBreak !== true && breaksPage(n); });
    return node.type.name === 'heading' && found;
  };
  for (const b of blocks) {
    const i = starts.indexOf(b), spot = sectionSpot(b.node, b.pos);
    if (i > 0 && !joined.includes(i)) {
      if (parts[i].beside && sectionOpenerIn(b.node, b.pos)) continue;
      const { attrs } = spot!.node, page = !flows(parts[i - 1].section, parts[i].section);
      if (attrs.sectionBreak !== true || (page && attrs.breakBefore !== 'page')) {
        out.setNodeMarkup(spot!.pos, undefined, { ...attrs, sectionBreak: true, ...(page ? { breakBefore: 'page' } : {}) });
      }
    } else if (spot?.node.attrs.sectionBreak === true) {
      const { node } = spot;
      out.setNodeMarkup(spot.pos, undefined, { ...node.attrs, sectionBreak: null, ...(breaksPage(node) && !paged(node) ? { breakBefore: null } : {}) });
    }
  }
  for (const step of [...steps, ...takeStateSteps()]) out.step(step);
  return out.steps.length ? out : null;
}

// The page setups are a list by section, so an edit that deletes a section break, takes a
// section out, opens one, deletes text across a break or moves blocks across one has the
// app change that list. Its steps ride the edit as an appended transaction: one undo step brings back text, setup and zones.
export const SectionMerge = Extension.create<Options>({
  name: 'sectionMerge',
  // After the page break plugin, which moves the break of a replaced block onto the new one.
  priority: 50,

  addOptions() {
    return { onOpened: () => [], onRemoved: () => [], onMoved: () => ({ steps: [], joined: [] }) };
  },

  addProseMirrorPlugins() {
    const { onOpened, onRemoved, onMoved } = this.options;
    return [new Plugin({
      appendTransaction(trs, old, state) {
        if (!trs.length) return null;
        const opens = trs.find((tr) => tr.getMeta(SECTION_SETUP) && !skipped(tr));
        if (opens) {
          const out = state.tr;
          for (const step of [...onOpened(opens.getMeta(SECTION_SETUP) as HfSet[]), ...takeStateSteps()]) out.step(step);
          return out.steps.length ? out : null;
        }
        const mover = trs.find((tr) => tr.getMeta(MOVED_BLOCKS) && !skipped(tr));
        const opensFirst = !!state.doc.firstChild && !!sectionOpenerIn(state.doc.firstChild, 0);
        const count = sectionOpeners(trs[0].before).length;
        const now = sectionOpeners(state.doc).length;
        if (!count || (!mover && !opensFirst && now === count)) return null;
        if (!mover && now > count) {
          const brings = trs.some((tr) => tr.docChanged && (skipped(tr) || tr.getMeta('preventUpdate') !== undefined));
          return brings ? null : split(trs, state, sectionsOf(trs[0].before), onMoved);
        }
        if (mover) return rearrange(trs, state, sectionsOf(trs[0].before), mover, true, onMoved);
        const root = trs[0], was = sectionsOf(root.before);
        const gone = skipped(root) ? [] : emptied(root, was);
        // A settled move leaves what a move leaves.
        // Text deleted across a break: what is left on either side stays in its section.
        if (gone.length || trs.some((tr) => cutsText(tr, old))) return rearrange(trs, state, was, undefined, gone.some((s) => !!s.opener && inMove(s.opener)), onMoved);
        const steps: Step[] = [];
        for (const tr of trs) {
          if (skipped(tr)) continue;
          const lost = removedSections(tr);
          if (lost.length) steps.push(...onRemoved(lost), ...takeStateSteps());
        }
        if (!steps.length) return null;
        const out = state.tr;
        for (const step of steps) out.step(step);
        return out;
      },
    })];
  },
});
