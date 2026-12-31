// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { ChainedCommands, Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { isInTable } from './extensions/tableSelection';
import { FrameSelection } from './frameSelection';
import { openTableProperties } from './extensions/tableProperties';
import { openTableConvert } from './extensions/tableConvert';
import { TABLE_MOVES, TABLE_SELECTS, tableMoveState } from '../components/tableCells';
import { t } from '../i18n/i18n.svelte';
import { withShortcut } from '../i18n/shortcut';
import { shortcutHint } from './shortcuts';
import { OPEN_LINK_DIALOG_EVENT } from './extensions/link';
import { OPEN_COMMENT_EVENT, commentIdAt, comments } from './extensions/comment';
import { OPEN_CAPTION_DIALOG_EVENT } from './extensions/caption';
import { openChartDialog } from './chart';
import { asChartData } from '../utils/chartData';
import { featureOn } from '../features';
import { EDIT_FORMULA_EVENT } from './extensions/formula';
import { holdFound, holdMenu, type MenuHold } from './held';
import { editField } from './extensions/fieldEdit';
import { fieldLocked } from './extensions/fieldCodes';
import type { WrapMode } from './extensions/image';
import { ARRANGES, ARRANGE_LABEL, ORDERS, ORDER_LABEL, WRAP_CHOICES, flipPicture, rotatePicture, setFrameWrap, wrapChoice, wrapLabel, openAltText, groupHint, type FrameKind } from '../components/frameCommands';
import { askAutoText } from '../components/AutoTextSaveDialog.svelte';
import { autoTextFromSelection } from './autoTextContent';
import { askText } from '../components/PromptDialog.svelte';
import { savePicture } from '../components/pictureFile';
import { readClipboard } from './readClipboard';
import { ensureUserName } from '../components/reviewItems';
import { authorName } from '../storage/userName.svelte';
import { markupView } from '../storage/markup.svelte';
import { toDateValue } from '../utils/dateTime';
import { OPEN_BOOKMARK_DIALOG_EVENT, bookmarkNames } from './extensions/bookmark';
import { OPEN_CROSS_REF_DIALOG_EVENT, hasRefTargets } from './extensions/crossReference';
import { OPEN_THESAURUS_EVENT } from '../spell/thesaurus';
import { OPEN_CHARACTER_DIALOG_EVENT } from './extensions/textEffects';
import { OPEN_PARAGRAPH_DIALOG_EVENT } from './extensions/paragraphStyle';
import { outerOrderedListAt } from './extensions/listStyle';
import { joinListParts, wholeListState } from './extensions/listParts';
import { askNumberingValue, askNumberFormat } from './numberingValue';
import { changesAt } from './extensions/trackChanges';
import { findNoteSection, noteAt } from './extensions/notes';
import { whenUnlocked } from '../storage/trackChanges.svelte';
import { aiEnabled, aiHostOff, OPEN_AI_CHAT_EVENT } from '../storage/ai.svelte';
import { COMMANDS } from '../ai/commands';
import { editsHeld } from '../collab/reading.svelte';
import { UPDATE_LINK_EVENT, linkAtCaret } from './extensions/linkedSection';
import { copyText } from '../utils/copyText';

// The right-click menu's contents, the usual text menu mapped onto this editor. Pure
// data + closures — ContextMenu.svelte only renders it.
export type MenuEntry =
  | { kind: 'sep' }
  | { kind: 'item'; label: string; hint?: string; disabled?: boolean; title?: string; strong?: boolean; checked?: boolean; reads?: boolean; comments?: boolean; run: () => void }
  | { kind: 'sub'; label: string; items: MenuEntry[]; disabled?: boolean; title?: string };

export interface SpellSection {
  suggestions: string[];
  onReplace: (word: string) => void;
  /** Absent while there is no personal dictionary. */
  onAdd?: () => void;
  onIgnore: () => void;
  /** The next misspelt word (F7). */
  onNext?: () => void;
  /** Switches the spell check off, as Settings does. */
  onOff?: () => void;
}

