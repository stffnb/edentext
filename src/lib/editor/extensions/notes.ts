// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { EditorState, Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Transaction } from '@tiptap/pm/state';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { AddMarkStep, AttrStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep, type Step } from '@tiptap/pm/transform';
import { shortcutKeymap } from '../shortcutKeymap';
import { RECORDING } from './trackChanges';
import { formatOrdinal } from '../../utils/orderedListTypes';
import { opensSection } from '../../utils/sectionOpener';
import { styleSheet } from '../../styles/sheet.svelte';
import { DEFAULT_NOTE_SETTINGS, chicagoMark, type NoteKind, type NoteSettings } from '../../storage/noteSettings';

// Footnotes and endnotes. The anchor (`noteRef`) rides the text; the note text itself is
// a block in the single `noteSection` at the document end, kept in anchor order by the
// sync plugin below. Footnotes are lifted to the foot of their page by pageBreaks.ts,
// endnotes stay in flow — which is where LibreOffice puts them. See
// docs/architecture/notes.md.

export type { NoteKind };

const readKind = (v: unknown): NoteKind => (v === 'endnote' ? 'endnote' : 'footnote');

// The document's own definition of the note text style, under Word's name or ODF's; null
// where it has none and the stock look stands.
const documentNoteStyle = (kind: NoteKind): string | null =>
  (kind === 'endnote' ? ['endnote text', 'Endnote'] : ['footnote text', 'Footnote']).find((name) => styleSheet().paragraph[name]) ?? null;

let idCounter = 0;
export function newNoteId(): string {
  idCounter += 1;
  return `n${Date.now().toString(36)}${idCounter.toString(36)}`;
}

// The label a note shows: its own custom mark where a file gave it one, else the
// running number in the class's own format, wrapped in the configured prefix/suffix.
// The affixes belong to the note area only — the anchor stays the bare number, which
// is where LibreOffice draws its Before/After text too (probed).
export function noteLabel(index: number, kind: NoteKind, settings: NoteSettings, custom?: string | null, affixes = true): string {
  if (custom) return custom;
  const s = settings[kind];
  const n = s.startAt + index;
  const num = s.numFormat === '*' ? chicagoMark(n) : formatOrdinal(n, s.numFormat);
  return affixes ? `${s.prefix}${num}${s.suffix}` : num;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    notes: {
      insertNote: (kind: NoteKind) => ReturnType;
      goToNote: (id: string) => ReturnType;
      /** From a note back to its anchor in the text; without an id, the note the caret is in. */
      goToNoteAnchor: (id?: string) => ReturnType;
      /** Jumps between a note and its anchor, whichever the selection is at. */
      toggleNoteFocus: () => ReturnType;
      /** Footnote to endnote or back: the note at the selection (or `id`), or every note of `all`'s class. */
      convertNote: (options?: { id?: string; all?: NoteKind }) => ReturnType;
      /** Deletes the anchor, and its note with it. */
      deleteNote: (id?: string) => ReturnType;
      /** Gives a note its own mark (Word's custom mark, LibreOffice's character); empty numbers it again. */
      setNoteLabel: (label: string | null, id?: string) => ReturnType;
      splitNote: () => ReturnType;
    };
  }
}

export const NoteRef = Node.create({
  name: 'noteRef',
  group: 'inline',
  inline: true,
  atom: true,
  // The anchor wears its note class's own look, not the run's: ODF's text:note-citation
  // holds bare text (no span, no style name), so no mark on it could be saved. Only a
  // recorded change, which sits around it in both formats.
  marks: 'insertion deletion',

  addAttributes() {
    return {
      id: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-note-ref') || '',
        renderHTML: (attrs) => ({ 'data-note-ref': String(attrs.id ?? '') }),
      },
      kind: {
        default: 'footnote' as NoteKind,
        parseHTML: (el) => readKind(el.getAttribute('data-note-kind')),
        renderHTML: (attrs) => ({ 'data-note-kind': readKind(attrs.kind) }),
      },
      // The resolved label, cached like a Word field's result so a static render and
      // the exports read the same number the node view shows.
      text: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-text') ?? el.textContent ?? '',
        renderHTML: (attrs) => ({ 'data-text': String(attrs.text ?? '') }),
      },
      // The note's text (its JSON) on a copied anchor, so a paste after a cut, or into
      // another document, brings it along; the sync pass makes it the note and clears it.
      body: {
        default: null as string | null,
        parseHTML: (el) => el.getAttribute('data-note-body'),
        renderHTML: (attrs) => (attrs.body ? { 'data-note-body': String(attrs.body) } : {}),
      },
    };
  },

  parseHTML() {
    // Ahead of the superscript mark's `sup`, which would otherwise take the anchor.
    return [{ tag: 'sup[data-note-ref]', priority: 60 }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['sup', mergeAttributes(HTMLAttributes, { class: 'note-ref' }), String(node.attrs.text ?? '')];
  },

  renderText({ node }) {
    return String(node.attrs.text ?? '');
  },
});

