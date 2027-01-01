// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { backLayer } from '../../utils/backButton.svelte';
import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection, type Transaction } from '@tiptap/pm/state';
import { atomAttrTr } from './image';
import { closeGroup } from '../undo';
import { typingMoves } from '../typingMoves';
import { restrictionMode } from '../../storage/editRestriction.svelte';
import { editsHeld, refusesEdit } from '../../collab/reading.svelte';
import { stepToControl } from './editRestriction';
import { FORCE_PAGE_RECALC } from './pageBreaks';
import { focusInPlace } from './overlay';
import { zoomOf } from '../../storage/uiScale.svelte';
import { locale, t } from '../../i18n/i18n.svelte';
import {
  defaultDateFormat, docxPicture, findFormat, localeTag, parsePicture, renderFormat,
} from '../../utils/dateTime';
import { inCaretFormat } from '../caretFormat';

// An inline form control (Word's content control, LibreOffice's loext:content-control):
// a checkbox, a drop-down or combo box, a date picker or a plain text field. An atom
// carrying its value, so a click edits it as one transaction and both files write it
// as one element. `text` is what the control shows (and prints) for every kind but the
// checkbox; empty, the control shows its placeholder.

export type ControlKind = 'checkbox' | 'dropdown' | 'combobox' | 'date' | 'text';
export const CONTROL_KINDS: readonly ControlKind[] = ['checkbox', 'dropdown', 'combobox', 'date', 'text'];
export type ControlItem = { display: string; value: string };

export interface ContentControlAttrs {
  kind: ControlKind;
  /** The title (Word's alias), shown on hover. */
  alias: string;
  tag: string;
  placeholder: string;
  text: string;
  checked: boolean;
  checkedChar: string;
  uncheckedChar: string;
  items: ControlItem[];
  /** ISO calendar date (YYYY-MM-DD) of a date control, '' while none is picked. */
  date: string;
  /** The display picture, in the shared Word/LibreOffice spelling ('dd.MM.yyyy'). */
  dateFormat: string;
  dateLang: string;
  /** A legacy form field (DOCX FORMCHECKBOX/FORMDROPDOWN/FORMTEXT, ODF field:fieldmark),
   *  written back as one: `tag` is its name, `alias` its status-bar text. */
  legacy: boolean;
  /** The legacy field's settings the control has no slot for: `help`, a text field's
   *  `maxLength`, `type` and `format`, a box's `default` and `size`, a list's `default`. */
  legacyProps: Record<string, string>;
  /** The DOCX properties beyond these, as one entry of utils/docxSdt.ts. */
  docxSdt: string;
}

export const OPEN_FORM_CONTROL_DIALOG_EVENT = 'odf-form-control-dialog';
export const CHECKED_CHAR = '☒';
export const UNCHECKED_CHAR = '☐';

// What the control shows, and what a print or an export without controls carries.
export function controlText(a: Partial<ContentControlAttrs>): string {
  if (a.kind === 'checkbox') return a.checked ? (a.checkedChar || CHECKED_CHAR) : (a.uncheckedChar || UNCHECKED_CHAR);
  return String(a.text || a.placeholder || (isLegacyField(a) ? EMPTY_FORM_TEXT : ''));
}

export function showsPlaceholder(a: Partial<ContentControlAttrs>): boolean {
  return a.kind !== 'checkbox' && !a.text;
}

// The prompt of a control that has none of its own.
function defaultPrompt(kind: ControlKind): string {
  const m = t().formControl;
  return kind === 'date' ? m.datePlaceholder : kind === 'text' ? m.textPlaceholder : m.listPlaceholder;
}

// A date in the control's picture; the ISO value itself where the picture names no date.
export function formatControlDate(iso: string, picture: string, lang: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  const tokens = parsePicture(picture || 'yyyy-MM-dd');
  if (!tokens) return iso.slice(0, 10);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return renderFormat({ key: '', kind: 'date', tokens }, d, lang || localeTag(locale()));
}