export interface GrammarSection {
  message: string;
  suggestions: string[];
  // By index, not by label: two suggestions can read the same.
  onApply: (index: number) => void;
  onIgnore: () => void;
}

// Cut/copy go through execCommand so ProseMirror's own copy handler builds the
// clipboard payload (HTML + its slice metadata) — formatting survives.
// Deprecated but the only route to that payload; revisit if a browser drops it.
export function clipboardCommand(editor: Editor, command: 'cut' | 'copy') {
  editor.view.focus();
  document.execCommand(command);
}

// As Ctrl+V does, each replaces what is selected, a frame too.
const pasteEntries = (editor: Editor): MenuEntry[] => [
  { kind: 'item', label: t().contextMenu.paste, hint: withShortcut('Ctrl+V'), run: () => void readClipboard(editor, false) },
  { kind: 'item', label: t().contextMenu.pasteWithoutFormatting, hint: shortcutHint('pastePlain'), run: () => void readClipboard(editor, true) },
];

export function buildContextMenu(editor: Editor, opts: { spell?: SpellSection; grammar?: GrammarSection; hold?: MenuHold } = {}): MenuEntry[] {
  const m = t().contextMenu;
  const hold = opts.hold ?? holdMenu(editor);
  // Each entry acts only while what the menu was opened on is there; spelling holds its own word.
  const done = (list: MenuEntry[], from = 0) => (editsHeld() ? list.map(readOnly) : list).map((e, i) => (i < from ? e : heldEntry(e, hold)));
  const entries: MenuEntry[] = [];
  const sel = editor.state.selection;
  const picked = sel instanceof NodeSelection ? sel.node : null;
  // Only the body has captions, comments and the assistant (a zone's schema has no comment mark).
  const body = !!editor.schema.marks.comment;
  if (sel instanceof FrameSelection) {
    const several: MenuEntry[] = [
      { kind: 'item', label: m.cut, hint: withShortcut('Ctrl+X'), run: () => clipboardCommand(editor, 'cut') },
      { kind: 'item', label: m.copy, hint: withShortcut('Ctrl+C'), reads: true, run: () => clipboardCommand(editor, 'copy') },
      ...pasteEntries(editor),
      { kind: 'item', label: m.delete, run: () => editor.chain().focus().deleteSelection().run() },
      ...(featureOn('multiFrame') ? [sep,
        { kind: 'sub', label: t().image.alignObjects, items: ARRANGES.flatMap((a): MenuEntry[] => [
          ...(a === 'horizontal' ? [sep] : []),
          { kind: 'item', label: ARRANGE_LABEL[a](), disabled: !editor.can().arrangeFrames(a), run: () => editor.chain().arrangeFrames(a).focus().run() },
        ]) },
        { kind: 'item', label: t().image.groupFrames, disabled: !editor.can().groupFrames(), title: groupHint(editor.state), run: () => editor.chain().groupFrames().focus().run() },
      ] satisfies MenuEntry[] : []),
    ];
    return done(several);
  }
  if (picked && (picked.type.name === 'image' || picked.type.name === 'textBox' || picked.type.name === 'frameGroup')) {
    return done(frameMenu(editor, picked, body));
  }

  if (opts.spell) {
    const { suggestions, onReplace, onAdd, onIgnore, onNext, onOff } = opts.spell;
    if (suggestions.length) {
      for (const s of suggestions) entries.push({ kind: 'item', label: s, strong: true, run: () => onReplace(s) });
    } else {
      entries.push({ kind: 'item', label: t().spell.noSuggestions, disabled: true, run: () => {} });
    }
    entries.push({ kind: 'sep' });
    entries.push({ kind: 'item', label: t().spell.ignoreAll, run: onIgnore });
    if (onAdd) entries.push({ kind: 'item', label: t().spell.addToDictionary, run: onAdd });
    if (onNext) entries.push({ kind: 'item', label: t().keys.nextSpellingError, hint: shortcutHint('nextSpellingError'), run: onNext });
    if (onOff) entries.push({ kind: 'item', label: t().spell.turnOff, run: onOff });
    entries.push({ kind: 'sep' });
  }

  if (opts.grammar) {
    const { message, suggestions, onApply, onIgnore } = opts.grammar;
    entries.push({ kind: 'item', label: message, disabled: true, run: () => {} });
    entries.push({ kind: 'sep' });
    if (suggestions.length) {
      suggestions.forEach((s, i) => entries.push({ kind: 'item', label: s, strong: true, run: () => onApply(i) }));
    } else {
      entries.push({ kind: 'item', label: t().spell.noSuggestions, disabled: true, run: () => {} });
    }
    entries.push({ kind: 'sep' });
    entries.push({ kind: 'item', label: t().grammar.ignore, run: onIgnore });
    entries.push({ kind: 'sep' });
  }

  const own = entries.length;
  // The change under the caret, or all the selection touches.
  if (changesAt(editor.state)) {
    const { accept, reject } = t().revisions;
    entries.push(
      { kind: 'item', label: accept, run: () => whenUnlocked(() => editor.chain().focus().acceptRevisions().run()) },
      { kind: 'item', label: reject, run: () => whenUnlocked(() => editor.chain().focus().rejectRevisions().run()) },
      { kind: 'sep' },
    );
  }

  entries.push(...objectEntries(editor, picked), ...noteEntries(editor), ...commentEntries(editor));

  const hasSelection = !editor.state.selection.empty;
  entries.push(
    { kind: 'item', label: m.cut, hint: withShortcut('Ctrl+X'), disabled: !hasSelection, run: () => clipboardCommand(editor, 'cut') },
    { kind: 'item', label: m.copy, hint: withShortcut('Ctrl+C'), disabled: !hasSelection, reads: true, run: () => clipboardCommand(editor, 'copy') },
    ...pasteEntries(editor),
    { kind: 'sep' },
  );

  // An ordered list counts on from the one before it, or restarts at 1.
  const list = outerOrderedListAt(wholeListState(editor.state));
  if (list) {
    const { node, canContinue } = list;
    const setNumbering = (continueNumbering: boolean) => () => editor.chain().focus()
      .command(({ tr }) => {
        joinListParts(tr);
        const at = outerOrderedListAt(wholeListState(editor.state));
        if (at) tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, continueNumbering, start: 1 });
        return !!at;
      }).run();
    entries.push(
      { kind: 'item', label: m.continueNumbering, disabled: !canContinue || !!node.attrs.continueNumbering, run: setNumbering(true) },
      { kind: 'item', label: m.restartNumbering, disabled: !node.attrs.continueNumbering && (node.attrs.start === 1 || (node.attrs.start == null && !node.attrs.listStyleName)), run: setNumbering(false) },
      { kind: 'item', label: m.setNumberingValue, run: () => void askNumberingValue(editor) },
      { kind: 'item', label: m.numberFormat, run: () => void askNumberFormat(editor) },
      { kind: 'sep' },
    );
  }

  if (isInTable(editor.state)) entries.push(...tableEntries(editor, body));

  // The body only: the assistant does not work in a header or footer, whose schema has no
  // comment mark. Greyed while the user has it off, so the way back is findable; gone
  // while an embedding host has, since then there is no way back.
  if (body && !aiHostOff()) {
    const ai = t().ai;
    const chat = (prefill: string, send = false) => () => window.dispatchEvent(new CustomEvent(OPEN_AI_CHAT_EVENT, { detail: { prefill, send } }));
    entries.push(
      { kind: 'sub', label: ai.group, disabled: !aiEnabled(), title: aiEnabled() ? undefined : ai.offHint, items: [
        // A preset runs in the chat at once; translate waits there for its language.
        ...COMMANDS.filter((c) => c.preset).map((c): MenuEntry => ({ kind: 'item', label: ai.presets[c.preset!], disabled: !hasSelection,
          run: c.preset === 'translate' ? chat('/translate ') : chat(`/${c.name}`, true) })),
        { kind: 'sep' },
        { kind: 'item', label: ai.rewriteMenu, disabled: !hasSelection, run: chat('/rewrite ') },
        { kind: 'item', label: ai.draftMenu, hint: shortcutHint('aiDraft'), run: chat('/draft ') },
        { kind: 'item', label: ai.openChat, run: chat('') },
      ] },
      { kind: 'sep' },
    );
  }

  if (hasSelection) entries.push({ kind: 'item', label: t().autoText.saveSelection, run: () => void askAutoText(autoTextFromSelection(editor)) });

  const onLink = editor.isActive('link');
  entries.push({
    kind: 'item',
    label: onLink ? m.editLink : m.insertLink,
    hint: shortcutHint('link'),
    run: () => window.dispatchEvent(new CustomEvent(OPEN_LINK_DIALOG_EVENT)),
  });
  if (onLink) {
    const href = editor.getAttributes('link').href as string | undefined;
    if (href) entries.push({ kind: 'item', label: m.copyLink, reads: true, run: () => void copyText(href).then((done) => { if (!done) prompt(m.copyLink, href); }) });
    entries.push({
      kind: 'item',
      label: m.removeLink,
      run: () => editor.chain().focus().extendMarkRange('link').unsetLink().run(),
    });
  }

  // Nor a bookmark: the zone's schema has no such mark either.
  if (editor.schema.marks.bookmark) {
    entries.push({
      kind: 'item',
      label: m.insertBookmark,
      run: () => window.dispatchEvent(new CustomEvent(OPEN_BOOKMARK_DIALOG_EVENT)),
    });
  }
  // A header or footer takes no comment. At a bare caret it covers the caret's word.
  if (body) {
    entries.push({
      kind: 'item',
      label: m.newComment,
      comments: true,
      hint: shortcutHint('newComment'),
      disabled: !editor.can().startCommentDraft(),
      run: () => window.dispatchEvent(new CustomEvent(OPEN_COMMENT_EVENT)),
    });
  }
  // In a linked section (Insert ▸ Text from File), its text again from the source.
  if (body && featureOn('masterDocs') && linkAtCaret(editor.state)) {
    entries.push({ kind: 'item', label: t().insertFile.updateLink, run: () => window.dispatchEvent(new CustomEvent(UPDATE_LINK_EVENT)) });
  }
  entries.push({
    kind: 'item',
    label: m.insertCrossRef,
    disabled: !hasRefTargets(editor.state.doc),
    run: () => window.dispatchEvent(new CustomEvent(OPEN_CROSS_REF_DIALOG_EVENT)),
  });

  entries.push(
    { kind: 'sep' },
    {
      kind: 'item',
      label: t().thesaurus.menuItem,
      hint: shortcutHint('thesaurus'),
      run: () => window.dispatchEvent(new CustomEvent(OPEN_THESAURUS_EVENT)),
    },
    { kind: 'sep' },
    { kind: 'item', label: `${t().characterDialog.title}…`, hint: shortcutHint('characterDialog'), run: () => window.dispatchEvent(new Event(OPEN_CHARACTER_DIALOG_EVENT)) },
    { kind: 'item', label: `${t().paragraphDialog.title}…`, run: () => window.dispatchEvent(new Event(OPEN_PARAGRAPH_DIALOG_EVENT)) },
    { kind: 'item', label: m.clearFormatting, hint: shortcutHint('clearFormatting'), run: () => editor.commands.clearDirectFormatting() },
  );

  return done(entries, own);
}