export const Note = Node.create({
  name: 'note',
  content: 'inline*',
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      id: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-note-id') || '',
        renderHTML: (attrs) => ({ 'data-note-id': String(attrs.id ?? '') }),
      },
      kind: {
        default: 'footnote' as NoteKind,
        parseHTML: (el) => readKind(el.getAttribute('data-note-kind')),
        renderHTML: (attrs) => ({ 'data-note-kind': readKind(attrs.kind) }),
      },
      // A note whose file numbered it by hand (ODF text:note-citation/@text:label,
      // Word's w:customMarkFollows); null = the running number.
      label: {
        default: null as string | null,
        parseHTML: (el) => el.getAttribute('data-note-label'),
        renderHTML: (attrs) => (attrs.label ? { 'data-note-label': String(attrs.label) } : {}),
      },
      // The marker drawn in front of the text, by the widget decoration below.
      text: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-note-num') ?? '',
        renderHTML: (attrs) => ({ 'data-note-num': String(attrs.text ?? '') }),
      },
      // The file's own note paragraph style, rendered as data-style like any block's:
      // the document stylesheet then gives the note that file's size and indent, and
      // editor.css only supplies LibreOffice's for a note that names none.
      styleName: {
        default: null as string | null,
        parseHTML: (el) => el.getAttribute('data-style'),
        renderHTML: (attrs) => (attrs.styleName ? { 'data-style': String(attrs.styleName) } : {}),
      },
      // Its own paragraph properties are the paragraph extensions' global attributes
      // (utils/noteParagraph.ts lists them); the alignment, whose extension ties it to
      // its commands, is declared here.
      textAlign: {
        default: null as string | null,
        parseHTML: (el) => (/^(left|center|right|justify)$/.test(el.style.textAlign) ? el.style.textAlign : null),
        renderHTML: (attrs) => (/^(left|center|right|justify)$/.test(attrs.textAlign) ? { style: `text-align: ${attrs.textAlign}` } : {}),
      },
      // false: the file sets no tab after the note's mark, so the DOCX export writes none.
      markerTab: {
        default: null as boolean | null,
        parseHTML: (el) => (el.getAttribute('data-marker-tab') === 'false' ? false : null),
        renderHTML: (attrs) => (attrs.markerTab === false ? { 'data-marker-tab': 'false' } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-note-id]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'note' }), 0];
  },
});

export const NoteSection = Node.create({
  name: 'noteSection',
  group: 'notes',
  content: 'note+',
  isolating: true,
  selectable: false,

  parseHTML() {
    return [{ tag: 'div[data-notes]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-notes': 'true', class: 'note-section' }), 0];
  },
});

// `chapter` is the running count of top-level level-1 headings above the anchor, `section`
// that of section breaks: what a per-chapter or per-section restart counts within.
// `custom` is the note's own mark, which takes no number from the count.
export type NoteRefInfo = { id: string; kind: NoteKind; pos: number; chapter: number; section: number; custom?: string | null };

// Every anchor in the body, in document order. The note section is skipped: a note's
// own text may hold an anchor, and that one numbers nothing.
// Kept per doc: the sync pass and the cross-references read them after every edit.
const noteRefsOf = new WeakMap<PMNode, NoteRefInfo[]>();
export function collectNoteRefs(doc: PMNode): NoteRefInfo[] {
  let refs = noteRefsOf.get(doc);
  if (!refs) noteRefsOf.set(doc, (refs = walkNoteRefs(doc)));
  return refs;
}

function walkNoteRefs(doc: PMNode): NoteRefInfo[] {
  const out: NoteRefInfo[] = [];
  let chapter = 0;
  let section = 0;
  const custom = new Map<string, string>();
  doc.forEach((child, offset) => {
    if (child.type.name === 'noteSection') {
      child.forEach((n) => { if (n.attrs.label && !custom.has(String(n.attrs.id ?? ''))) custom.set(String(n.attrs.id ?? ''), String(n.attrs.label)); });
      return;
    }
    if (child.type.name === 'heading' && child.attrs.level === 1) chapter += 1;
    if (opensSection(child)) section += 1;
    child.descendants((node, pos) => {
      if (node.type.name === 'noteRef') {
        out.push({ id: String(node.attrs.id ?? ''), kind: readKind(node.attrs.kind), pos: offset + 1 + pos, chapter, section });
      }
    });
    if (child.type.name === 'noteRef') {
      out.push({ id: String(child.attrs.id ?? ''), kind: readKind(child.attrs.kind), pos: offset, chapter, section });
    }
  });
  if (custom.size) for (const ref of out) ref.custom = custom.get(ref.id) ?? null;
  return out;
}

export function findNoteSection(doc: PMNode): { node: PMNode; pos: number } | null {
  const last = doc.lastChild;
  if (!last || last.type.name !== 'noteSection') return null;
  return { node: last, pos: doc.content.size - last.nodeSize };
}

// Anchors where a note cannot live: inside a note (a paste — inserting one there is
// refused), or inside a text box, which a list toggle can pull one into. They reference
// nothing a file could carry, so the sync pass drops them.
function strayRefs(doc: PMNode): number[] {
  const out: number[] = [];
  const section = findNoteSection(doc);
  if (section) section.node.descendants((node, pos) => {
    if (node.type.name === 'noteRef') out.push(section.pos + 1 + pos);
  });
  doc.descendants((node, pos) => {
    if (node.type.name !== 'textBox') return;
    node.descendants((inner, at) => { if (inner.type.name === 'noteRef') out.push(pos + 1 + at); });
    return false;
  });
  return out.sort((a, b) => a - b);
}

