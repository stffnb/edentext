// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, mergeAttributes, type Editor, type JSONContent } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { ReplaceStep, ReplaceAroundStep } from '@tiptap/pm/transform';
import { FORCE_PAGE_RECALC } from './pageBreaks';
import { LINES_CHANGED, mergeColumns, shownRecord } from './mergeField';
import { NO_MERGE_SOURCE, bindColumns, columnParts, columnsOfOdf, conditionColumns, conditionHolds, conditionVars, docVariableInstr, fieldToken, formatCondition, odfColumn, parseCondition, readsColumn, wordIfField, type Condition, type WordField } from '../../utils/fieldCondition';

// User variables (LibreOffice's user fields, Word's document variables) and the fields
// reading them: `variableField` shows a variable's value, `conditionalText` one of two
// texts as its condition over the variables, or the mail merge's record, holds. The values live in the document's
// properties (`DocProperties.variables`); `text` is the result the file cached, shown
// where a variable is not defined. `hiddenParagraph` hides the paragraph holding it while
// its condition holds (ODF text:hidden-paragraph). See docs/architecture/fields.md.

// `description` says what the variable is for: plain text, bounded by `cleanVariables`.
export type UserVariable = { name: string; value: string; description?: string };

// Insert ▸ Field ▸ Variables… and Conditional Text…: App.svelte opens the dialogs.
export const OPEN_VARIABLES_EVENT = 'odf-open-variables';
export const OPEN_CONDITIONAL_TEXT_EVENT = 'odf-open-conditional-text';
export const OPEN_HIDDEN_PARAGRAPH_EVENT = 'odf-open-hidden-paragraph';
export const openUserFieldDialog = (kind: 'variables' | 'conditional' | 'hidden'): void => {
  window.dispatchEvent(new CustomEvent(kind === 'variables' ? OPEN_VARIABLES_EVENT : kind === 'hidden' ? OPEN_HIDDEN_PARAGRAPH_EVENT : OPEN_CONDITIONAL_TEXT_EVENT));
};

let current = new Map<string, string>();
let described = new Map<string, string>();

export const variableMap = (list: UserVariable[] | undefined | null): Map<string, string> =>
  new Map((list ?? []).map((v) => [v.name, v.value]));

/** What a variable field shows with these values. */
export function variableText(attrs: Record<string, unknown>, vars: ReadonlyMap<string, string> = current): string {
  return vars.get(String(attrs.name ?? '')) ?? String(attrs.text ?? '');
}

// A condition as the document reads it: a bare name is its variable, else a column of the
// mail merge's source, read of the record shown. One without a value is empty, as the save
// declares an unknown variable (undeclaredConditionVars), so reopening shows the same.
const conditionOf = (src: unknown, vars: ReadonlyMap<string, string>): Condition | null => {
  const c = parseCondition(String(src ?? ''));
  return c && bindColumns(c, vars, mergeColumns());
};
const holds = (c: Condition, vars: ReadonlyMap<string, string>): boolean => conditionHolds(c, vars, shownRecord());

/** What conditional text shows with these values: its cached result where it cannot tell. */
export function conditionalResult(attrs: Record<string, unknown>, vars: ReadonlyMap<string, string> = current): string {
  const c = conditionOf(attrs.condition, vars);
  if (!c) return String(attrs.text ?? '');
  return withColumns(attrs, holds(c, vars));
}

// The text the condition chose, its columns as the record shown has them, else their names.
const withColumns = (attrs: Record<string, unknown>, held: boolean): string =>
  columnParts(String((held ? attrs.then : attrs.else) ?? ''), attrs.columns as string[] | null)
    .map((p) => (typeof p === 'string' ? p : shownRecord()?.get(p.column.toLowerCase()) ?? fieldToken(p.column))).join('');

/** What conditional text shows by the mail merge's record; null where neither its condition nor its texts read a column. */
export function columnOutcome(attrs: Record<string, unknown>): string | null {
  const c = conditionOf(attrs.condition, current);
  return c && (readsColumn(c) || (attrs.columns as string[] | null)?.length) ? withColumns(attrs, holds(c, current)) : null;
}