const sep: MenuEntry = { kind: 'sep' };
const openCaption = () => window.dispatchEvent(new CustomEvent(OPEN_CAPTION_DIALOG_EVENT));

// A picture or a text box itself (not the text in a box): what its toolbars offer.
function frameMenu(editor: Editor, node: PMNode, body: boolean): MenuEntry[] {
  const m = t().contextMenu;
  // A group wraps and stacks as a picture does (setImageWrap takes one).
  const group = node.type.name === 'frameGroup';
  const kind: FrameKind = node.type.name === 'image' || group ? 'picture' : 'shape';
  const wrap = node.attrs.wrap as WrapMode;
  const active = wrapChoice(wrap, node.attrs.inFront === true);
  const orders = ORDERS.map((o): MenuEntry => ({ kind: 'item', label: ORDER_LABEL[o](), disabled: !editor.can().restackFrame(o), run: () => editor.chain().focus().restackFrame(o).run() }));
  const entries: MenuEntry[] = [
    { kind: 'item', label: m.cut, hint: withShortcut('Ctrl+X'), run: () => clipboardCommand(editor, 'cut') },
    { kind: 'item', label: m.copy, hint: withShortcut('Ctrl+C'), reads: true, run: () => clipboardCommand(editor, 'copy') },
    ...pasteEntries(editor),
    { kind: 'item', label: m.delete, run: () => editor.chain().focus().deleteSelection().run() },
    sep,
    { kind: 'sub', label: m.wrapText, items: WRAP_CHOICES.map((c): MenuEntry => ({ kind: 'item', label: wrapLabel(kind, c), checked: c === active, run: () => setFrameWrap(editor, kind, c, wrap) })) },
    // Only free frames overlap, so one in the line of text has no order to change.
    { kind: 'sub', label: t().ribbon.groups.arrange, items: orders, disabled: orders.every((o) => o.kind === 'item' && o.disabled) },
  ];
  if (group) {
    if (featureOn('multiFrame')) entries.push({ kind: 'item', label: t().image.ungroupFrames, run: () => editor.chain().ungroupFrames().focus().run() });
    return entries;
  }
  if (kind === 'picture') {
    const im = t().image;
    entries.push({ kind: 'sub', label: im.rotate, items: [
      { kind: 'item', label: im.rotateRight, run: () => rotatePicture(editor, 90) },
      { kind: 'item', label: im.rotateLeft, run: () => rotatePicture(editor, -90) },
      { kind: 'item', label: im.flipVertical, checked: !!node.attrs.flipV, run: () => flipPicture(editor, 'flipV') },
      { kind: 'item', label: im.flipHorizontal, checked: !!node.attrs.flipH, run: () => flipPicture(editor, 'flipH') },
    ] });
    entries.push({ kind: 'item', label: im.savePicture, run: () => void savePicture(editor) });
    if (featureOn('charts') && asChartData(node.attrs.chart)) entries.push({ kind: 'item', label: t().chart.edit, run: () => openChartDialog(editor.state.selection.from) });
  }
  entries.push(sep);
  if (body) entries.push({ kind: 'item', label: `${t().caption.title}…`, run: openCaption });
  const linked = node.marks.some((mk) => mk.type.name === 'link');
  entries.push({ kind: 'item', label: linked ? m.editLink : m.insertLink, hint: shortcutHint('link'), run: () => window.dispatchEvent(new CustomEvent(OPEN_LINK_DIALOG_EVENT)) });
  entries.push({ kind: 'item', label: m.editAltText, run: () => openAltText(editor.state.selection.from) });
  return entries;
}