// A note of several paragraphs is a run of `note` blocks sharing one id: the first
// carries the marker, the rest continue it. Keyed by id, in section order.
export function noteParagraphs(doc: PMNode): Map<string, PMNode[]> {
  const out = new Map<string, PMNode[]>();
  findNoteSection(doc)?.node.forEach((child) => {
    const id = String(child.attrs.id ?? '');
    const list = out.get(id);
    if (list) list.push(child); else out.set(id, [child]);
  });
  return out;
}

/** The note the selection concerns: the one the caret is in, or the one of an anchor selected or beside it. */
export function noteAt(state: EditorState): { id: string; kind: NoteKind; inNote: boolean } | null {
  const { $from, empty } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === 'note') return { id: String(node.attrs.id ?? ''), kind: readKind(node.attrs.kind), inNote: true };
  }
  const near = [$from.nodeAfter, empty ? $from.nodeBefore : null].find((n) => n?.type.name === 'noteRef');
  return near ? { id: String(near.attrs.id ?? ''), kind: readKind(near.attrs.kind), inNote: false } : null;
}

export function inNote(state: EditorState): boolean {
  return inside(state, 'note');
}

// Both products refuse a note in a text box, and neither file format holds one there.
export function inTextBox(state: EditorState): boolean {
  return inside(state, 'textBox');
}

function inside(state: EditorState, type: string): boolean {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === type) return true;
  return false;
}

// Position of the first text place inside the note with this id.
function noteEntryPos(doc: PMNode, id: string): number | null {
  const section = findNoteSection(doc);
  if (!section) return null;
  let found: number | null = null;
  section.node.forEach((child, offset) => {
    if (found === null && String(child.attrs.id ?? '') === id) found = section.pos + offset + 2;
  });
  return found;
}

// The page each footnote anchor landed on, published by pageBreaks.ts after every
// pagination pass — the only place that knows it. Returns whether it moved, which is
// what makes the plugin renumber.
let anchorPages: ReadonlyMap<string, number> = new Map();

export function setNoteAnchorPages(next: ReadonlyMap<string, number>): boolean {
  const same = next.size === anchorPages.size
    && Array.from(next).every(([id, page]) => anchorPages.get(id) === page);
  anchorPages = next;
  return !same;
}

// The label each anchor shows, keyed by note id: footnotes and endnotes count
// separately, each from its own start value. A restart counts within the anchor's page
// or chapter instead — per page is a footnote-only option, as it is in LibreOffice,
// since the endnote list has no page of its own to count on.
export function noteLabels(
  refs: NoteRefInfo[], settings: NoteSettings, pages: ReadonlyMap<string, number> = anchorPages,
  affixes = true,
): Map<string, string> {
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const ref of refs) {
    const restart = settings[ref.kind].restart;
    const bucket = restart === 'chapter' ? `${ref.kind}:c${ref.chapter}`
      : restart === 'section' ? `${ref.kind}:s${ref.section}`
      : restart === 'page' && ref.kind === 'footnote' ? `${ref.kind}:p${pages.get(ref.id) ?? 0}`
      : ref.kind;
    if (ref.custom) { out.set(ref.id, ref.custom); continue; }
    const index = seen.get(bucket) ?? 0;
    out.set(ref.id, noteLabel(index, ref.kind, settings, null, affixes));
    seen.set(bucket, index + 1);
  }
  return out;
}

const notesKey = new PluginKey('notes');

// Meta asking for a renumber without a document change: the numbering follows the
// settings, and changing those in the dialog edits nothing the sync pass would see.
export const RESYNC_NOTES = 'resyncNotes';

export interface NotesOptions {
  settings: () => NoteSettings;
}