// The columns two typed texts name as «Column»: the source's, the condition's and those the
// field had. With no source open, a condition over a column makes any such name one.
function namedColumns(a: { condition: string; then: string; else: string; columns?: string[] | null }): string[] | null {
  const c = parseCondition(a.condition);
  const own = c ? conditionColumns(c) : [];
  const typed = [...`${a.then} ${a.else}`.matchAll(/«(\S|\S[^»]*\S)»/g)].map((m) => m[1]);
  const known = [...mergeColumns(), ...own, ...(a.columns ?? []), ...(own.length && !mergeColumns().length ? typed : [])];
  const byName = new Map(known.reverse().map((n) => [fieldToken(n).toLowerCase(), n]));
  const named = [a.then, a.else].flatMap((t) => columnParts(t, [...byName.values()])).flatMap((p) => (typeof p === 'string' ? [] : [p.column]));
  return named.length ? [...new Set(named)] : null;
}
export const shownVariables = (): ReadonlyMap<string, string> => current;

/** The variables now in force; every field on the page (zone copies too) shows them. */
export function setVariables(list: UserVariable[] | undefined, editor?: Editor | null): void {
  described = new Map((list ?? []).map((v) => [v.name, v.description ?? '']));
  const next = variableMap(list);
  if (next.size === current.size && [...next].every(([k, v]) => current.get(k) === v)) return;
  current = next;
  refreshUserFields(editor);
}

const jsonNames = (v: string | null | undefined): string[] | null => {
  try { const a: unknown = JSON.parse(v ?? 'null'); return Array.isArray(a) && a.every((n) => typeof n === 'string') ? a : null; } catch { return null; }
};

export function refreshUserFields(editor?: Editor | null): void {
  if (typeof document === 'undefined') return;
  let changed = false;
  for (const el of document.querySelectorAll<HTMLElement>('[data-variable-field], [data-conditional-text]')) {
    const d = el.dataset;
    const text = d.variableField !== undefined
      ? variableText({ name: d.variableField, text: el.textContent ?? '' })
      : conditionalResult({ condition: d.conditionalText, then: d.then ?? '', else: d.else ?? '', columns: jsonNames(d.columns), text: el.textContent ?? '' });
    if (el.textContent !== text) { el.textContent = text; changed = true; }
  }
  if (!editor || editor.isDestroyed) return;
  // The hidden paragraphs read the variables again; a layout pass where anything moved.
  const hides = hiddenKey.getState(editor.state)?.find().length;
  const tr = editor.state.tr.setMeta(hiddenKey, true).setMeta(LINES_CHANGED, true).setMeta('addToHistory', false);
  editor.view.dispatch(changed || hides ? tr.setMeta(FORCE_PAGE_RECALC, true) : tr);
}

/** Whether a hidden paragraph's condition hides it now; not where it cannot tell. */
export const paragraphHidden = (attrs: Record<string, unknown>, vars: ReadonlyMap<string, string> = current): boolean => {
  const c = conditionOf(attrs.condition, vars);
  return !!c && holds(c, vars);
};

const hiddenKey = new PluginKey<DecorationSet>('conditionalParagraphs');

// The textblock of every hidden paragraph whose condition holds, as `pm-hidden-block`
// (hidden text's collapse, editor.css).
function hiddenParagraphs(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let hide = false;
    node.forEach((child) => { if (child.type.name === 'hiddenParagraph' && paragraphHidden(child.attrs)) hide = true; });
    if (hide) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'pm-hidden-block' }));
    // A text box stands inline in its anchor's paragraph, its own paragraphs within it.
    return true;
  });
  return DecorationSet.create(doc, decos);
}

// Whether a step brings a hidden paragraph in: only then does an edit walk the document.
const bringsHidden = (steps: readonly unknown[]): boolean => steps.some((s) => {
  if (!(s instanceof ReplaceStep || s instanceof ReplaceAroundStep)) return false;
  let found = false;
  s.slice.content.descendants((n) => { if (n.type.name === 'hiddenParagraph') found = true; return !found; });
  return found;
});

const xmlEsc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const numeric = (v: string) => /^\s*-?\d+(?:\.\d+)?\s*$/.test(v);

/** ODF's declaration of one user field: a number as a float, anything else as a string. */
export function userFieldDecl(v: UserVariable): string {
  // ODF has no description on it: an attribute of the editor's own, which LibreOffice ignores.
  const note = v.description ? ` edentext:description="${xmlEsc(v.description)}"` : '';
  return numeric(v.value)
    ? `<text:user-field-decl office:value-type="float" office:value="${Number(v.value)}" text:name="${xmlEsc(v.name)}"${note}/>`
    : `<text:user-field-decl office:value-type="string" office:string-value="${xmlEsc(v.value)}" text:name="${xmlEsc(v.name)}"${note}/>`;
}