// A locked field keeps what it shows through every update (Word's Ctrl+F11).
const lockEntry = (editor: Editor, node: PMNode): MenuEntry =>
  ({ kind: 'item', label: t().fields.lock, checked: fieldLocked(node) === true, run: () => editor.chain().focus().toggleFieldLock(editor.state.selection.from).run() });

const editEntry = (editor: Editor, node: PMNode): MenuEntry => ({ kind: 'item', label: t().fields.edit, run: () => editField(editor.state.selection.from, node.type.name) });

// An index, a formula or a field picked by the click (Editor.svelte selects the atom). An entry
// takes the object's place from the selection, since others may have moved it meanwhile.
function objectEntries(editor: Editor, node: PMNode | null): MenuEntry[] {
  const m = t().contextMenu;
  switch (node?.type.name) {
    case 'tableOfContents': {
      const r = t().ribbon;
      return [
        { kind: 'item', label: t().indexDialog.title + '…', run: () => editField(editor.state.selection.from, 'tableOfContents') },
        { kind: 'item', label: r.tocUpdateAll, run: () => editor.chain().focus().updateIndexes('all').run() },
        { kind: 'item', label: r.tocUpdatePages, run: () => editor.chain().focus().updateIndexes('pages').run() },
        { kind: 'item', label: m.deleteIndex, run: () => editor.chain().focus().deleteSelection().run() },
        sep,
      ];
    }
    case 'formula':
      return [{ kind: 'item', label: m.editFormula, run: () => {
        const pos = editor.state.selection.from, { latex, display, displayStyle, spacing, fonts } = editor.state.doc.nodeAt(pos)!.attrs;
        window.dispatchEvent(new CustomEvent(EDIT_FORMULA_EVENT, { detail: { pos, latex, display, displayStyle, spacing, fonts: fonts ?? null } }));
      } },
      ...(editor.can().numberEquation() ? [{ kind: 'item', label: m.numberEquation, run: () => whenUnlocked(() => editor.chain().focus().numberEquation().run()) } as MenuEntry] : []),
      sep];
    // A fixed date or time keeps its moment until updated; the others are always current.
    case 'dateTimeField':
      return [editEntry(editor, node), ...(node.attrs.fixed ? [{ kind: 'item', label: m.updateField, run: () => editor.chain().focus().command(({ tr }) => {
        tr.setNodeAttribute(tr.selection.from, 'value', toDateValue(new Date()));
        return true;
      }).run() } as MenuEntry] : []), lockEntry(editor, node), sep];
    case 'crossRef':
    case 'docInfoField':
      return [editEntry(editor, node), lockEntry(editor, node), sep];
    case 'bibliographyEntry':
    case 'variableField':
    case 'conditionalText':
      return [editEntry(editor, node), sep];
    case 'indexEntry':
      return [editEntry(editor, node), { kind: 'item', label: t().indexEntryDialog.remove, run: () => editor.chain().focus().updateIndexEntry(editor.state.selection.from, null).run() }, sep];
    default:
      return [];
  }
}