export const Notes = Extension.create<NotesOptions>({
  name: 'notes',

  addOptions() {
    return { settings: () => DEFAULT_NOTE_SETTINGS };
  },

  addCommands() {
    return {
      // Insert the anchor and its (empty) note in one step and drop the cursor into the
      // note, so the user types where they are looking. The sync plugin only repairs.
      insertNote:
        (kind) =>
        ({ state, dispatch }) => {
          const schema = state.schema;
          const refType = schema.nodes.noteRef;
          const noteType = schema.nodes.note;
          const sectionType = schema.nodes.noteSection;
          if (!refType || !noteType || !sectionType) return false;
          // No note inside a note: LibreOffice and Word both refuse it, and the anchor
          // would reference a note that can never be numbered.
          if (inNote(state) || inTextBox(state)) return false;
          if (!dispatch) return true;

          const id = newNoteId();
          const tr = state.tr.replaceSelectionWith(refType.create({ id, kind, text: '' }), false);

          // Where the new note belongs: after every note whose anchor precedes this one.
          const section = findNoteSection(tr.doc);
          const before = collectNoteRefs(tr.doc).findIndex((r) => r.id === id);
          const note = noteType.create({ id, kind, text: '', styleName: documentNoteStyle(kind) });
          if (!section) {
            tr.insert(tr.doc.content.size, sectionType.create(null, note));
          } else {
            let offset = section.pos + 1;
            section.node.forEach((child, childOffset, index) => {
              if (index < before) offset = section.pos + 1 + childOffset + child.nodeSize;
            });
            tr.insert(offset, note);
          }
          const entry = noteEntryPos(tr.doc, id);
          if (entry !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(entry)));
          dispatch(tr.scrollIntoView());
          return true;
        },

      goToNote:
        (id) =>
        ({ state, dispatch }) => {
          const entry = noteEntryPos(state.doc, id);
          if (entry === null || !dispatch) return entry !== null;
          dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(entry))).scrollIntoView());
          return true;
        },

      goToNoteAnchor:
        (id) =>
        ({ state, dispatch }) => {
          const target = id ?? (inNote(state) ? noteAt(state)?.id : undefined);
          const ref = target === undefined ? undefined : collectNoteRefs(state.doc).find((r) => r.id === target);
          if (!ref || !dispatch) return !!ref;
          dispatch(state.tr.setSelection(TextSelection.create(state.doc, ref.pos + 1)).scrollIntoView());
          return true;
        },

      toggleNoteFocus:
        () =>
        ({ state, commands }) => {
          const at = noteAt(state);
          if (!at) return false;
          return at.inNote ? commands.goToNoteAnchor(at.id) : commands.goToNote(at.id);
        },

      // The class is the anchor's and each of its paragraphs'; the section keeps anchor
      // order across both classes, so nothing moves and the numbering pass relabels.
      convertNote:
        (options) =>
        ({ state, dispatch }) => {
          const one = options?.all ? null : options?.id ?? noteAt(state)?.id;
          if (!options?.all && one == null) return false;
          const hit = (node: PMNode) => (node.type.name === 'noteRef' || node.type.name === 'note')
            && (options?.all ? readKind(node.attrs.kind) === options.all : String(node.attrs.id ?? '') === one);
          const tr = state.tr;
          state.doc.descendants((node, pos) => {
            if (hit(node)) tr.setNodeAttribute(pos, 'kind', readKind(node.attrs.kind) === 'endnote' ? 'footnote' : 'endnote');
          });
          if (!tr.steps.length) return false;
          if (dispatch) dispatch(tr.setMeta(RESYNC_NOTES, true));
          return true;
        },

      deleteNote:
        (id) =>
        ({ state, dispatch }) => {
          const target = id ?? noteAt(state)?.id;
          const ref = target === undefined ? undefined : collectNoteRefs(state.doc).find((r) => r.id === target);
          if (!ref) return false;
          if (dispatch) {
            const tr = state.tr;
            // Out of the note first: its paragraphs go with the anchor.
            if (inNote(state)) tr.setSelection(TextSelection.create(state.doc, ref.pos));
            dispatch(tr.delete(ref.pos, ref.pos + 1).scrollIntoView());
          }
          return true;
        },

      setNoteLabel:
        (label, id) =>
        ({ state, dispatch }) => {
          const target = id ?? noteAt(state)?.id;
          const section = findNoteSection(state.doc);
          if (target == null || !section) return false;
          let at = -1;
          section.node.forEach((child, offset) => { if (at < 0 && String(child.attrs.id ?? '') === target) at = section.pos + 1 + offset; });
          if (at < 0) return false;
          const next = label?.trim() ? label.trim().slice(0, 16) : null;
          if ((state.doc.nodeAt(at)?.attrs.label ?? null) === next) return true;
          if (dispatch) dispatch(state.tr.setNodeAttribute(at, 'label', next).setMeta(RESYNC_NOTES, true));
          return true;
        },

      // Enter in a note opens its next paragraph: a `note` of the same id. The note is
      // isolating, which the stock split refuses.
      splitNote:
        () =>
        ({ state, dispatch }) => {
          const { $from } = state.selection;
          if ($from.parent.type.name !== 'note' || !(state.selection instanceof TextSelection)) return false;
          if (dispatch) {
            const tr = state.tr;
            if (!state.selection.empty) tr.deleteSelection();
            const pos = tr.mapping.map($from.pos);
            const parent = tr.doc.resolve(pos).parent;
            if (parent.type.name !== 'note') return false;
            tr.split(pos, 1, [{ type: parent.type, attrs: { ...parent.attrs, text: '', label: null } }]);
            dispatch(tr.scrollIntoView());
          }
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitNote(),
      // The stock line break refuses an isolating block, which a note is.
      'Shift-Enter': () => {
        const { state, view } = this.editor;
        const br = state.schema.nodes.hardBreak;
        if (!br || state.selection.$from.parent.type.name !== 'note') return false;
        view.dispatch(state.tr.replaceSelectionWith(br.create(), true).scrollIntoView());
        return true;
      },
      // A later paragraph of a note joins the one before it; the note's first stays put.
      Backspace: () => joinNoteParagraph(this.editor.view, -1),
      Delete: () => joinNoteParagraph(this.editor.view, 1),
    };
  },

  addProseMirrorPlugins() {
    const getSettings = () => this.options.settings();
    return [
      shortcutKeymap(this.editor, {
        footnote: (e) => e.commands.insertNote('footnote'),
        endnote: (e) => e.commands.insertNote('endnote'),
        noteJump: (e) => e.commands.toggleNoteFocus(),
      }),
      new Plugin({
        key: notesKey,

        props: {
          handleKeyDown: (view, event) => stayInBody(view, event),

          // The note's own marker, as a widget rather than generated content: real text
          // reaches the PDF, the clipboard and every measurement, which is why the index
          // draws its leader dots the same way. Not document content — nothing to edit,
          // delete or serialize.
          decorations(state) {
            const section = findNoteSection(state.doc);
            if (!section) return null;
            const decos: Decoration[] = [];
            section.node.forEach((child, offset) => {
              const label = String(child.attrs.text ?? '');
              if (!label) return;
              const id = String(child.attrs.id ?? '');
              decos.push(Decoration.widget(section.pos + offset + 2, (view) => {
                const el = document.createElement('span');
                el.className = 'note-marker';
                el.setAttribute('contenteditable', 'false');
                el.textContent = label;
                // The way back: a click on the note's number goes to its anchor, as a
                // click on the anchor comes here.
                el.addEventListener('mousedown', (e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  const ref = collectNoteRefs(view.state.doc).find((r) => r.id === id);
                  if (!ref) return;
                  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, ref.pos + 1)).scrollIntoView());
                  view.focus();
                });
                return el;
              }, { side: -1, key: `nm:${id}:${label}` }));
            });
            return DecorationSet.create(state.doc, decos);
          },

          // A copied anchor carries its note's text: a cut takes the note out of the
          // document, and another document has none of that id.
          transformCopied(slice, view) {
            return withNoteBodies(slice, view.state.doc);
          },

          transformPasted(slice, view) {
            return inNote(view.state) ? slice : pastedNotes(slice);
          },

          // Clicking an anchor jumps to its note, the way the TOC's rows jump to their
          // heading; the note's own marker jumps back (its widget, above).
          handleClickOn(view, _pos, node, _nodePos, event) {
            if (node.type.name !== 'noteRef' || event.button !== 0) return false;
            const entry = noteEntryPos(view.state.doc, String(node.attrs.id ?? ''));
            if (entry === null) return false;
            view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(entry))).scrollIntoView());
            view.focus();
            return true;
          },
        },

        // Structure first, numbering on the pass after it, each read off the document the
        // last one left; ProseMirror hands a plugin's own appended transaction to the others
        // only, so the passes run here until the document holds, all in one transaction.
        appendTransaction(trs, oldState, newState) {
          if (trs.some((tr) => tr.selectionSet)) {
            const clamped = clampToSide(newState);
            if (clamped) return clamped;
          }
          if (!trs.some((tr) => tr.docChanged || tr.getMeta(RESYNC_NOTES))) return null;
          // A document without notes gains one only from a step that brings one in.
          if (noteless.has(oldState.doc) && !trs.some((tr) => tr.steps.some(bringsNotes))) {
            noteless.add(newState.doc);
            return null;
          }
          let out: Transaction | null = null;
          let state = newState;
          let added = addedRanges(trs);
          for (let pass = 0; pass < 6; pass++) {
            const fix = syncStructure(state, added) ?? syncNumbers(state, getSettings()) ?? stripAnchorMarks(state);
            if (!fix) break;
            out ??= newState.tr;
            for (const step of fix.steps) out.step(step);
            added = added.map((r) => ({ from: fix.mapping.map(r.from, 1), to: fix.mapping.map(r.to, -1) }));
            state = EditorState.create({ schema: newState.schema, doc: out.doc });
          }
          if (!out && !findNoteSection(newState.doc) && !collectNoteRefs(newState.doc).length) noteless.add(newState.doc);
          return out;
        },
      }),
    ];
  },
});

