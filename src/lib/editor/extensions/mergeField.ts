// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { dropEmptyMergeLines, emptyMergeLines, goneBlocks, type MergePiece } from '../../utils/mailMerge';
import { FORCE_PAGE_RECALC } from './pageBreaks';
import { columnOutcome, shownVariables } from './userFields';
import { mergeFieldInstr, mergeFieldOf } from '../../utils/fieldCondition';

// A mail-merge field: a column of the data source by name, «Name» on the page, the column's
// value in the open record while the preview is on (`setMergeRecord`, docs/architecture/mail-merge.md).
// DOCX MERGEFIELD (`switches`: the instruction after the name); ODF text:database-display
// (`database`, `table`, `tableType`: the source the file named, written back as it came).

export type MergeRecord = Record<string, string>;

let record: Map<string, string> | null = null;
let columns: readonly string[] = [];

/** The record shown, its columns in lower case, and the source's columns: what a condition
 *  reads of the mail merge (userFields.ts). */
export const shownRecord = (): ReadonlyMap<string, string> | null => record;
export const mergeColumns = (): readonly string[] => columns;
export function setMergeColumns(names: readonly string[]): void { columns = names; }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function mergeFieldText(attrs: Record<string, unknown>): string {
  const name = String(attrs.name ?? '');
  const value = record?.get(name.toLowerCase());
  return value ?? `«${name}»`;
}

// The record the fields show, or null for their names. Columns match by name, any case.
export function setMergeRecord(next: MergeRecord | null, editor?: Editor | null): void {
  record = next ? new Map(Object.entries(next).map(([k, v]) => [k.toLowerCase(), v])) : null;
  if (typeof document === 'undefined') return;
  let changed = false;
  for (const el of document.querySelectorAll<HTMLElement>('[data-merge-field]')) {
    const text = mergeFieldText({ name: el.dataset.mergeField });
    if (el.textContent !== text) { el.textContent = text; changed = true; }
  }
  if (!editor || editor.isDestroyed) return;
  const tr = editor.state.tr.setMeta(LINES_CHANGED, true).setMeta('addToHistory', false);
  const hid = !!emptyKey.getState(editor.state)?.find().length;
  if (changed || hid) editor.view.dispatch(tr.setMeta(FORCE_PAGE_RECALC, true));
}

/** Meta of a transaction after which the lines left empty are looked for again. */
export const LINES_CHANGED = 'mergeLinesChanged';
const emptyKey = new PluginKey<DecorationSet>('emptyMergeLines');

// The lines and blocks the record leaves empty, hidden while it shows as the merge drops
// them (mailMerge.ts); `pm-merge-gone` keeps them so under the formatting marks too.
function emptyLines(doc: PMNode): DecorationSet {
  if (!record) return DecorationSet.empty;
  const decos: Decoration[] = [];
  const hide = (node: PMNode, pos: number, name: string) => decos.push(Decoration.node(pos, pos + node.nodeSize, { class: `${name} pm-merge-gone` }));
  // Whether a block holds nothing for this record; on the way its lost lines are hidden.
  const walk = (node: PMNode, pos: number): boolean => {
    if (node.isTextblock) {
      const pieces: MergePiece[] = [], at: { from: number; to: number }[] = [];
      let fields = false;
      node.forEach((c, offset) => {
        const name = c.type.name;
        const value = name === 'mergeField' ? mergeFieldText(c.attrs) : name === 'conditionalText' ? columnOutcome(c.attrs) : null;
        if (value !== null) fields = true;
        pieces.push(value !== null ? { field: value } : name === 'hardBreak' ? 'break' : name === 'hiddenParagraph' ? '' : c.text ?? null);
        at.push({ from: pos + 1 + offset, to: pos + 1 + offset + c.nodeSize });
        if (c.childCount) walk(c, pos + 1 + offset);
      });
      if (!fields) return false;
      const { gone, whole } = emptyMergeLines(pieces);
      if (!whole) for (const i of gone) decos.push(Decoration.inline(at[i].from, at[i].to, { class: 'pm-merge-gone' }));
      return whole && node.type.name !== 'note' && node.attrs.breakBefore !== 'page' && node.attrs.breakBefore !== 'column' && !node.attrs.sectionBreak;
    }
    if (!node.childCount) return false;
    const empty: boolean[] = [], at: number[] = [];
    node.forEach((c, offset) => { at.push(pos + 1 + offset); empty.push(walk(c, pos + 1 + offset)); });
    const gone = goneBlocks(node.type.name, empty);
    const whole = gone.size === node.childCount;
    node.forEach((c, _o, i) => { if (gone.has(i)) hide(c, at[i], c.type.name === 'listItem' ? 'pm-hidden-item' : 'pm-hidden-block'); });
    return whole;
  };
  walk(doc, -1);
  return DecorationSet.create(doc, decos);
}

