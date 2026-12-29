// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type Editor } from '@tiptap/core';
import { Plugin, type EditorState } from '@tiptap/pm/state';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { DEFAULT_SHORTCUTS, shortcut, type ShortcutId } from '../shortcuts';
import { shortcutKeymap } from '../shortcutKeymap';
import { FONT_SIZES, blockFontSize, coversWholeBlock } from '../../utils/fontSize';
import { withoutMarkSize } from '../../utils/markRun';
import { headingStyleName } from '../../styles/styleSheet';
import { defaultDateFormat, DEFAULT_TIME_FORMAT } from '../../utils/dateTime';
import { locale } from '../../i18n/i18n.svelte';
import { selectedTableNode } from './tableSelection';
import { applyCase } from '../changeCase';
import { toggleOverwrite } from '../overwrite.svelte';
import { toggleIn } from '../styleToggle';
import { repeatLast, repeatPlugin, wrapRepeatedCommands } from '../repeat';
import { selectFrame, tabFrame } from '../frameSelect';
import { readClipboard } from '../readClipboard';

// The Word/LibreOffice shortcuts that aren't already a TipTap default, bound from
// the central table. priority 1000 so Mod-Shift-b beats Bold's Mod-B alias.

type Binding = (editor: Editor) => boolean;

const runSize = (marks: readonly Mark[], block: PMNode | null) => parseFloat(
  (marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize as string | undefined) || blockFontSize(block)) || 12;

// The size to step from — the selection's first run, like the toolbar's size box.
// A range selection can't use $head: after Ctrl+A it sits outside the paragraph,
// where marks() is empty and every step would restart from the style default.
function currentSizePt({ state }: Editor): number {
  const { empty, $head } = state.selection;
  if (empty) return runSize(state.storedMarks ?? $head.marks(), $head.parent);
  return selectedRuns(state)[0]?.pt ?? runSize([], $head.parent);
}

// The selected stretches of text, each in one size.
function selectedRuns({ doc, selection }: EditorState): { from: number; to: number; pt: number }[] {
  const runs: { from: number; to: number; pt: number }[] = [];
  for (const { $from, $to } of selection.ranges) {
    doc.nodesBetween($from.pos, $to.pos, (node, pos, parent) => {
      if (!node.isText) return;
      const from = Math.max($from.pos, pos), to = Math.min($to.pos, pos + node.nodeSize);
      if (from < to) runs.push({ from, to, pt: runSize(node.marks, parent) });
    });
  }
  return runs;
}

// Word's Ctrl+Shift+> / <: jump to the next size on the toolbar's ladder.
// Also the grow/shrink toolbar buttons.
export function stepFontSize(editor: Editor, dir: 1 | -1): boolean {
  const ladder = dir > 0 ? FONT_SIZES : [...FONT_SIZES].reverse();
  return resize(editor, (cur) => ladder.find((s) => (dir > 0 ? s > cur : s < cur)) ?? cur);
}

// Word's Ctrl+] / Ctrl+[: one point up or down, within the size box's 1–400 pt.
function nudgeFontSize(editor: Editor, delta: 1 | -1): boolean {
  return resize(editor, (cur) => Math.min(400, Math.max(1, Math.round(cur) + delta)));
}

// Text in several sizes keeps their order: every run steps from its own.
function resize(editor: Editor, step: (pt: number) => number): boolean {
  const runs = selectedRuns(editor.state);
  if (new Set(runs.map((r) => r.pt)).size < 2) {
    const cur = currentSizePt(editor), next = step(cur);
    return next !== cur && applySize(editor, next);
  }
  if (runs.every((r) => step(r.pt) === r.pt)) return false;
  const { ranges } = editor.state.selection;
  return editor.chain().focus().command(({ tr, state }) => {
    const type = state.schema.marks.textStyle;
    for (const { $from, $to } of ranges) {
      tr.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
        if (node.isTextblock && 'fontSize' in node.attrs && $from.pos <= pos + 1 && $to.pos >= pos + 1 + node.content.size) {
          const fontSize = `${step(parseFloat(blockFontSize(node)) || 12)}pt`;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, fontSize, markRun: withoutMarkSize(node.attrs.markRun) });
        }
      });
    }
    for (const { from, to, pt } of runs) {
      const own = tr.doc.nodeAt(from)!.marks.find((m) => m.type === type);
      tr.addMark(from, to, type.create({ ...own?.attrs, fontSize: `${step(pt)}pt` }));
    }
    return true;
  }).run();
}