// A note's anchor picked by the click, or the note the caret is in: the way to the
// other end, the other class for it or for all of its class, and its removal.
function noteEntries(editor: Editor): MenuEntry[] {
  const at = editor.schema.nodes.noteRef ? noteAt(editor.state) : null;
  if (!at) return [];
  const m = t().contextMenu;
  const foot = at.kind === 'footnote';
  const edit = (run: (c: ChainedCommands) => ChainedCommands) => () => whenUnlocked(() => run(editor.chain().focus()).run());
  return [
    {
      kind: 'item', reads: true, hint: shortcutHint('noteJump'),
      label: at.inNote ? m.goToNoteAnchor : foot ? m.goToFootnote : m.goToEndnote,
      run: () => editor.chain().focus().toggleNoteFocus().run(),
    },
    { kind: 'item', label: foot ? m.convertToEndnote : m.convertToFootnote, run: edit((c) => c.convertNote({ id: at.id })) },
    { kind: 'item', label: foot ? m.convertAllToEndnotes : m.convertAllToFootnotes, run: edit((c) => c.convertNote({ all: at.kind })) },
    { kind: 'item', label: foot ? m.deleteFootnote : m.deleteEndnote, run: edit((c) => c.deleteNote(at.id)) },
    { kind: 'item', label: m.customNoteMark, run: () => void askNoteLabel(editor, at.id) },
    sep,
  ];
}