export function defaultPicture(): string {
  const fmt = findFormat(defaultDateFormat(locale()));
  return fmt ? docxPicture(fmt) : 'yyyy-MM-dd';
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    contentControl: {
      insertContentControl: (kind: ControlKind, attrs?: Partial<ContentControlAttrs>) => ReturnType;
      /** Changes the control at `pos` (the selected one when omitted). */
      updateContentControl: (attrs: Partial<ContentControlAttrs>, pos?: number) => ReturnType;
    };
  }
}

/** What a module compiled into the build says of a control:
 *  `fixed`, its value is not typed here; `shows`, drawn in place of its text; `mark`, a class. */
export type ControlLook = { fixed?: boolean; shows?: string; mark?: string };
let lookOf: (a: ContentControlAttrs) => ControlLook | null = () => null;
export function setControlLook(fn: typeof lookOf): void { lookOf = fn; }
export const controlFixed = (node: PMNode): boolean => lookOf(node.attrs as ContentControlAttrs)?.fixed === true;

/** Draws every control again after its look changed, and lays the pages out anew. */
export function repaintControls(editor: Editor | null): void {
  for (const el of document.querySelectorAll('.pm-content-control')) el.dispatchEvent(new CustomEvent(REPAINT));
  if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(FORCE_PAGE_RECALC, true).setMeta('addToHistory', false));
}

// The selected control, if the selection is one.
export function selectedControl(editor: Editor | null): { pos: number; node: PMNode } | null {
  const sel = editor?.state.selection;
  return sel instanceof NodeSelection && sel.node.type.name === 'contentControl' ? { pos: sel.from, node: sel.node } : null;
}

// Puts the caret behind the selected control and the space that follows it, so typing goes on
// there. Filling in a form, the selection stays on the controls, where Tab steps from.
function caretBehind(tr: Transaction): boolean {
  const sel = tr.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'contentControl' || restrictionMode() === 'forms') return false;
  const next = sel.$to.nodeAfter;
  const spaced = !!next?.isText && /^[ \u00a0]/.test(next.text!);
  tr.setSelection(TextSelection.create(tr.doc, sel.to + (spaced ? 1 : 0)));
  return true;
}

// A value given to the control at `pos`, one undo step of its own; `leave` goes on behind it.
function giveValue(editor: Editor, pos: number, attrs: Partial<ContentControlAttrs>, leave = false): boolean {
  const now = editor.state.doc.nodeAt(pos)?.attrs ?? {};
  const same = Object.entries(attrs).every(([k, v]) => now[k] === v);
  const chain = editor.chain().command(({ tr }) => { closeGroup(tr); return true; });
  if (leave) chain.setNodeSelection(pos);
  if (!same) chain.updateContentControl(attrs, pos);
  if (leave) chain.command(({ tr }) => { caretBehind(tr); return true; });
  const done = chain.run();
  // The next edit starts a step too, however soon it comes.
  const { tr } = editor.state;
  closeGroup(tr);
  editor.view.dispatch(tr);
  return done;
}

// Opens the properties dialog (EventDialogs.svelte) for the control at `pos`.
export function openControlProperties(pos: number): void {
  if (refusesEdit()) return;
  window.dispatchEvent(new CustomEvent(OPEN_FORM_CONTROL_DIALOG_EVENT, { detail: { pos } }));
}

// The Insert menus' entry: a list starts empty, so its items are asked for at once.
export function insertFormControl(editor: Editor | null, kind: ControlKind): void {
  if (!editor?.chain().focus().insertContentControl(kind).run()) return;
  if (kind === 'dropdown' || kind === 'combobox') openControlProperties(editor.state.selection.from - 1);
}

// The attrs one HTML attribute carries, so a copy keeps the whole control.
const DATA = 'data-content-control';
function dataOf(el: HTMLElement): Record<string, unknown> {
  try { return JSON.parse(el.getAttribute(DATA) || '{}') as Record<string, unknown>; } catch { return {}; }
}