// Documents known to hold no anchor and no notes' section, so a keystroke there skips the
// sync pass's walks. A step type unknown here may bring notes in.
const noteless = new WeakSet<PMNode>();
const NOTE_NODES = new Set(['noteRef', 'note', 'noteSection']);
function bringsNotes(step: Step): boolean {
  if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) {
    let found = false;
    step.slice.content.descendants((node) => { found ||= NOTE_NODES.has(node.type.name); return !found; });
    return found;
  }
  return !(step instanceof AddMarkStep || step instanceof RemoveMarkStep || step instanceof AttrStep);
}

// Where the transactions put content in, as positions of the document they lead to.
type Range = { from: number; to: number };
function addedRanges(trs: readonly Transaction[]): Range[] {
  let out: Range[] = [];
  for (const map of trs.flatMap((tr) => tr.mapping.maps)) {
    out = out.map((r) => ({ from: map.map(r.from, 1), to: map.map(r.to, -1) }));
    map.forEach((_from, _to, from, to) => { out.push({ from, to }); });
  }
  return out.filter((r) => r.to > r.from);
}

// The anchor takes no format marks: ODF's text:note-citation is bare text, so none could be
// saved, and the anchor draws its note class's look. A mark applied to a range is only
// checked against the parent, so marking across one still reaches it.
function stripAnchorMarks(state: EditorState): Transaction | null {
  let tr: Transaction | null = null;
  state.doc.descendants((node, pos) => {
    const kept = node.marks.filter((m) => m.type.name === 'insertion' || m.type.name === 'deletion');
    if (node.type.name !== 'noteRef' || kept.length === node.marks.length) return;
    tr ??= state.tr;
    tr.setNodeMarkup(pos, undefined, node.attrs, kept);
  });
  return tr;
}