/** A document's JSON as it prints: without what the record shown leaves empty. */
export const withoutEmptyMergeLines = <T extends object>(json: T): T => (record ? dropEmptyMergeLines(json, record, shownVariables(), columns) as T : json);

// What an export writes: the target format's own field, its result the field's name.
export function mergeFieldAsForeign(node: { attrs?: Record<string, unknown>; marks?: unknown[] }, format: 'docx' | 'odf') {
  const a = node.attrs ?? {};
  const name = String(a.name ?? '');
  const text = `«${name}»`;
  const switches = typeof a.switches === 'string' ? a.switches : ' \\* MERGEFORMAT';
  // Always a database name: without one or a table LibreOffice drops the field (probed).
  const db = ` text:database-name="${esc(typeof a.database === 'string' ? a.database : '')}"`;
  const code = format === 'docx' ? `${mergeFieldInstr(name)}${switches}`
    : `<text:database-display text:table-name="${esc(String(a.table ?? ''))}" text:table-type="${esc(String(a.tableType ?? 'table'))}" text:column-name="${esc(name)}"${db}>${esc(text)}</text:database-display>`;
  return { type: 'foreignField', attrs: { format, code, text }, ...(node.marks ? { marks: node.marks } : {}) };
}

// A DOCX MERGEFIELD instruction → the field's attrs, else null. The default switch the
// export writes (\\* MERGEFORMAT) is no switch of the field's own, as for one inserted here.
export function mergeFieldOfDocx(instr: string): { name: string; switches?: string } | null {
  const field = mergeFieldOf(instr);
  if (!field) return null;
  const { name, rest: switches } = field;
  return /^\s*\\\*\s*MERGEFORMAT$/i.test(switches) ? { name } : { name, switches };
}

// An ODF text:database-display element's attrs.
export function mergeFieldOfOdf(get: (attr: string) => string | null): Record<string, string> | null {
  const name = get('column-name');
  if (!name) return null;
  const out: Record<string, string> = { name };
  const table = get('table-name'), type = get('table-type'), db = get('database-name');
  if (table) out.table = table;
  if (type && type !== 'table') out.tableType = type;
  if (db) out.database = db;
  return out;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mergeField: {
      insertMergeField: (name: string) => ReturnType;
    };
  }
}

const strAttr = (key: string, data: string) => ({
  default: null,
  parseHTML: (el: HTMLElement) => el.getAttribute(data),
  renderHTML: (attrs: Record<string, unknown>) => (typeof attrs[key] === 'string' ? { [data]: attrs[key] } : {}),
});

export const MergeField = Node.create({
  name: 'mergeField',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      name: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-merge-field') ?? '',
        renderHTML: (attrs) => ({ 'data-merge-field': attrs.name }),
      },
      switches: strAttr('switches', 'data-switches'),
      database: strAttr('database', 'data-database'),
      table: strAttr('table', 'data-table'),
      tableType: strAttr('tableType', 'data-table-type'),
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-merge-field]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), mergeFieldText(node.attrs)];
  },

  renderText({ node }) {
    return mergeFieldText(node.attrs);
  },

  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: emptyKey,
      state: {
        init: (_, state) => emptyLines(state.doc),
        apply: (tr, set) => (tr.getMeta(LINES_CHANGED) || (record && tr.docChanged) ? emptyLines(tr.doc) : set),
      },
      props: {
        decorations: (state) => emptyKey.getState(state),
        handleDOMEvents: {
          // Beside a hidden line break Firefox takes the break out for a letter typed there.
          beforeinput(view, event) {
            const { selection: sel } = view.state, text = event.data;
            if (event.inputType !== 'insertText' || !text || view.composing || !view.editable) return false;
            if (!(sel instanceof TextSelection) || !emptyKey.getState(view.state)?.find(sel.from, sel.to).length) return false;
            event.preventDefault();
            const plain = () => view.state.tr.insertText(text).scrollIntoView();
            if (!view.someProp('handleTextInput', (f) => f(view, sel.from, sel.to, text, plain))) view.dispatch(plain());
            return true;
          },
        },
      },
    })];
  },

  addCommands() {
    return {
      insertMergeField: (name) => ({ commands, state }) => {
        if (!name.trim()) return false;
        const marks = (state.storedMarks ?? state.selection.$to.marks()).map((m) => ({ type: m.type.name, attrs: m.attrs }));
        return commands.insertContent({ type: this.name, attrs: { name: name.trim() }, ...(marks.length ? { marks } : {}) });
      },
    };
  },
});