// A note's own mark in place of its number; empty gives the number back.
async function askNoteLabel(editor: Editor, id: string) {
  const note = () => findNoteSection(editor.state.doc)?.node.children.find((n) => String(n.attrs.id ?? '') === id);
  const current = note()?.attrs.label;
  const label = await askText(t().contextMenu.customNoteMark.replace(/…$/, ''), String(current ?? ''), t().contextMenu.customNoteMarkHint, holdFound(editor, () => !!note()));
  if (label == null) return;
  whenUnlocked(() => editor.chain().focus().setNoteLabel(label, id).run());
}

// The comment the caret or selection lies in, while comments are shown.
function commentEntries(editor: Editor): MenuEntry[] {
  if (!editor.schema.marks.comment || !markupView().comments) return [];
  const id = commentIdAt(editor.state);
  const c = id ? comments(editor.state.doc).find((x) => x.id === id) : null;
  if (!c) return [];
  const m = t().contextMenu;
  const reply = async () => {
    if (!(await ensureUserName())) return;
    const text = (await askText(t().comments.reply, '', '', holdFound(editor, () => comments(editor.state.doc).some((x) => x.id === c.id))))?.trim();
    if (text) editor.chain().focus().replyToComment(c.id, { author: authorName(), text }).run();
  };
  return [
    { kind: 'item', label: m.replyToComment, comments: true, run: () => void reply() },
    { kind: 'item', label: c.resolved ? m.reopenComment : m.resolveComment, comments: true, run: () => editor.chain().focus().updateComment(c.id, { resolved: !c.resolved }).run() },
    { kind: 'item', label: m.deleteComment, comments: true, run: () => editor.chain().focus().removeComment(c.id).run() },
    sep,
  ];
}