// The notes come last in the editable area, so the browser takes the document's end, and a
// step past the last line, for a place in them; the text's own end is meant.
function stayInBody(view: EditorView, event: KeyboardEvent): boolean {
  if (event.isComposing || event.altKey) return false;
  const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
  const toEnd = event.key === (mac ? 'ArrowDown' : 'End') && (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);
  const dir = event.metaKey || event.ctrlKey ? null : event.key === 'ArrowDown' ? 'down' : event.key === 'ArrowRight' ? 'right' : event.key === 'ArrowLeft' ? 'left' : null;
  if (!toEnd && !dir) return false;
  const { state } = view;
  const section = findNoteSection(state.doc);
  const { selection } = state;
  if (!section || selection.head > section.pos) return false;
  const end = Selection.findFrom(state.doc.resolve(section.pos), -1, true);
  if (!end) return false;
  if (dir) {
    if (!(selection instanceof TextSelection) || !(event.shiftKey || selection.empty) || !selection.$head.sameParent(end.$head)) return false;
    if (dir !== 'down' && selection.head !== end.head || !view.endOfTextblock(dir)) return false;
    view.dispatch(state.tr.scrollIntoView());
    return true;
  }
  view.dispatch(state.tr.setSelection(event.shiftKey ? TextSelection.create(state.doc, selection.anchor, end.head) : end).scrollIntoView());
  return true;
}

// A selection reaching across the notes' boundary stops at it: a replace over the
// boundary would carry body content into a note, or a note's out — neither product lets
// a selection span the two. The anchor's side wins.
function clampToSide(state: EditorState): Transaction | null {
  const section = findNoteSection(state.doc);
  if (!section) return null;
  const { $anchor, $head } = state.selection;
  const inNotes = (pos: number) => pos > section.pos && pos < section.pos + section.node.nodeSize;
  const anchorIn = inNotes($anchor.pos);
  if (anchorIn === inNotes($head.pos)) return null;
  const limit = state.doc.resolve(anchorIn ? section.pos + 1 : section.pos);
  return state.tr.setSelection(TextSelection.between($anchor, limit));
}

// Keep exactly one note per anchor, in anchor order. Returns null when the document
// already satisfies that, so the pass converges after one repair. The repair rides the
// history event of the change it follows (undo replays both; kept out, a later undo
// lands on positions the repair moved).
function syncStructure(state: EditorState, added: Range[]): Transaction | null {
  const noteType = state.schema.nodes.note;
  const sectionType = state.schema.nodes.noteSection;
  if (!noteType || !sectionType) return null;

  // One section, the last block: the fullest of two made at once takes the others' notes,
  // and blocks written past it move ahead of it. A shared doc rewrites whatever moves, so
  // as little moves as can.
  const sections: { node: PMNode; pos: number }[] = [];
  state.doc.forEach((child, pos) => { if (child.type === sectionType) sections.push({ node: child, pos }); });
  if (sections.length > 1 || (sections.length === 1 && sections[0].node !== state.doc.lastChild)) {
    const keep = sections.reduce((a, b) => (b.node.childCount >= a.node.childCount ? b : a));
    const tr = state.tr;
    const moved: PMNode[] = [];
    for (const s of sections) if (s !== keep) s.node.forEach((n) => moved.push(n));
    const after: PMNode[] = [];
    state.doc.forEach((child, pos) => { if (pos > keep.pos && child.type !== sectionType) after.push(child); });
    const end = keep.pos + keep.node.nodeSize;
    if (end < state.doc.content.size) tr.delete(end, state.doc.content.size);
    tr.insert(end - 1, moved);
    for (const s of [...sections].reverse()) if (s !== keep && s.pos < keep.pos) tr.delete(s.pos, s.pos + s.node.nodeSize);
    tr.insert(tr.mapping.map(keep.pos, -1), after);
    return tr;
  }

  // Strays first and on their own: they shift every position after them, and the rest
  // of this pass reads positions out of the document it was handed.
  const strays = strayRefs(state.doc);
  if (strays.length) {
    const tr = state.tr;
    for (let i = strays.length - 1; i >= 0; i--) tr.delete(strays[i], strays[i] + 1);
    return tr;
  }

  const refs = collectNoteRefs(state.doc);
  const section = findNoteSection(state.doc);
  const existing = noteParagraphs(state.doc);

  const wanted: PMNode[] = [];
  const reIds: { pos: number; id: string }[] = [];
  const carried: number[] = [];
  const used = new Set<string>();
  // An anchor with a `body` was just pasted: the text it brought is its note's. The id says
  // nothing about that, as every DOCX counts its notes alike; an anchor in place keeps it.
  const pasted = new Map<number, PMNode[] | null>();
  const held = new Set<string>();
  for (const ref of refs) {
    const body = state.doc.nodeAt(ref.pos)?.attrs.body;
    if (body) {
      carried.push(ref.pos);
      pasted.set(ref.pos, notesFromJson(state, String(body)));
    } else held.add(ref.id);
  }
  // A deletion two clients undo brings anchor and note back twice: each anchor takes a note of
  // its own. A block with a number starts one, or one that repeats the note so far (a number
  // another client changed meanwhile does not come back).
  const count = new Map<string, number>();
  for (const ref of refs) count.set(ref.id, (count.get(ref.id) ?? 0) + 1);
  const noteOf = (id: string): PMNode[] | undefined => {
    const own = existing.get(id);
    const cut = own && count.get(id)! > 1 ? own.findIndex((n, i) => i > 0 && (n.attrs.text || sameNote(own.slice(0, i), own.slice(i)))) : -1;
    if (!own || cut < 0) return own;
    existing.set(id, own.slice(cut));
    return own.slice(0, cut);
  };
  // Old id → fresh one, for the references that came in with the anchor.
  const renamed = new Map<string, string>();
  for (const ref of refs) {
    const brought = pasted.get(ref.pos);
    // The same id twice means an anchor was copied: the copy earns its own note, a
    // clone of the one it was duplicated from.
    if (used.has(ref.id) || !ref.id || (brought && held.has(ref.id))) {
      const source = brought ?? noteOf(ref.id);
      const id = newNoteId();
      reIds.push({ pos: ref.pos, id });
      if (brought) renamed.set(ref.id, id);
      for (const p of source ?? [null]) wanted.push(noteType.create({ ...(p?.attrs ?? {}), id, kind: ref.kind }, p?.content));
      used.add(id);
      continue;
    }
    const own = noteOf(ref.id);
    if (own && (!brought || sameNote(own, brought))) wanted.push(...own);
    else for (const p of brought ?? [null]) wanted.push(noteType.create({ ...(p?.attrs ?? {}), id: ref.id, kind: ref.kind }, p?.content));
    used.add(ref.id);
  }

  const refIds: { pos: number; id: string }[] = [];
  if (renamed.size) {
    const fresh = (n: PMNode) => (n.type.name === 'crossRef' && n.attrs.kind === 'note' ? renamed.get(String(n.attrs.name)) : undefined);
    for (const { from, to } of added) {
      state.doc.nodesBetween(from, to, (n, pos) => {
        const id = pos >= from && pos < (section?.pos ?? Infinity) && fresh(n);
        if (id) refIds.push({ pos, id });
      });
    }
    const here = new Set(section?.node.children);
    wanted.forEach((n, i) => {
      if (here.has(n)) return;
      wanted[i] = n.copy(mapInline(new Slice(n.content, 0, 0), (c) => {
        const id = fresh(c);
        return id ? c.type.create({ ...c.attrs, name: id }, null, c.marks) : c;
      }).content);
    });
  }

  const current = section?.node.children ?? [];
  const sameOrder = current.length === wanted.length && current.every((n, i) => n === wanted[i]);
  if (sameOrder && !reIds.length && !carried.length) return null;

  const tr = state.tr;
  for (const fix of reIds) tr.setNodeAttribute(fix.pos, 'id', fix.id);
  for (const fix of refIds) tr.setNodeAttribute(fix.pos, 'name', fix.id);
  for (const pos of carried) tr.setNodeAttribute(pos, 'body', null);
  if (!sameOrder) {
    if (!wanted.length && section) tr.delete(section.pos, section.pos + section.node.nodeSize);
    else if (!section) tr.insert(tr.doc.content.size, sectionType.create(null, wanted));
    else placeNotes(tr, section, wanted);
  }
  return tr;
}