function applySize(editor: Editor, next: number): boolean {
  const { from, to } = editor.state.selection;
  const chain = editor.chain().focus().setFontSize(`${next}pt`);
  if ('setBlockFontSize' in editor.commands && coversWholeBlock(editor.state.doc, from, to)) {
    chain.setBlockFontSize(`${next}pt`);
  }
  return chain.run();
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);

// Text typed over a table selected whole leaves it, as a typed character does (tableMove.ts).
const tableWhole = (e: Editor) => selectedTableNode(e.state.selection) != null;
const typeChar = (e: Editor, text: string) => tableWhole(e) || e.chain().focus().insertContent(text).run();

// All caps and small caps switch off where the whole selection shows them, a style's too.
const toggleCaps = (e: Editor, mode: 'uppercase' | 'smallCaps') =>
  e.chain().focus().command(({ state, tr, dispatch }) => toggleIn(state, tr, mode, dispatch ? () => {} : undefined)).run();
const toggleDoubleUnderline = (e: Editor) =>
  e.isActive('underline', { lineStyle: 'double' })
    ? e.chain().focus().unsetMark('underline').run()
    : e.chain().focus().setMark('underline', { lineStyle: 'double' }).run();

const BINDINGS: Partial<Record<ShortcutId, Binding>> = {
  allCaps: (e) => toggleCaps(e, 'uppercase'),
  smallCaps: (e) => toggleCaps(e, 'smallCaps'),
  doubleUnderline: toggleDoubleUnderline,
  fontGrow1: (e) => nudgeFontSize(e, 1),
  fontShrink1: (e) => nudgeFontSize(e, -1),
  repeat: (e) => repeatLast(e),
  selectObject: (e) => selectFrame(e, 1),
  resetParagraph: (e) => e.commands.clearParagraphFormatting(),
  alignLeft: (e) => e.chain().focus().setTextAlign('left').run(),
  alignCenter: (e) => e.chain().focus().setTextAlign('center').run(),
  alignRight: (e) => e.chain().focus().setTextAlign('right').run(),
  alignJustify: (e) => e.chain().focus().setTextAlign('justify').run(),
  superscript: (e) => e.chain().focus().unsetSubscript().toggleSuperscript().run(),
  subscript: (e) => e.chain().focus().unsetSuperscript().toggleSubscript().run(),
  fontGrow: (e) => stepFontSize(e, 1),
  fontShrink: (e) => stepFontSize(e, -1),
  changeCase: (e) => applyCase(e, 'cycle'),
  // Escaped: both characters are invisible in source.
  nbsp: (e) => typeChar(e, '\u00A0'),
  softHyphen: (e) => typeChar(e, '\u00AD'),
  tabCharacter: (e) => typeChar(e, '\t'),
  nbHyphen: (e) => typeChar(e, '\u2011'),
  enDash: (e) => typeChar(e, '\u2013'),
  emDash: (e) => typeChar(e, '\u2014'),
  clearCharFormatting: (e) => e.commands.clearCharacterFormatting(),
  lineHeight1: (e) => e.chain().focus().setLineHeight('1').run(),
  lineHeight2: (e) => e.chain().focus().setLineHeight('2').run(),
  lineHeight15: (e) => e.chain().focus().setLineHeight('1.5').run(),
  styleStandard: (e) => e.commands.setParagraphStyle('Standard'),
  moveBlockUp: (e) => e.commands.moveBlock(-1),
  moveBlockDown: (e) => e.commands.moveBlock(1),
  outlinePromote: (e) => e.commands.shiftOutlineLevel(-1),
  outlineDemote: (e) => e.commands.shiftOutlineLevel(1),
  dateField: (e) =>
    e.chain().focus().insertDateTimeField({ kind: 'date', format: defaultDateFormat(locale()), fixed: false }).run(),
  updateFields: (e) => e.commands.updateFields(),
  fieldCodes: (e) => e.commands.toggleFieldCodes(),
  overwriteMode: () => toggleOverwrite(),
  pastePlain: (e) => {
    // Off the Mac the browser's own Ctrl+Shift+V does it; a key of the user's reads the clipboard.
    if ((!IS_MAC && shortcut('pastePlain') === DEFAULT_SHORTCUTS.pastePlain) || !navigator.clipboard?.read) return false;
    void readClipboard(e, true);
    return true;
  },
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`heading${n}`, (e: Editor) => e.commands.setParagraphStyle(headingStyleName(n))])),
  timeField: (e) =>
    e.chain().focus().insertDateTimeField({ kind: 'time', format: DEFAULT_TIME_FORMAT, fixed: false }).run(),
};