// The table commands of the ribbon's Layout tab; Split only undoes a merge here, the
// split into a chosen grid being the ribbon's dialog.
function tableEntries(editor: Editor, body: boolean): MenuEntry[] {
  const tm = t().table;
  const can = editor.can();
  const item = (label: string, cmd: (c: ChainedCommands) => ChainedCommands, disabled = false): MenuEntry =>
    ({ kind: 'item', label, disabled, run: () => cmd(editor.chain().focus()).run() });
  const entries: MenuEntry[] = [
    { kind: 'sub', label: tm.insert, items: [
      item(tm.insertRowAbove, (c) => c.addRowBefore()),
      item(tm.insertRowBelow, (c) => c.addRowAfter()),
      item(tm.insertColumnLeft, (c) => c.addColumnLeft()),
      item(tm.insertColumnRight, (c) => c.addColumnRight()),
      // Tab moves to the next cell, and a browser keeps Ctrl+Tab for itself.
      { ...item(t().keys.tabCharacter, (c) => c.insertContent('\t'), !(editor.state.selection instanceof TextSelection)), hint: shortcutHint('tabCharacter') } as MenuEntry,
    ] },
    { kind: 'sub', label: t().contextMenu.delete, items: [
      item(tm.deleteRow, (c) => c.deleteRow()),
      item(tm.deleteColumn, (c) => c.deleteColumn()),
      item(tm.deleteTable, (c) => c.deleteTable()),
    ] },
    { kind: 'sub', label: tm.select, items: TABLE_SELECTS.map((s) => item(s.label(), s.cmd, !s.cmd(editor.can().chain()).run())) },
    { kind: 'sub', label: tm.move, items: TABLE_MOVES.map((mv): MenuEntry => {
      const { able, title } = tableMoveState(editor, mv);
      return { ...item(mv.label(), mv.cmd, !able), hint: mv.shortcut ? shortcutHint(mv.shortcut) : undefined, title: able ? undefined : title } as MenuEntry;
    }) },
    item(tm.mergeCells, (c) => c.mergeCells(), !can.mergeCells()),
  ];
  if (can.splitCell()) entries.push(item(tm.splitCellsAria, (c) => c.splitCell()));
  entries.push({ ...item(tm.splitTable, (c) => c.splitTable(), !can.splitTable()), hint: shortcutHint('splitTable') } as MenuEntry);
  entries.push({ kind: 'item', label: `${tm.tableToText}…`, run: () => openTableConvert('toText') });
  if (body) entries.push({ kind: 'item', label: `${t().caption.title}…`, run: openCaption });
  entries.push({ kind: 'item', label: t().tableProps.menu, run: () => openTableProperties() });
  entries.push(sep);
  return entries;
}

function heldEntry(entry: MenuEntry, hold: MenuHold): MenuEntry {
  if (entry.kind === 'sub') return { ...entry, items: entry.items.map((e) => heldEntry(e, hold)) };
  return entry.kind === 'item' ? { ...entry, run: () => { if (hold.there()) entry.run(); } } : entry;
}

// A reader's tab and Restrict Editing grey every entry that would edit: those marked `reads`
// stay, and those marked `comments` where comments are allowed.
function readOnly(entry: MenuEntry): MenuEntry {
  if (entry.kind === 'sub') return { ...entry, items: entry.items.map(readOnly) };
  return entry.kind === 'item' && !entry.reads && !(entry.comments && !editsHeld(true)) ? { ...entry, disabled: true } : entry;
}
