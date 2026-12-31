// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { AttrStep, ReplaceStep, Transform, type Step } from '@tiptap/pm/transform';
import { Fragment, Mark, Slice, type Node as PMNode, type NodeType } from '@tiptap/pm/model';
import * as Y from 'yjs';
import { updateYFragment, ySyncPluginKey, type ProsemirrorBinding } from '@tiptap/y-tiptap';
import { alignChildren } from './yjsAlign';
import { fromShared, withMarks } from './yjsMarks';
import { noteLost, partGone, settleCaret, stopTyping, type Gone } from './yjsGone';
import { setLayoutWriter } from './layoutWriter';
import { collectNoteRefs, noteParagraphs } from './extensions/notes';

// What the plugins repair after a transaction the binding dispatched (another client's
// update, an undo) is this client's overlay: drawn, never written, until one client, the
// repairer, writes its own. docs/architecture/collab-conflicts.md, "Repairs".

/** Origin of the repairer's writes into the shared doc; no undo manager tracks it. */
export const REPAIR_ORIGIN = Symbol('repair');
const FLUSHED = 'collabRepairFlushed';

export type Binding = ProsemirrorBinding & {
  _observeFunction: (events: Y.YEvent<Y.AbstractType<unknown>>[], t: Y.Transaction) => void;
  _prosemirrorChanged: (doc: PMNode) => void;
};
// Rebasing as prosemirror-collab does it; `setMirror` is untyped there too.
type Mirrored = { setMirror(n: number, m: number): void };

/** The binding inside a sync plugin, before the plugin is registered. */
export const bindingOf = (plugin: { spec: { state?: { init: (...a: never[]) => unknown } } }): Binding =>
  (plugin.spec.state!.init() as { binding: Binding }).binding;

