// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { AddMarkStep, AttrStep, RemoveMarkStep, ReplaceAroundStep } from '@tiptap/pm/transform';
import type { Node as PMNode } from '@tiptap/pm/model';
import { isUndoRedo } from './undo';

// Repeat last action (F4, Ctrl+Y with nothing to redo). A change that only formats (marks
// added or removed, node attributes set) is read back from its steps as a recipe of what
// changed, so the ribbon, dialogs and keys all count without each recording itself.
// Other commands (a table row) hand in their own action through `setRepeatAction`.

type Attrs = Record<string, unknown>;
type Recipe =
  | { kind: 'format'; marks: [string, Attrs][]; unmarks: string[]; nodes: [string, Attrs][] }
  | { kind: 'action'; run: (editor: Editor) => boolean };

const key = new PluginKey<Recipe | null>('repeat');
const META = 'repeatAction';

/** Lets F4 read a transaction of several commands back whole, not repeat one of them alone. */
export const repeatWhole = (tr: Transaction): Transaction => tr.setMeta(META, undefined);

function delta(before: Attrs, after: Attrs): Attrs {
  const out: Attrs = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out[k] = after[k] ?? null;
  }
  return out;
}

const merge = (list: [string, Attrs][], name: string, attrs: Attrs) => {
  const at = list.find(([n]) => n === name);
  if (at) at[1] = { ...attrs, ...at[1] };
  else list.push([name, attrs]);
};

// The recipe of a transaction that only formats, else null.
function recipeOf(tr: Transaction): Recipe | null {
  const marks: [string, Attrs][] = [], removed = new Set<string>(), nodes: [string, Attrs][] = [];
  for (let i = 0; i < tr.steps.length; i++) {
    const step = tr.steps[i], before = tr.docs[i], after: PMNode = tr.docs[i + 1] ?? tr.doc;
    if (step instanceof AddMarkStep) {
      // addMark takes the replaced mark off in a step of its own first; the delta is to that one.
      const prev = tr.steps[i - 1];
      const base = prev instanceof RemoveMarkStep && prev.mark.type === step.mark.type && prev.from === step.from ? tr.docs[i - 1] : before;
      const old = base.nodeAt(step.from)?.marks.find((m) => m.type === step.mark.type);
      merge(marks, step.mark.type.name, old ? delta(old.attrs, step.mark.attrs) : { ...step.mark.attrs });
    } else if (step instanceof RemoveMarkStep) removed.add(step.mark.type.name);
    else if (step instanceof AttrStep) {
      const node = before.nodeAt(step.pos);
      if (!node) return null;
      merge(nodes, node.type.name, { [step.attr]: step.value });
    } else if (step instanceof ReplaceAroundStep) {
      const old = before.nodeAt(step.from), now = after.nodeAt(step.from);
      if (!old || !now || old.type !== now.type || !old.content.eq(now.content)) return null;
      merge(nodes, old.type.name, delta(old.attrs, now.attrs));
    } else return null;
  }
  // A mark replaced by one of its own kind with other attributes is an update, not a removal.
  const unmarks = [...removed].filter((n) => !marks.some(([m]) => m === n));
  if (!marks.length && !unmarks.length && !nodes.some(([, a]) => Object.keys(a).length)) return null;
  return { kind: 'format', marks, unmarks, nodes };
}

export const repeatPlugin = () => new Plugin<Recipe | null>({
  key,
  state: {
    init: () => null,
    apply(tr, last) {
      const action = tr.getMeta(META) as Recipe | undefined;
      if (action) return action;
      if (!tr.docChanged || tr.getMeta('repeat') || tr.getMeta('addToHistory') === false) return last;
      // Undo, redo and remote edits are not the user's last action.
      // So is a plugin's own follow-up to it.
      if (isUndoRedo(tr) || tr.getMeta('y-sync$') || tr.getMeta('appendedTransaction')) return last;
      return recipeOf(tr);
    },
  },
});

/** Makes `run` the action F4 repeats, on the command's own transaction. */
export function repeatWith(tr: Transaction, run: (editor: Editor) => boolean): Transaction {
  return tr.setMeta(META, { kind: 'action', run } satisfies Recipe);
}

/** Makes `run` the action F4 repeats, for a command whose steps are not a formatting change. */
export function setRepeatAction(editor: Editor, run: (editor: Editor) => boolean): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(META, { kind: 'action', run }).setMeta('addToHistory', false));
}

// Commands that are no formatting but repeat well (Word repeats an inserted row or column):
// each is wrapped so a run that did something leaves itself, with its arguments, as the action.
const REPEATED_COMMANDS = ['addRowBefore', 'addRowAfter', 'addColumnBefore', 'addColumnAfter', 'deleteRow', 'deleteColumn'];
type RawCommand = (...args: unknown[]) => (props: { tr: Transaction; dispatch?: unknown }) => boolean;

export function wrapRepeatedCommands(editor: Editor): void {
  const raw = (editor as unknown as { commandManager?: { rawCommands: Record<string, RawCommand> } }).commandManager?.rawCommands;
  for (const name of REPEATED_COMMANDS) {
    const command = raw?.[name];
    if (!command) continue;
    raw[name] = (...args) => (props) => {
      const ok = command(...args)(props);
      if (ok && props.dispatch) {
        const run = (e: Editor) => (e.chain().focus() as unknown as Record<string, (...a: unknown[]) => { run: () => boolean }>)[name](...args).run();
        props.tr.setMeta(META, { kind: 'action', run } satisfies Recipe);
      }
      return ok;
    };
  }
}

/** Applies the last action again at the current selection. */
export function repeatLast(editor: Editor): boolean {
  const recipe = key.getState(editor.state);
  if (!recipe || !editor.isEditable) return false;
  if (recipe.kind === 'action') {
    const ok = recipe.run(editor);
    if (ok) setRepeatAction(editor, recipe.run);
    return ok;
  }
  const chain = editor.chain().focus();
  for (const name of recipe.unmarks) chain.unsetMark(name);
  for (const [name, attrs] of recipe.marks) chain.setMark(name, attrs);
  for (const [name, attrs] of recipe.nodes) if (Object.keys(attrs).length) chain.updateAttributes(name, attrs);
  chain.setMeta('repeat', true);
  return chain.run();
}
