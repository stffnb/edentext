// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { EDIT_REFUSED_EVENT } from '../../collab/reading.svelte';
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { AddMarkStep, AddNodeMarkStep, AttrStep, RemoveMarkStep, RemoveNodeMarkStep, ReplaceStep, type Step } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import type { RestrictionMode } from '../../storage/editRestriction.svelte';

// Restrict Editing (docs/architecture/protection.md): a filter refuses every edit the mode
// does not allow, whatever command or key made it. Read only also makes the view
// uneditable; filling in forms keeps the caret on the form controls, Tab stepping through them.

/** A transaction carrying this goes through: loading a document, setting the protection. */
export const RESTRICTION_BYPASS = 'editRestrictionBypass';

const CONTROL = 'contentControl';
const isComment = (step: Step) => (step instanceof AddMarkStep || step instanceof RemoveMarkStep || step instanceof AddNodeMarkStep || step instanceof RemoveNodeMarkStep)
  && (step as unknown as { mark: { type: { name: string } } }).mark.type.name === 'comment';

// What filling in a form changes: a control's value. Its kind, items, lock and the rest stay.
const VALUE_ATTRS = new Set(['text', 'checked', 'date']);
const sameBut = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => VALUE_ATTRS.has(k) || JSON.stringify(a[k]) === JSON.stringify(b[k]));

// A control swapped for itself with another value, or its value attribute set.
function isControlValue(step: Step, doc: PMNode): boolean {
  if (step instanceof AttrStep) return doc.nodeAt(step.pos)?.type.name === CONTROL && VALUE_ATTRS.has(step.attr);
  if (!(step instanceof ReplaceStep)) return false;
  const { from, to, slice } = step as unknown as { from: number; to: number; slice: { openStart: number; openEnd: number; content: { childCount: number; firstChild: PMNode | null } } };
  const old = doc.nodeAt(from);
  const next = slice.content.firstChild;
  return old?.type.name === CONTROL && to === from + old.nodeSize && slice.openStart === 0 && slice.openEnd === 0
    && slice.content.childCount === 1 && next?.type === old.type && next.sameMarkup(old.type.create(next.attrs, null, old.marks))
    && sameBut(old.attrs, next.attrs);
}

/** Whether `mode` lets this transaction through. */
export function restrictionAllows(tr: Transaction, mode: RestrictionMode | null): boolean {
  if (!mode || !tr.docChanged || tr.getMeta(RESTRICTION_BYPASS) || tr.getMeta('appendedTransaction')
    || tr.getMeta('addToHistory') === false || tr.getMeta(ySyncPluginKey)) return true;
  if (mode === 'readOnly') return false;
  return tr.steps.every((step, i) => (mode === 'comments' ? isComment(step) : isControlValue(step, tr.docs[i])));
}

/** The form controls' positions, in document order. */
export function controlPositions(doc: PMNode): number[] {
  const out: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === CONTROL) out.push(pos);
    return !node.isInline;
  });
  return out;
}

/** Selects the next (or previous) form control after the selection, wrapping round. */
export function stepToControl(state: EditorState, dir: 1 | -1): Transaction | null {
  const all = controlPositions(state.doc);
  if (!all.length) return null;
  const at = state.selection.from;
  const pick = dir > 0 ? all.find((p) => p > at) ?? all[0] : [...all].reverse().find((p) => p < at) ?? all[all.length - 1];
  return state.tr.setSelection(NodeSelection.create(state.doc, pick)).scrollIntoView();
}

export const EditRestriction = Extension.create<{ mode: () => RestrictionMode | null }>({
  name: 'editRestriction',
  // Ahead of every keymap, so Tab in a form steps to the next control instead of indenting.
  priority: 1100,

  addOptions() {
    return { mode: () => null };
  },

  addProseMirrorPlugins() {
    const { mode } = this.options;
    return [new Plugin({
      key: new PluginKey('editRestriction'),
      filterTransaction: (tr) => {
        const ok = restrictionAllows(tr, mode());
        // Said by the status bar: a key, a paste or a drop has no greyed control to tell.
        if (!ok) queueMicrotask(() => window.dispatchEvent(new Event(EDIT_REFUSED_EVENT)));
        return ok;
      },
      props: {
        editable: () => mode() !== 'readOnly',
        handleKeyDown: (view, e) => {
          if (mode() !== 'forms' || e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return false;
          const tr = stepToControl(view.state, e.shiftKey ? -1 : 1);
          if (tr) view.dispatch(tr);
          return true;
        },
        handleDOMEvents: {
          // A press outside a control places no caret there: the next control is selected.
          mousedown: (view, e) => {
            if (mode() !== 'forms' || (e.target as Element | null)?.closest?.('.pm-content-control')) return false;
            e.preventDefault();
            const at = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? 0;
            const all = controlPositions(view.state.doc);
            const pick = all.find((p) => p >= at) ?? all[all.length - 1];
            if (pick != null) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pick)));
            view.focus();
            return true;
          },
        },
      },
    })];
  },
});