export const Shortcuts = Extension.create({
  name: 'shortcuts',
  priority: 1000,

  // Before 'create', which TipTap emits a task late, so the first command is wrapped too.
  onBeforeCreate() {
    wrapRepeatedCommands(this.editor);
  },

  addKeyboardShortcuts() {
    return {
      'Shift-Enter': ({ editor }) => tableWhole(editor),
      Tab: ({ editor }) => tabFrame(editor, 1),
      'Shift-Tab': ({ editor }) => tabFrame(editor, -1),
      // TipTap deletes the empty block the caret is in, but alone in its parent it comes back
      // as a fresh one without its attrs. A list item goes whole; elsewhere it stays.
      Delete: ({ editor }) => {
        const { state, view } = editor, { $from, empty } = state.selection;
        if (!empty || !$from.parent.isTextblock || $from.parent.content.size || $from.node(-1).childCount > 1) return false;
        if ($from.node(-1).type.name === 'listItem') view.dispatch(state.tr.deleteRange($from.before(), $from.after()).scrollIntoView());
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    // The Shift key last pressed, and the direction chord (Mod with that Shift) while no other
    // key or click has joined it. Read in keydown, which sees every key before any keymap.
    let shiftCode = '';
    let chord: 'ltr' | 'rtl' | null = null;
    const MODIFIERS = ['Shift', 'Control', 'Meta'];
    const CHORDS: Record<string, 'ltr' | 'rtl'> = { [DEFAULT_SHORTCUTS.textDirLtr]: 'ltr', [DEFAULT_SHORTCUTS.textDirRtl]: 'rtl' };
    return [
      shortcutKeymap(editor, BINDINGS),
      repeatPlugin(),
      new Plugin({
        props: {
          handleDOMEvents: {
            keydown(_view, event) {
              if (event.key === 'Shift') shiftCode = event.code;
              const held = MODIFIERS.includes(event.key) && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey;
              chord = held ? (CHORDS[`Mod-${shiftCode}`] ?? null) : null;
              return false;
            },
            keyup(_view, event) {
              const dir = chord;
              if (!MODIFIERS.includes(event.key)) return false;
              chord = null;
              return !!dir && editor.chain().focus().setTextDirection(dir).run();
            },
            mousedown() {
              chord = null;
              return false;
            },
            blur() {
              chord = null;
              return false;
            },
          },
          // Ctrl+Alt+0, beside the heading keys (`shortcutKeymap` matches those by code, as
          // Windows reads Ctrl+Alt as AltGr): the Standard style, no id of its own.
          handleKeyDown(_view, event) {
            if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.shiftKey || event.code !== 'Digit0') return false;
            event.preventDefault();
            return editor.commands.setParagraphStyle('Standard');
          },
        },
      }),
    ];
  },
});