const DEFAULTS: ContentControlAttrs = {
  kind: 'text', alias: '', tag: '', placeholder: '', text: '', checked: false,
  checkedChar: CHECKED_CHAR, uncheckedChar: UNCHECKED_CHAR, items: [], date: '', dateFormat: '', dateLang: '',
  legacy: false, legacyProps: {}, docxSdt: '',
};

export const ContentControl = Node.create({
  name: 'contentControl',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    const attrs: Record<string, { default: unknown; parseHTML: (el: HTMLElement) => unknown; renderHTML: () => Record<string, never> }> = {};
    for (const [key, def] of Object.entries(DEFAULTS)) {
      attrs[key] = {
        default: def,
        parseHTML: (el) => {
          const v = dataOf(el)[key];
          return v === undefined || typeof v !== typeof def ? def : v;
        },
        renderHTML: () => ({}),
      };
    }
    return attrs;
  },

  parseHTML() {
    return [{ tag: `span[${DATA}]` }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const a = node.attrs as ContentControlAttrs;
    return ['span', mergeAttributes(HTMLAttributes, renderAttrs(a), { class: 'pm-content-control' }), controlText(a)];
  },

  renderText({ node }) {
    return controlText(node.attrs as ContentControlAttrs);
  },

  addCommands() {
    return {
      insertContentControl: (kind, attrs = {}) => ({ commands, state }) => {
        const base: Partial<ContentControlAttrs> = kind === 'checkbox' ? {}
          : { placeholder: defaultPrompt(kind), ...(kind === 'date' ? { dateFormat: defaultPicture(), dateLang: localeTag(locale()) } : {}) };
        return commands.insertContent(inCaretFormat(state, {
          type: this.name,
          attrs: { ...base, ...attrs, kind },
        }));
      },
      updateContentControl: (attrs, at) => ({ state, dispatch }) => {
        const pos = at ?? (state.selection instanceof NodeSelection ? state.selection.from : -1);
        const node = pos >= 0 ? state.doc.nodeAt(pos) : null;
        if (node?.type.name !== this.name) return false;
        const next = { ...node.attrs, ...attrs } as ContentControlAttrs;
        // A date control's shown text follows its date and picture.
        if (next.kind === 'date' && ('date' in attrs || 'dateFormat' in attrs)) {
          next.text = formatControlDate(next.date, next.dateFormat, next.dateLang);
        }
        // Emptied, one without a prompt gets the usual one: nothing would be left to see or press.
        if (node.attrs.text && !next.text && !next.placeholder && !next.legacy && next.kind !== 'checkbox') next.placeholder = defaultPrompt(next.kind);
        dispatch?.(atomAttrTr(state, pos, { ...next }, node.marks));
        return true;
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      // Space ticks a selected checkbox; Enter opens a selected control's value editor.
      Space: () => {
        const c = selectedControl(this.editor);
        if (!c || c.node.attrs.kind !== 'checkbox' || controlFixed(c.node) || !this.editor.isEditable) return false;
        return giveValue(this.editor, c.pos, { checked: !c.node.attrs.checked });
      },
      Enter: () => {
        const c = selectedControl(this.editor);
        if (!c || c.node.attrs.kind === 'checkbox' || controlFixed(c.node) || !this.editor.isEditable) return false;
        this.editor.view.nodeDOM(c.pos)?.dispatchEvent(new CustomEvent(OPEN_EDITOR));
        return true;
      },
      // Word's key for a selected list or date control: open its choices.
      'Alt-ArrowDown': () => {
        const c = selectedControl(this.editor);
        if (!c || !hasChoices(c.node.attrs.kind) || controlFixed(c.node) || !this.editor.isEditable) return false;
        this.editor.view.nodeDOM(c.pos)?.dispatchEvent(new CustomEvent(OPEN_EDITOR, { detail: 'list' }));
        return true;
      },
    };
  },

  // Text typed at a selected control goes behind it instead of taking its place; Delete and
  // Backspace remove it.
  addProseMirrorPlugins() {
    const { editor } = this;
    // Filling in a form, a key typed at a selected text opens its field, which takes the key;
    // so does one that starts an accent ('Dead') or an input method's text ('Process').
    return [typingMoves(caretBehind), new Plugin({
      props: {
        handleKeyDown: (view, e) => {
          const c = restrictionMode() === 'forms' ? selectedControl(editor) : null;
          if (!c || (c.node.attrs.kind !== 'text' && c.node.attrs.kind !== 'combobox') || controlFixed(c.node)
            || (e.key.length !== 1 && e.key !== 'Dead' && e.key !== 'Process') || e.ctrlKey || e.metaKey || e.isComposing) return false;
          const dom = view.nodeDOM(c.pos);
          dom?.dispatchEvent(new CustomEvent(OPEN_EDITOR));
          const field = document.querySelector<HTMLInputElement>('.cc-popover input');
          field?.focus();
          field?.select();
          return false;
        },
      },
    })];
  },

  addNodeView() {
    return ({ editor, getPos, node }) => new ContentControlView(editor, getPos as () => number | undefined, node);
  },
});

// Opens the value editor by key; with the detail 'list' a combo box's keys go to its items.
const OPEN_EDITOR = 'cc-open';
const REPAINT = 'cc-repaint';

// The kinds that get a drop-down button: lists and the date picker.
function hasChoices(kind: unknown): boolean {
  return kind === 'dropdown' || kind === 'combobox' || kind === 'date';
}

const SVG = 'http://www.w3.org/2000/svg';
const CHEVRON = ['M3.5 6 8 10.5 12.5 6'];
const CALENDAR = ['M3 3.5h10v9.5H3z', 'M3 6.5h10', 'M5.5 2v3M10.5 2v3'];

// The screen-only drop-down button just past a list or date control's end. Absolutely
// placed (editor.css), so it takes no room in the line; a press on it reaches the
// control's own mousedown, which opens the choices. The PDF copy drops it (pdf.ts) and
// print hides it.
function arrowButton(kind: ControlKind): HTMLElement {
  const m = t().formControl;
  const b = document.createElement('span');
  b.className = 'cc-arrow';
  b.setAttribute('role', 'button');
  b.setAttribute('aria-label', kind === 'date' ? m.chooseDate : m.showChoices);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of kind === 'date' ? CALENDAR : CHEVRON) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  b.append(svg);
  return b;
}