// Nested fields of a DOCX instruction ride private-use sentinels, which the export's
// post-pass (applyNestedFieldsDocx) turns into nested w:fldChar runs.
export const NEST_OPEN = '', NEST_SEP = '', NEST_CLOSE = '';
export const nestedInstr = (f: WordField): string =>
  f.instr.map((p) => (typeof p === 'string' ? p : `${NEST_OPEN}${nestedInstr(p)}${NEST_SEP}${p.result}${NEST_CLOSE}`)).join('');

/**
 * What an export writes for a variable field or conditional text: a foreign field in the
 * target format, carrying the result these values give. ODF a user-field-get (with its
 * declaration) or conditional-text, DOCX DOCVARIABLE or IF. A column reads as empty there,
 * as a merge field is saved without a value; `source` is the table ODF names it under.
 */
export function userFieldAsForeign(node: { type: string; attrs?: Record<string, unknown>; marks?: unknown[] }, format: 'docx' | 'odf', vars: ReadonlyMap<string, string>, source?: string | null) {
  const a = node.attrs ?? {};
  const table = String(a.source || source || NO_MERGE_SOURCE);
  const marks = node.marks ? { marks: node.marks } : {};
  if (node.type === 'variableField') {
    const name = String(a.name ?? '');
    const text = variableText(a, vars);
    if (format === 'docx') return { type: 'foreignField', attrs: { format, code: docVariableInstr(name), text }, ...marks };
    const value = vars.get(name);
    return {
      type: 'foreignField',
      attrs: {
        format, text,
        code: `<text:user-field-get text:name="${xmlEsc(name)}">${xmlEsc(text)}</text:user-field-get>`,
        decl: userFieldDecl({ name, value: value ?? text }),
      },
      ...marks,
    };
  }
  if (node.type === 'hiddenParagraph') {
    // DOCX has no paragraph a condition hides: the paragraph stays, shown.
    const c = conditionOf(a.condition, vars);
    if (format === 'docx' || !c) return null;
    const code = `<text:hidden-paragraph text:condition="${xmlEsc(formatCondition(c, 'odf', table))}" text:is-hidden="${conditionHolds(c, vars)}"/>`;
    return { type: 'foreignField', attrs: { format, code, text: '' }, ...marks };
  }
  const c = conditionOf(a.condition, vars);
  const then = String(a.then ?? ''), otherwise = String(a.else ?? '');
  const columns = a.columns as string[] | null | undefined;
  const held = !!c && conditionHolds(c, vars);
  const text = c ? (held ? then : otherwise) : String(a.text ?? '');
  if (!c) return text ? { type: 'text', text, ...marks } : null;
  if (format === 'docx') return { type: 'foreignField', attrs: { format, code: nestedInstr(wordIfField(c, then, otherwise, vars, text, columns)), text }, ...marks };
  // A text there is all words or one column, so a mixed one is several fields in a row.
  const yes = columnParts(then, columns), no = columnParts(otherwise, columns);
  const value = (p: typeof yes[number] | undefined) => (typeof p === 'object' ? odfColumn(`${table}.${p.column}`) : odfText(p ?? ''));
  const shown = (p: typeof yes[number] | undefined) => (typeof p === 'object' ? fieldToken(p.column) : p ?? '');
  const code = Array.from({ length: Math.max(1, yes.length, no.length) }, (_, i) =>
    `<text:conditional-text text:condition="${xmlEsc(formatCondition(c, 'odf', table))}" text:string-value-if-true="${xmlEsc(value(yes[i]))}"`
    + ` text:string-value-if-false="${xmlEsc(value(no[i]))}" text:current-value="${held}">${xmlEsc(shown((held ? yes : no)[i]))}</text:conditional-text>`).join('');
  return { type: 'foreignField', attrs: { format, code, text }, ...marks };
}

// LibreOffice takes the quotes around a whole text off, so one that has its own gets a pair.
const odfText = (v: string) => (/^".*"$/s.test(v) ? `"${v}"` : v);

/** Conditional text in a row under one condition, a column in its texts → one field: what the ODF export splits. */
export function joinConditionalTexts<T extends { type: string; attrs?: Record<string, unknown>; marks?: unknown }>(nodes: T[]): T[] {
  const out: T[] = [];
  for (const n of nodes) {
    const last = out[out.length - 1], a = last?.attrs, b = n.attrs;
    const same = n.type === 'conditionalText' && last?.type === n.type && a!.condition === b!.condition && (a!.source ?? b!.source) === (b!.source ?? a!.source)
      && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? []);
    const columns = same ? [...new Set([...(a!.columns as string[] | null ?? []), ...(b!.columns as string[] | null ?? [])])] : [];
    if (!columns.length) { out.push(n); continue; }
    const both = (key: string) => `${a![key] ?? ''}${b![key] ?? ''}`;
    const source = a!.source ?? b!.source;
    out[out.length - 1] = { ...last, attrs: { ...a, then: both('then'), else: both('else'), text: both('text'), columns, ...(source ? { source } : {}) } };
  }
  return out;
}