/**
 * The slice with each anchor carrying its note's text (`body`), as a copy does: what is
 * kept outside the document (the clipboard, an AutoText entry) brings its notes along.
 */
export function withNoteBodies(slice: Slice, doc: PMNode): Slice {
  const notes = noteParagraphs(doc);
  return notes.size ? withBodies(slice, notes) : slice;
}

function withBodies(slice: Slice, notes: Map<string, PMNode[]>): Slice {
  const plain = (note: PMNode) => {
    const { id: _id, ...attrs } = note.attrs;
    return { attrs, content: note.content.toJSON() };
  };
  return mapInline(slice, (node) => {
    const paras = node.type.name === 'noteRef' && !node.attrs.body ? notes.get(String(node.attrs.id ?? '')) : undefined;
    if (!paras) return node;
    // The first paragraph in the shape a one-paragraph note has, the rest beside it.
    const body = { ...plain(paras[0]), ...(paras.length > 1 ? { more: paras.slice(1).map(plain) } : {}) };
    return node.type.create({ ...node.attrs, body: JSON.stringify(body) }, null, node.marks);
  });
}

// A pasted slice without note blocks: the notes of its anchors ride those as `body`, and the
// text of any other note becomes paragraphs, since a note outside its section is no note.
function pastedNotes(slice: Slice): Slice {
  const notes = new Map<string, PMNode[]>();
  slice.content.descendants((node) => {
    if (node.type.name !== 'note') return;
    const id = String(node.attrs.id ?? '');
    notes.set(id, [...(notes.get(id) ?? []), node]);
  });
  if (!notes.size) return slice;
  const { content, openStart, openEnd } = withBodies(slice, notes);
  content.descendants((node) => { if (node.type.name === 'noteRef') notes.delete(String(node.attrs.id ?? '')); });
  const out: PMNode[] = [];
  content.forEach((block) => (block.type.name === 'noteSection' ? block.children : [block]).forEach((n) => {
    if (n.type.name !== 'note') out.push(n);
    else if (notes.has(String(n.attrs.id ?? ''))) out.push(n.type.schema.nodes.paragraph.create(null, n.content));
  }));
  // The section was a level of its own around its notes; one that went leaves a closed end.
  const open = (depth: number, side: PMNode | null, kept: PMNode | undefined) =>
    side?.type.name !== 'noteSection' ? depth : kept?.type.name === 'paragraph' && notes.size ? Math.max(0, depth - 1) : 0;
  return new Slice(Fragment.from(out), open(openStart, content.firstChild, out[0]), open(openEnd, content.lastChild, out[out.length - 1]));
}