// The keys of an open list: the arrows walk its buttons, Home, End and a letter its items.
function walkItems(pop: HTMLElement, e: KeyboardEvent): void {
  const all = [...pop.querySelectorAll<HTMLButtonElement>('button')];
  const items = all.filter((b) => b.classList.contains('cc-item'));
  const at = document.activeElement as HTMLElement;
  const i = all.indexOf(at as HTMLButtonElement);
  let next: HTMLButtonElement | undefined;
  if (e.key === 'ArrowDown') next = all[(i + 1) % all.length];
  else if (e.key === 'ArrowUp') next = all[(i > 0 ? i : all.length) - 1];
  else if (at instanceof HTMLInputElement) return;
  else if (e.key === 'Home') next = items[0];
  else if (e.key === 'End') next = items[items.length - 1];
  else if (e.key === 'Enter' || e.key === ' ') {
    // A key still held from opening the list chooses nothing.
    if (e.repeat) e.preventDefault();
    return;
  } else if (e.key.length === 1) {
    const key = e.key.toLocaleLowerCase();
    next = [...items.slice(i + 1), ...items].find((b) => b.textContent!.trim().toLocaleLowerCase().startsWith(key));
  } else return;
  e.preventDefault();
  next?.focus();
}

class ContentControlView {
  dom: HTMLElement;
  private node: PMNode;
  private popover: HTMLElement | null = null;
  private closed: (() => void) | null = null;
  private mark = '';
  private touched = false;
  private closeOnOutside = (e: Event) => {
    if (this.popover && !this.popover.contains(e.target as globalThis.Node) && !this.dom.contains(e.target as globalThis.Node)) {
      // Its field reports what was typed only as it loses the focus, not as it is removed.
      this.popover.querySelector('input')?.blur();
      this.close();
    }
  };