export const isUserField = (type: string | undefined): boolean => type === 'variableField' || type === 'conditionalText' || type === 'hiddenParagraph';

/** The condition in the editor's spelling, or null where it is none the editor reads. */
export function normalCondition(src: string): string | null {
  const c = conditionOf(src, current);
  return c ? formatCondition(c) : null;
}

// What LibreOffice's field calculator knows without a declaration (sw/source/core/bastyp/
// calc.cxx: constants, document statistics, user data, functions and operators) and the
// sequences it predeclares. A save never declares one of these as a user field.
const LO_BUILTIN = new Set([
  'false', 'true', 'pi', 'e', 'tables', 'graf', 'ole', 'page', 'para', 'word', 'char', 'graph',
  'user_firstname', 'user_lastname', 'user_initials', 'user_company', 'user_street', 'user_country',
  'user_zipcode', 'user_city', 'user_title', 'user_position', 'user_tel_work', 'user_tel_home',
  'user_fax', 'user_email', 'user_state',
  'and', 'or', 'xor', 'not', 'eq', 'neq', 'leq', 'geq', 'l', 'g', 'lt', 'gt', 'le', 'ge',
  'sum', 'sqrt', 'mean', 'average', 'min', 'max', 'count', 'product', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
  'round', 'phd', 'pow', 'abs', 'sign', 'int', 'date', 'mod', 'tdif',
  'illustration', 'table', 'text', 'drawing', 'figure',
]);

/**
 * The variables these conditions read that the document neither declares nor LibreOffice
 * knows: a save declares each as an empty user field, so the condition stays the editor's.
 */
export function undeclaredConditionVars(conditions: Iterable<string>, declared: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const src of conditions) {
    const c = conditionOf(src, new Map());
    for (const n of c ? conditionVars(c) : []) if (!declared.has(n) && !LO_BUILTIN.has(n.toLowerCase())) out.add(n);
  }
  return [...out];
}

/** A condition of an ODF file over these variables or database columns alone, as the
 *  editor spells it and with the table it names; null for any other. */
export function conditionOfOdf(src: string, names: ReadonlySet<string>): { condition: string; source?: string } | null {
  const c = parseCondition(src);
  if (!c) return null;
  const { condition, source } = columnsOfOdf(c, names);
  const vars = conditionVars(condition);
  if ((!vars.length && !readsColumn(condition)) || !vars.every((n) => names.has(n))) return null;
  return { condition: formatCondition(condition), ...(source ? { source } : {}) };
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    userFields: {
      insertVariableField: (name: string) => ReturnType;
      /** A text names a column as «Column»; `columns` those it is to know besides the source's. */
      insertConditionalText: (attrs: { condition: string; then: string; else: string; columns?: string[] | null }) => ReturnType;
      updateConditionalText: (pos: number, attrs: { condition: string; then: string; else: string }) => ReturnType;
      setHiddenParagraph: (condition: string | null) => ReturnType;
    };
  }
}

const runMarks = (state: { storedMarks: readonly { type: { name: string }; attrs: unknown }[] | null; selection: { $to: { marks: () => readonly { type: { name: string }; attrs: unknown }[] } } }) =>
  (state.storedMarks ?? state.selection.$to.marks()).map((m) => ({ type: m.type.name, attrs: m.attrs }));

// The "database.table" an ODF file names a condition's columns under, written back as it came.
const sourceAttr = {
  default: null,
  parseHTML: (el: HTMLElement) => el.getAttribute('data-source'),
  renderHTML: (attrs: Record<string, unknown>) => (attrs.source ? { 'data-source': attrs.source } : {}),
};