const fromBinding = (tr: Transaction) => !!(tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin;

// `doc` with the numbers its notes had in `was`, once a note came or went. The binding matches
// blocks by equality: renumbered in the same write, every anchor behind a new one would differ,
// and their blocks be taken for each other's.
function numberedAs(was: PMNode, doc: PMNode): PMNode {
  const old = collectNoteRefs(was), now = collectNoteRefs(doc);
  if (!old.length || (old.length === now.length && old.every((r, i) => r.id === now[i].id))) return doc;
  // A block that is as it was is the old node itself, which the binding knows without comparing.
  const anchors = new Map<string, PMNode>(), parents = new Map<PMNode, PMNode>();
  for (const r of old) {
    const at = was.resolve(r.pos), ref = at.nodeAfter!;
    anchors.set(r.id, ref);
    parents.set(ref, at.parent);
    for (let d = at.depth; d > 0; d--) parents.set(at.node(d), at.node(d - 1));
  }
  const notes = noteParagraphs(was), seen = new Set<string>();
  const held = (n: PMNode): PMNode => {
    const id = String(n.attrs.id ?? '');
    let before: PMNode | undefined;
    if (n.type.name === 'noteRef') before = anchors.get(id);
    else if (n.type.name === 'note' && !seen.has(id)) { seen.add(id); before = notes.get(id)?.[0]; }
    if (before && before.attrs.text !== n.attrs.text) {
      const out = n.type.create({ ...n.attrs, text: before.attrs.text }, n.content, n.marks);
      return out.eq(before) ? before : out;
    }
    if (n.isLeaf || n.type.name === 'note') return n;
    let kids: PMNode[] | null = null, parent: PMNode | undefined;
    n.forEach((c, _pos, i) => {
      const k = held(c);
      if (k !== c) { (kids ??= [...n.children])[i] = k; parent ??= parents.get(k); }
    });
    if (!kids) return n;
    const out = n.copy(Fragment.from(kids as PMNode[]));
    return parent?.eq(out) ? parent : out;
  };
  return held(doc);
}

// `doc` with the formulas and results its table rows had in `was`, where rows came, went or
// moved. Every row below reads on in shifted formulas: written together, each would differ and
// be taken for its neighbour, and what another client types there would land a row off.
function formulasAs(was: PMNode, doc: PMNode): PMNode {
  const tables = (root: PMNode, known?: Set<PMNode>): Set<PMNode> => {
    const out = new Set<PMNode>();
    root.descendants((n) => {
      if (n.type.name === 'table' && !known?.has(n)) out.add(n);
      return !n.isTextblock && n.type.name !== 'table';
    });
    return out;
  };
  const before = tables(was), changed = tables(doc, before);
  if (!changed.size) return doc;
  const rows = new Map<PMNode, { row: PMNode; index: number }>();
  for (const t of before) t.forEach((row, _o, index) => row.forEach((c) => { if (!c.attrs.formula) rows.set(c, { row, index }); }));
  const held = (n: PMNode): PMNode => {
    if (n.isTextblock || n.isLeaf) return n;
    if (!changed.has(n)) {
      if (n.type.name === 'table') return n;
      const kids = n.children.map(held);
      return kids.some((k, i) => k !== n.child(i)) ? n.copy(Fragment.from(kids)) : n;
    }
    let moved = false;
    const kids = n.children.map((row, i) => {
      const plain = row.children.find((c) => !c.attrs.formula), old = plain && rows.get(plain);
      if (!old || old.row === row || old.row.childCount !== row.childCount) return row;
      if (!row.children.every((c, k) => c === old.row.child(k) || (c.attrs.formula && old.row.child(k).attrs.formula))) return row;
      moved ||= old.index !== i;
      return old.row;
    });
    return moved ? n.copy(Fragment.from(kids)) : n;
  };
  return held(doc);
}

// Steps that turn `a` into `b`, as narrow as the two allow: a changed attribute is an
// AttrStep, a changed child among as many children is replaced alone. Children run back to
// front, so the positions ahead of each step stay put.
export function diffSteps(a: PMNode, b: PMNode): Step[] {
  const out: Step[] = [];
  const walk = (x: PMNode, y: PMNode, pos: number) => {
    if (x.content.eq(y.content)) return;
    if (x.childCount !== y.childCount) {
      let i = 0, from = pos;
      while (i < x.childCount && i < y.childCount && x.child(i).eq(y.child(i))) from += x.child(i++).nodeSize;
      let ja = x.childCount, jb = y.childCount, to = pos + x.content.size;
      while (ja > i && jb > i && x.child(ja - 1).eq(y.child(jb - 1))) { to -= x.child(--ja).nodeSize; jb--; }
      const kids: PMNode[] = [];
      for (let k = i; k < jb; k++) kids.push(y.child(k));
      out.push(new ReplaceStep(from, to, new Slice(Fragment.from(kids), 0, 0)));
      return;
    }
    const at: number[] = [];
    for (let i = 0, p = pos; i < x.childCount; i++) { at.push(p); p += x.child(i).nodeSize; }
    for (let i = x.childCount - 1; i >= 0; i--) {
      const cx = x.child(i), cy = y.child(i);
      if (cx === cy || cx.eq(cy)) continue;
      if (cx.isText || cx.type !== cy.type || !Mark.sameSet(cx.marks, cy.marks)) {
        out.push(new ReplaceStep(at[i], at[i] + cx.nodeSize, new Slice(Fragment.from(cy), 0, 0)));
        continue;
      }
      for (const key of Object.keys(cy.attrs)) {
        if (JSON.stringify(cx.attrs[key]) !== JSON.stringify(cy.attrs[key])) out.push(new AttrStep(at[i], key, cy.attrs[key]));
      }
      walk(cx, cy, at[i] + 1);
    }
  };
  walk(a, b, 0);
  return out;
}

// What a node needs at its end to fit its content rule (an empty list: an empty item), from
// the schema alone, so every client fills alike; null where no fill makes it fit.
export function fillOf(type: NodeType, content: Fragment): Fragment | null {
  const fill = type.contentMatch.matchFragment(content)?.fillBefore(Fragment.empty, true);
  return fill && type.validContent(content.append(fill)) ? fill : null;
}

// Fills every node short of its content rule, as concurrent deletions leave a container
// empty; the container stays, so what a third client adds to it meanwhile does too.
export function fillShort(tr: Transform): boolean {
  const at: [number, Fragment][] = [];
  tr.doc.descendants((node, pos) => {
    // A textblock is entered only for an inline container in it, such as a text box.
    if (node.isTextblock) { let deep = false; node.forEach((c) => { deep ||= !c.isLeaf; }); return deep; }
    const fill = node.type.validContent(node.content) ? null : fillOf(node.type, node.content);
    if (fill?.size) at.push([pos + node.nodeSize - 1, fill]);
    return true;
  });
  // Back to front, an outer node before the ones inside it.
  for (const [pos, fill] of at.sort((x, y) => y[0] - x[0])) tr.insert(pos, fill);
  return at.length > 0;
}

// What changed between two docs, as steps from `before` to `doc`.
type Change = { before: PMNode; doc: PMNode; steps: readonly Step[]; docs: readonly PMNode[] };
type Moved = { doc: PMNode; steps: Step[]; map: (pos: number) => number };

// `tr`'s steps moved from `tr.before` onto `base` (as prosemirror-collab rebases): the shared
// doc after `tr` without the overlay, or held edits onto a redraw. Null where a step reaches
// into what only `tr.before` holds.
function move(base: PMNode, tr: Change): Moved | null {
  const over = diffSteps(base, tr.before);
  if (!over.length) return { doc: tr.doc, steps: [...tr.steps], map: (p) => p };
  try {
    const ot = new Transform(base);
    for (const s of over) ot.step(s);
    if (!ot.doc.eq(tr.before)) return null;
    const t = new Transform(tr.doc);
    const n = tr.steps.length;
    for (let i = n - 1; i >= 0; i--) t.step(tr.steps[i].invert(tr.docs[i]));
    for (let i = over.length - 1; i >= 0; i--) t.step(over[i].invert(ot.docs[i]));
    for (let i = 0; i < n; i++) {
      const mapped = tr.steps[i].map(t.mapping.slice(n - i));
      if (!mapped || t.maybeStep(mapped).failed) return null;
      (t.mapping as unknown as Mirrored).setMirror(n - 1 - i, t.steps.length - 1);
    }
    return { doc: t.doc, steps: t.steps.slice(n + over.length), map: (p) => t.mapping.map(p) };
  } catch {
    return null;
  }
}

/**
 * `base`: the shared doc as this client knows it, when the editor's differs by an overlay.
 * `held`: this client's edits since one reached into the overlay, drawn but not written.
 */
type Held = Change & { sel: [number, number] | null };
type Overlay = { base: PMNode | null; held: Held | null };
export const repairKey = new PluginKey<Overlay>('collabRepair');
const REPLAYED = 'collabRepairReplayed';

// y-tiptap checks the caret's shared place against the block as it was, and where the block's
// text changed at all it may put back the old offset. The shared place holds as long as its
// text does, so the check (skipped at -1) stays for a block whose text moved (a sort). Where
// the block is gone, returns the place it had.
function trustShared(binding: Binding, state: EditorState, t: Y.Transaction): Gone | null {
  const sel = binding.beforeTransactionSelection;
  if (!sel) return null;
  const plain = (text: Y.XmlText): string => Y.Text.prototype.toString.call(text);
  const moved = (was: string, from?: unknown) => !!was
    && [...t.changed.keys()].some((x) => x instanceof Y.XmlText && x !== from && !x._item?.deleted && plain(x) === was);
  const holds = (rel: Y.RelativePosition, was: string): boolean => {
    const at = Y.createAbsolutePositionFromRelativePosition(rel, binding.doc);
    if (!at || at.type._item?.deleted) return false;
    if (!was || !(at.type instanceof Y.XmlText) || plain(at.type) === was) return true;
    return !moved(was, at.type);
  };
  const { $anchor, $head } = state.selection, gone = partGone(binding, state, t, moved);
  binding.beforeTransactionSelection = {
    ...sel,
    absAnchor: holds(sel.anchor, $anchor.parent.textContent) ? -1 : sel.absAnchor,
    absHead: holds(sel.head, $head.parent.textContent) ? -1 : sel.absHead,
  };
  return gone;
}

/**
 * Keeps the plugins' repairs after a binding-dispatched transaction out of the shared doc
 * on every client but the repairer (`setRepairer`), which writes them under its own id
 * outside the history. `onPause` hears the binding pause (an error) and resume (null),
 * `onDrop` a held edit that no longer fits, `onGone` another client deleting the note, box
 * or cell being typed in.
 */
export function attachRepair(editor: Editor, ydoc: Y.Doc, binding: Binding, onPause: (e: Error | null) => void, onDrop: () => void, onGone: () => void) {
  let gone: Gone | null = null;
  const typing = stopTyping(editor, onGone);
  let repairs: () => boolean = () => true;
  const rebased = new WeakMap<Transaction, PMNode | null>();
  const rebaseOnce = (base: PMNode, tr: Transaction) => {
    if (!rebased.has(tr)) rebased.set(tr, move(base, tr)?.doc ?? null);
    return rebased.get(tr)!;
  };
  const stateOf = (state = editor.state) => repairKey.getState(state) ?? { base: null, held: null };
  const overlayOf = (state = editor.state) => {
    const base = stateOf(state).base;
    return base && base !== state.doc ? base : null;
  };
  const hold = (h: Held | null, tr: Transaction): Held => h
    ? { before: h.before, doc: tr.doc, steps: [...h.steps, ...tr.steps], docs: [...h.docs, ...tr.docs], sel: null }
    : { before: tr.before, doc: tr.doc, steps: tr.steps, docs: tr.docs, sel: null };

  const plugin = new Plugin<Overlay>({
    key: repairKey,
    // Ordered first, so the other plugins' repairs see the fill and the doc before it.
    appendTransaction(trs, _old, state: EditorState) {
      if (!trs.some(fromBinding)) return null;
      const tr = state.tr, filled = fillShort(tr);
      if (gone) settleCaret(tr, binding, gone);
      const settled = !!gone;
      gone = null;
      return filled || settled ? tr : null;
    },
    state: {
      init: () => ({ base: null, held: null }),
      apply(tr, value, oldState) {
        if (tr.getMeta(FLUSHED)) return { base: null, held: null };
        const held = tr.getMeta(REPLAYED) ? null : value.held;
        // The redraw drops held edits; the caret they left is where the replay puts it.
        if (fromBinding(tr)) {
          const sel: [number, number] | null = gone ? null : [oldState.selection.anchor, oldState.selection.head];
          return { base: tr.doc, held: held && held.doc === oldState.doc ? { ...held, sel } : held };
        }
        if (!tr.docChanged) return held === value.held ? value : { base: value.base, held };
        const root = tr.getMeta('appendedTransaction') as Transaction | undefined;
        // A repair after another client's change (or an undo) joins the overlay.
        if (root && fromBinding(root)) return { base: value.base ?? oldState.doc, held };
        // Once an edit is held, the ones after it wait with it, in order.
        if (held && held.doc === oldState.doc) return { base: value.base, held: hold(held, tr) };
        if (!value.base || value.base === oldState.doc) return { base: null, held };
        const next = rebaseOnce(value.base, tr);
        if (next) return { base: next === tr.doc ? null : next, held };
        // A repair after a local edit reaching into the overlay joins it; the repairer's
        // own edit there is written whole, the overlay with it. Anyone else's is held:
        // written now, it would bring the repair twice.
        if (root) return { base: value.base, held };
        return repairs() ? { base: null, held: null } : { base: value.base, held: hold(null, tr) };
      },
    },
  });

  // The projection keeps an element short of its content rule where a fill makes it fit,
  // instead of pausing; the plugin above fills it as a repair. A node's marks come from
  // their attribute (`yjsMarks.ts`).
  const schema = editor.schema;
  const node = schema.node;
  let projecting = false;
  schema.node = function (this: typeof schema, type, given, content, given2) {
    const { attrs, marks } = fromShared(this, given, given2);
    try { return node.call(this, type, attrs, content, marks); } catch (e) {
      const t = typeof type === 'string' ? this.nodes[type] : type;
      if (!projecting || !t || !fillOf(t, Fragment.from(content))) throw e;
      return t.create(attrs, content, marks);
    }
  };
  const projector = binding as unknown as { createDocumentContent: () => Fragment };
  // y-tiptap merges texts side by side into the one before each, first to last: of three, the
  // last would go into one already taken out, and be lost. From the end, every letter arrives.
  let merges: Y.XmlText[] = [];
  Object.defineProperty(binding, 'pendingTextMerges', { configurable: true, get: () => merges, set: (list: Y.XmlText[]) => {
    merges = list;
    merges.forEach = (fn) => { for (let i = list.length - 1; i >= 0; i--) fn(list[i], i, list); };
  } });
  const project = projector.createDocumentContent.bind(binding);
  projector.createDocumentContent = () => {
    projecting = true;
    try {
      const content = project(), kids = content.content.filter((n) => n.type.name !== 'noteSection' || n.childCount);
      return kids.length === content.childCount ? content : Fragment.from(kids);
    } finally { projecting = false; }
  };

  const isEmptySection = (t: unknown) => t instanceof Y.XmlElement && t.nodeName === 'noteSection' && !t.length;
  // What the shared document is to hold for `doc`: a note section whose last note went stays
  // there, empty and undrawn, as a note another client adds meanwhile goes into it. One an undo
  // left before the last block counts as well: the repair moves it, and a second would be an edit.
  const shared = (doc: PMNode): PMNode => {
    const out = withMarks(doc);
    const emptied = !doc.content.content.some((n) => n.type.name === 'noteSection')
      && binding.type.toArray().some((t) => t instanceof Y.XmlElement && t.nodeName === 'noteSection');
    return emptied ? out.copy(out.content.addToEnd(schema.nodes.noteSection.create())) : out;
  };

  // y-tiptap writes the whole document after a local transaction; the overlay stays out.
  const raw = binding._prosemirrorChanged;
  // The shared document as of the last transaction, the overlay's numbers and formulas left out.
  let lastDoc = editor.state.doc;
  const write = (doc: PMNode) => {
    if (binding.invalidContentError) return;
    const held = formulasAs(lastDoc, numberedAs(lastDoc, doc));
    ydoc.transact(() => {
      for (const d of held === doc ? [doc] : [held, doc]) {
        const out = shared(d);
        alignChildren(ydoc, binding.type, out, binding);
        raw.call(binding, out);
      }
    }, ySyncPluginKey);
  };
  binding._prosemirrorChanged = (doc) => write(overlayOf() ?? doc);

  let pending = false, replaying = false, destroyed = false, paused = false;
  const flush = () => {
    pending = false;
    if (destroyed || !binding.prosemirrorView || binding.invalidContentError || !overlayOf() || !repairs()) return;
    const doc = editor.state.doc;
    const held = stateOf().held;
    const repaired = held && held.doc === doc ? held.before : doc;
    binding.mux(() => {
      ydoc.transact((t) => {
        t.meta.set('addToHistory', false);
        const out = shared(repaired);
        alignChildren(ydoc, binding.type, out, binding);
        updateYFragment(ydoc, binding.type, out, binding);
      }, REPAIR_ORIGIN);
      // Edits held until now go in as this client's own, undoable.
      if (repaired !== doc) { lastDoc = repaired; write(doc); }
      editor.view.dispatch(editor.state.tr.setMeta(FLUSHED, true).setMeta('addToHistory', false));
    });
  };
  // The held edits again on the redrawn doc: written if the overlay they reached into is
  // shared now, held again if not, dropped with a warning where they no longer fit.
  const replay = () => {
    replaying = false;
    const held = stateOf().held, doc = editor.state.doc;
    if (destroyed || !held || held.doc === doc || binding.invalidContentError) return;
    const moved = move(doc, held);
    const tr = editor.state.tr.setMeta(REPLAYED, true);
    if (!moved) { console.warn('collab: edit inside a repair not yet shared, lost to a change around it'); onDrop(); }
    else {
      for (const s of moved.steps) tr.step(s);
      if (held.sel) {
        const at = (p: number) => tr.doc.resolve(Math.max(0, Math.min(moved.map(p), tr.doc.content.size)));
        tr.setSelection(TextSelection.between(at(held.sel[0]), at(held.sel[1])));
      }
    }
    editor.view.dispatch(tr);
  };
  // After the updates arriving together, so one write covers them all.
  const schedule = () => {
    lastDoc = overlayOf() ?? editor.state.doc;
    if (paused && !binding.invalidContentError) { paused = false; onPause(null); }
    if (!destroyed && !replaying && stateOf().held && stateOf().held!.doc !== editor.state.doc) {
      replaying = true;
      queueMicrotask(replay);
    }
    if (pending || destroyed || !overlayOf() || !repairs()) return;
    pending = true;
    queueMicrotask(flush);
  };
  const pause = (e: Error) => { paused = true; onPause(e); };

  // y-tiptap restores the caret by walking the fragment; where the document drawn from it
  // differs, a position falls outside and the update would be lost with a RangeError. The
  // redraw must then be the fragment; where it is not, nothing more is written.
  const observe = binding._observeFunction;
  binding._observeFunction = (events, t) => {
    gone = trustShared(binding, editor.state, t);
    noteLost(editor, gone);
    if (!t.local) typing.heard(gone?.own ? gone : null);
    try { observe(events, t); } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      console.warn('collab: caret not restorable, redrawn', e.message);
      binding._forceRerender();
      if (binding.invalidContentError) return;
      const base = repairKey.getState(editor.state)?.base ?? editor.state.doc;
      const drawn = binding.type.toArray().filter((t) => !isEmptySection(t)).map((type) => binding.mapping.get(type));
      let fits = drawn.every((n) => n && !Array.isArray(n)) && base.content.eq(Fragment.from(drawn as PMNode[]));
      try { const t = new Transform(base); fillShort(t); t.doc.check(); } catch { fits = false; }
      if (!fits) {
        const err = new RangeError('the redrawn document is not the shared one');
        (binding as unknown as { _invalidContentError: Error })._invalidContentError = err;
        pause(err);
      }
    } finally { gone = null; }
  };

  editor.on('transaction', schedule);
  setLayoutWriter(editor.view, () => repairs());
  return {
    plugin,
    /** The binding's `onInvalidContent`. */
    pause,
    /** Who writes repairs; a held one is written if that is now this client. */
    setRepairer(fn: () => boolean) { repairs = fn; schedule(); },
    detach() {
      destroyed = true;
      typing.detach();
      editor.off('transaction', schedule);
      setLayoutWriter(editor.view, null);
      binding._prosemirrorChanged = raw;
      projector.createDocumentContent = project;
      schema.node = node;
    },
  };
}