  constructor(private editor: Editor, private getPos: () => number | undefined, node: PMNode) {
    this.node = node;
    this.dom = document.createElement('span');
    this.dom.setAttribute('contenteditable', 'false');
    this.paint();
    this.dom.addEventListener('pointerdown', (e) => { this.touched = e.pointerType === 'touch'; });
    this.dom.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.editor.isEditable) return;
      const pos = this.getPos();
      if (pos === undefined) return;
      if (this.node.attrs.kind === 'checkbox' && !controlFixed(this.node)) {
        e.preventDefault();
        giveValue(this.editor, pos, { checked: !this.node.attrs.checked }, true);
        // A tap ticks without bringing up the screen keyboard.
        if (!this.touched) focusInPlace(this.editor.view);
        return;
      }
      e.preventDefault();
      this.editor.chain().focus().setNodeSelection(pos).run();
      if (!controlFixed(this.node)) this.toggle();
    });
    this.dom.addEventListener(OPEN_EDITOR, (e) => this.open((e as CustomEvent).detail ?? 'value'));
    this.dom.addEventListener(REPAINT, () => this.paint());
  }

  private paint(): void {
    const a = this.node.attrs as ContentControlAttrs;
    const shown = renderAttrs(a);
    for (const name of Array.from(this.dom.attributes)) {
      // The class and style may carry a style's run box (runBox.ts).
      if (!['contenteditable', 'class', 'style'].includes(name.name)) this.dom.removeAttribute(name.name);
    }
    for (const [k, v] of Object.entries(shown)) this.dom.setAttribute(k, v);
    this.dom.classList.add('pm-content-control');
    const look = lookOf(a);
    if (this.mark) this.dom.classList.remove(this.mark);
    if ((this.mark = look?.mark ?? '')) this.dom.classList.add(this.mark);
    const shows = look?.shows ?? controlText(a);
    this.dom.textContent = shows;
    this.dom.classList.toggle('cc-blank', !shows.trim());
    if (hasChoices(a.kind) && !look?.fixed) this.dom.append(arrowButton(a.kind));
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.paint();
    return true;
  }

  private toggle(): void {
    if (this.popover) this.close();
    else this.open();
  }

  // The value as a field in the popover changes; the field keeps the keys.
  private set(attrs: Partial<ContentControlAttrs>): void {
    const pos = this.getPos();
    if (pos !== undefined) giveValue(this.editor, pos, attrs);
  }

  // The value chosen: the popover goes, and the text has the keys behind the control.
  private choose(attrs: Partial<ContentControlAttrs>): void {
    const pos = this.getPos();
    this.close();
    if (pos === undefined) return;
    giveValue(this.editor, pos, attrs, true);
    focusInPlace(this.editor.view);
  }

  // `byKey`: what the keys go to; opened by the mouse, a list leaves them in the text.
  private open(byKey?: 'value' | 'list'): void {
    this.close();
    const a = this.node.attrs as ContentControlAttrs;
    const m = t().formControl;
    const pop = document.createElement('div');
    pop.className = 'cc-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', a.alias || m.kinds[a.kind]);
    const button = (label: string, cls: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    };
    if (a.kind === 'dropdown' || a.kind === 'combobox') {
      for (const item of a.items) {
        pop.append(button(item.display, item.display === a.text ? 'cc-item cc-current' : 'cc-item', () => this.choose({ text: item.display })));
      }
      if (!a.items.length) {
        const empty = document.createElement('div');
        empty.className = 'cc-empty';
        empty.textContent = m.noItems;
        pop.append(empty);
      }
    }
    if (a.kind === 'combobox' || a.kind === 'text') {
      const input = document.createElement('input');
      input.type = 'text';
      input.value = a.text;
      input.placeholder = a.placeholder;
      input.setAttribute('aria-label', m.value);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); this.choose({ text: input.value }); }
      });
      input.addEventListener('change', () => this.set({ text: input.value }));
      pop.append(input);
      if (byKey !== 'list' || !a.items.length) queueMicrotask(() => input.focus());
    }
    if (a.kind === 'date') {
      const input = document.createElement('input');
      input.type = 'date';
      input.value = a.date;
      input.setAttribute('aria-label', m.value);
      // The calendar's pick is the choice; typed, each part of the date reports a change.
      let typing = false;
      input.addEventListener('keydown', (e) => {
        typing = true;
        if (e.key === 'Enter') { e.preventDefault(); this.choose({ date: input.value }); }
      });
      input.addEventListener('pointerdown', () => { typing = false; });
      input.addEventListener('change', () => (typing ? this.set({ date: input.value }) : this.choose({ date: input.value })));
      pop.append(input);
      queueMicrotask(() => input.focus());
    }
    if (!editsHeld()) {
      pop.append(button(m.properties, 'cc-props', () => {
        this.close();
        const pos = this.getPos();
        if (pos !== undefined) openControlProperties(pos);
      }));
    }
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.close(); focusInPlace(this.editor.view); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Filling in a form, Tab gives the field's value and goes on to the next control; a
      // drop-down, which has no field, it leaves as it is.
      if (e.key === 'Tab') {
        const forms = restrictionMode() === 'forms';
        if (!forms && a.kind !== 'dropdown') return;
        e.preventDefault();
        const field = pop.querySelector('input');
        this.choose(field ? { [a.kind === 'date' ? 'date' : 'text']: field.value } : {});
        if (!forms) return;
        const tr = stepToControl(this.editor.state, e.shiftKey ? -1 : 1);
        if (tr) this.editor.view.dispatch(tr);
        return;
      }
      if (a.kind === 'dropdown' || a.kind === 'combobox') walkItems(pop, e);
    });
    // A manual popover: the top layer gives it the window frame and the interface zoom,
    // so the viewport coordinates are divided by that zoom.
    pop.setAttribute('popover', 'manual');
    document.body.append(pop);
    pop.showPopover?.();
    const r = this.dom.getBoundingClientRect();
    const z = zoomOf(pop);
    pop.style.left = `${Math.round(r.left / z)}px`;
    pop.style.top = `${Math.round((r.bottom + 2) / z)}px`;
    if (byKey && (a.kind === 'dropdown' || (byKey === 'list' && a.kind === 'combobox' && a.items.length))) {
      pop.tabIndex = -1;
      (pop.querySelector<HTMLElement>('.cc-current') ?? pop.querySelector<HTMLElement>('.cc-item') ?? pop).focus();
    }
    this.popover = pop;
    this.closed = backLayer(() => this.close());
    document.addEventListener('mousedown', this.closeOnOutside, true);
  }

  private close(): void {
    this.popover?.remove();
    this.popover = null;
    this.closed?.();
    this.closed = null;
    document.removeEventListener('mousedown', this.closeOnOutside, true);
  }

  stopEvent(e: Event): boolean {
    return e.type === 'mousedown';
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.close();
  }
}

// Whether the control goes out as a legacy form field: only those three kinds exist as one.
export function isLegacyField(a: Partial<ContentControlAttrs>): boolean {
  return !!a.legacy && (a.kind === 'checkbox' || a.kind === 'dropdown' || a.kind === 'text');
}

// Word's and LibreOffice's result of a text form field nobody filled in: five en spaces.
export const EMPTY_FORM_TEXT = '\u2002'.repeat(5);

// The attrs that differ from the defaults: what an importer sets and a copy carries.
export function ownControlAttrs(a: Partial<ContentControlAttrs> | Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(a).filter(([k, v]) =>
    k in DEFAULTS && JSON.stringify(v) !== JSON.stringify(DEFAULTS[k as keyof ContentControlAttrs])));
}

// The HTML attributes renderHTML writes, for the node view to mirror.
function renderAttrs(a: ContentControlAttrs): Record<string, string> {
  return {
    [DATA]: JSON.stringify(ownControlAttrs(a)),
    'data-kind': a.kind,
    ...(showsPlaceholder(a) ? { 'data-showing-placeholder': '' } : {}),
    ...(a.alias ? { title: a.alias } : {}),
  };
}