export const VariableField = Node.create({
  name: 'variableField',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      name: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-variable-field') ?? '',
        renderHTML: (attrs) => ({ 'data-variable-field': attrs.name }),
      },
      text: { default: '', parseHTML: (el) => el.textContent ?? '', renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-variable-field]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), variableText(node.attrs)];
  },

  renderText({ node }) {
    return variableText(node.attrs);
  },

  // The description as a tooltip, set under the pointer so that no export or copy carries it.
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handleDOMEvents: {
          mouseover: (_view, event) => {
            const el = (event.target as Element | null)?.closest?.<HTMLElement>('[data-variable-field]');
            const note = el && described.get(el.dataset.variableField ?? '');
            if (note) el.title = note;
            else el?.removeAttribute('title');
            return false;
          },
        },
      },
    })];
  },

  addCommands() {
    return {
      insertVariableField: (name) => ({ commands, state }) => {
        const marks = runMarks(state);
        return commands.insertContent({ type: this.name, attrs: { name, text: current.get(name) ?? '' }, ...(marks.length ? { marks } : {}) } as JSONContent);
      },
    };
  },
});

export const ConditionalText = Node.create({
  name: 'conditionalText',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      condition: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-conditional-text') ?? '',
        renderHTML: (attrs) => ({ 'data-conditional-text': attrs.condition }),
      },
      then: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-then') ?? '',
        renderHTML: (attrs) => ({ 'data-then': attrs.then }),
      },
      else: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-else') ?? '',
        renderHTML: (attrs) => ({ 'data-else': attrs.else }),
      },
      // The columns the two texts name as «Column»; other quoted words are just words.
      columns: {
        default: null,
        parseHTML: (el) => jsonNames(el.getAttribute('data-columns')),
        renderHTML: (attrs) => (attrs.columns?.length ? { 'data-columns': JSON.stringify(attrs.columns) } : {}),
      },
      source: sourceAttr,
      text: { default: '', parseHTML: (el) => el.textContent ?? '', renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-conditional-text]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const text = conditionalResult(node.attrs);
    return text ? ['span', mergeAttributes(HTMLAttributes), text] : ['span', mergeAttributes(HTMLAttributes)];
  },

  renderText({ node }) {
    return conditionalResult(node.attrs);
  },

  addCommands() {
    return {
      insertConditionalText: (attrs) => ({ commands, state }) => {
        const condition = normalCondition(attrs.condition);
        if (condition === null) return false;
        const marks = runMarks(state);
        const full = { ...attrs, condition, columns: namedColumns({ ...attrs, condition }) };
        return commands.insertContent({ type: this.name, attrs: { ...full, text: conditionalResult(full) }, ...(marks.length ? { marks } : {}) } as JSONContent);
      },
      updateConditionalText: (pos, attrs) => ({ tr, state, dispatch }) => {
        const node = state.doc.nodeAt(pos);
        const condition = normalCondition(attrs.condition);
        if (node?.type.name !== this.name || condition === null) return false;
        const full = { ...node.attrs, ...attrs, condition, columns: namedColumns({ ...attrs, condition, columns: node.attrs.columns }) };
        if (dispatch) tr.setNodeMarkup(pos, undefined, { ...full, text: conditionalResult(full) });
        return true;
      },
    };
  },
});

// The paragraph's condition for hiding it: an empty atom at its start, which the formatting
// marks show as a small mark. setHiddenParagraph replaces one there, or removes it (null).
export const HiddenParagraph = Node.create({
  name: 'hiddenParagraph',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      condition: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-hidden-paragraph') ?? '',
        renderHTML: (attrs) => ({ 'data-hidden-paragraph': attrs.condition }),
      },
      source: sourceAttr,
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-hidden-paragraph]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes)];
  },

  renderText() {
    return '';
  },

  addCommands() {
    return {
      setHiddenParagraph: (condition) => ({ tr, state, dispatch }) => {
        const normal = condition === null ? null : normalCondition(condition);
        if (condition !== null && normal === null) return false;
        const $from = state.selection.$from;
        if (!$from.parent.isTextblock) return false;
        if (!dispatch) return true;
        const start = $from.start();
        const own: number[] = [];
        let source: string | null = null;
        $from.parent.forEach((child, offset) => { if (child.type.name === this.name) { own.push(start + offset); source ??= child.attrs.source; } });
        for (const at of own.reverse()) tr.delete(at, at + 1);
        if (normal !== null) tr.insert(start, this.type.create({ condition: normal, source }));
        dispatch(tr);
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: hiddenKey,
      state: {
        init: (_, state) => hiddenParagraphs(state.doc),
        apply: (tr, set) => {
          if (tr.getMeta(hiddenKey)) return hiddenParagraphs(tr.doc);
          if (!tr.docChanged) return set;
          return set.find().length || bringsHidden(tr.steps) ? hiddenParagraphs(tr.doc) : set.map(tr.mapping, tr.doc);
        },
      },
      props: { decorations: (state) => hiddenKey.getState(state) },
    })];
  },
});