// Whether the text an anchor brought is the note as it stands, its id and number aside.
function sameNote(own: PMNode[], brought: PMNode[]): boolean {
  return own.length === brought.length && own.every((n, i) => {
    const { id, text } = n.attrs;
    return n.eq(n.type.create({ ...brought[i].attrs, id, text }, brought[i].content));
  });
}

// The note paragraphs a copied anchor carried, or null where its JSON does not fit this schema.
function notesFromJson(state: EditorState, json: string): PMNode[] | null {
  try {
    const { attrs, content, more } = JSON.parse(json);
    const all = [{ attrs, content }, ...(Array.isArray(more) ? more : [])];
    return all.map((p) => {
      const note = state.schema.nodes.note.create(p.attrs, p.content ? Fragment.fromJSON(state.schema, p.content) : null);
      note.check();
      return note;
    });
  } catch {
    return null;
  }
}

// Backspace at the start (-1) or Delete at the end (1) of a note paragraph joins it with
// its neighbour of the same note; the stock join stops at an isolating block.
function joinNoteParagraph(view: { state: EditorState; dispatch: (tr: Transaction) => void }, dir: -1 | 1): boolean {
  const { $from, empty } = view.state.selection;
  if (!empty || $from.parent.type.name !== 'note') return false;
  if (dir < 0 ? $from.parentOffset > 0 : $from.parentOffset < $from.parent.content.size) return false;
  const section = $from.node(-1), index = $from.index(-1);
  const other = section.maybeChild(index + dir);
  if (!other || other.attrs.id !== $from.parent.attrs.id) return false;
  // No recorded change: a note's paragraph has no mark to carry one, so the recorder
  // would refuse the join as a deletion.
  view.dispatch(view.state.tr.join(dir < 0 ? $from.before() : $from.after()).setMeta(RECORDING, true).scrollIntoView());
  return true;
}

// Every inline node of a slice through `f`, its structure kept.
function mapInline(slice: Slice, f: (node: PMNode) => PMNode): Slice {
  const walk = (fragment: Fragment): Fragment => {
    const out: PMNode[] = [];
    fragment.forEach((node) => out.push(node.isLeaf ? f(node) : node.copy(walk(node.content))));
    return Fragment.from(out);
  };
  return new Slice(walk(slice.content), slice.openStart, slice.openEnd);
}

// Puts the section's notes in the wanted order, moving the fewest: the longest run already
// in order stays, every other note goes and comes back at its place. In a shared doc each
// note moved is rewritten, and so would be a note typed in at that moment.
function placeNotes(tr: Transaction, section: { node: PMNode; pos: number }, wanted: PMNode[]): void {
  const index = new Map<PMNode, number>();
  wanted.forEach((n, i) => index.set(n, i));
  const at: { node: PMNode; pos: number; rank: number }[] = [];
  section.node.forEach((child, offset) => {
    const rank = index.get(child);
    at.push({ node: child, pos: section.pos + 1 + offset, rank: rank ?? -1 });
  });
  // Longest increasing run of ranks (patience sorting), the notes that stay.
  const tails: number[] = [], prev: number[] = at.map(() => -1);
  at.forEach((a, i) => {
    if (a.rank < 0) return;
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (at[tails[mid]].rank < a.rank) lo = mid + 1; else hi = mid; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const stays = new Set<PMNode>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) stays.add(at[i].node);
  const map = tr.mapping.maps.length;
  for (const a of [...at].reverse()) if (!stays.has(a.node)) tr.delete(a.pos, a.pos + a.node.nodeSize);
  let pos = tr.mapping.slice(map).map(section.pos + 1);
  for (const node of wanted) {
    if (!stays.has(node)) tr.insert(pos, node);
    pos += node.nodeSize;
  }
}

// Write the running label onto every anchor and its note. Cached attrs, so nothing is
// dispatched once they agree.
function syncNumbers(state: EditorState, settings: NoteSettings): Transaction | null {
  const refs = collectNoteRefs(state.doc);
  const labels = noteLabels(refs, settings);
  // The anchor shows the bare number: the prefix/suffix are note-area text only.
  const anchorLabels = noteLabels(refs, settings, anchorPages, false);
  const section = findNoteSection(state.doc);
  // A note the file numbered by hand keeps its own mark, and the anchor shows the same
  // one — the two are one mark drawn twice, not two.
  section?.node.forEach((child) => {
    if (!child.attrs.label) return;
    labels.set(String(child.attrs.id ?? ''), String(child.attrs.label));
    anchorLabels.set(String(child.attrs.id ?? ''), String(child.attrs.label));
  });
  const tr = state.tr;
  let changed = false;

  for (const ref of refs) {
    const label = anchorLabels.get(ref.id) ?? '';
    if (state.doc.nodeAt(ref.pos)?.attrs.text === label) continue;
    tr.setNodeAttribute(ref.pos, 'text', label);
    changed = true;
  }
  // The marker stands before a note's first paragraph only.
  let last: string | null = null;
  section?.node.forEach((child, offset) => {
    const id = String(child.attrs.id ?? '');
    const own = id === last ? '' : labels.get(id) ?? '';
    last = id;
    if (child.attrs.text === own) return;
    tr.setNodeAttribute(section.pos + 1 + offset, 'text', own);
    changed = true;
  });

  return changed ? tr : null;
}
