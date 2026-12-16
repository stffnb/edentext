// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { hiddenTextShown } from './hiddenText';
import { conditionalResult } from './userFields';

// A field of the file the editor has no model for (AUTHOR, DOCPROPERTY, IF, a Zotero
// citation; ODF text:title, text:user-field-get, …): an inline atom showing the result the
// file cached and carrying the field itself, which its own format's export writes back as
// it came. `code` is a DOCX field instruction or an ODF field element's XML, `decl` the ODF
// variable declaration it reads. The other format gets the cached result as text.
// One with an empty result (a hidden ODF field, a DOCX field without one) takes no room,
// and the caret, Backspace and Delete pass over it while the formatting marks are off.

export type ForeignFieldFormat = 'docx' | 'odf';

export const ForeignField = Node.create({
  name: 'foreignField',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      format: {
        default: 'docx',
        parseHTML: (el) => (el.getAttribute('data-foreign-field') === 'odf' ? 'odf' : 'docx'),
        renderHTML: (attrs) => ({ 'data-foreign-field': attrs.format }),
      },
      code: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-code') ?? '',
        renderHTML: (attrs) => ({ 'data-code': attrs.code }),
      },
      decl: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-decl'),
        renderHTML: (attrs) => (attrs.decl ? { 'data-decl': attrs.decl } : {}),
      },
      text: {
        default: '',
        parseHTML: (el) => el.textContent ?? '',
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-foreign-field]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const text = String(node.attrs.text ?? '');
    // Childless when empty, which editor.css's :empty reads.
    return text ? ['span', mergeAttributes(HTMLAttributes), text] : ['span', mergeAttributes(HTMLAttributes)];
  },

  renderText({ node }) {
    return String(node.attrs.text ?? '');
  },

  addProseMirrorPlugins() {
    return [new Plugin({ key: new PluginKey('emptyFields'), props: { handleKeyDown: passEmptyFields } })];
  },
});

// Conditional text choosing an empty text is one too, and a hidden paragraph's condition.
const isEmptyField = (n: PMNode | null | undefined): boolean =>
  (n?.type.name === 'foreignField' && !n.attrs.text) || (n?.type.name === 'conditionalText' && !conditionalResult(n.attrs)) || n?.type.name === 'hiddenParagraph';

// Moves the caret past the empty fields it is about to step or delete into, then lets the
// key run on, so an invisible field is neither a dead keystroke nor deleted unseen.
function passEmptyFields(view: EditorView, e: KeyboardEvent): boolean {
  const arrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  if ((!arrow && e.key !== 'Backspace' && e.key !== 'Delete') || e.altKey || e.metaKey || e.ctrlKey) return false;
  const { selection, doc } = view.state;
  if (!(selection instanceof TextSelection) || (!selection.empty && !(arrow && e.shiftKey))) return false;
  if (hiddenTextShown(view.dom)) return false;
  let forward = e.key === 'Delete';
  if (arrow) {
    const at = view.domAtPos(selection.head).node;
    const el = at.nodeType === 1 ? (at as Element) : at.parentElement;
    forward = (e.key === 'ArrowRight') !== (!!el && getComputedStyle(el).direction === 'rtl');
  }
  let pos = selection.head;
  while (isEmptyField(forward ? doc.resolve(pos).nodeAfter : doc.resolve(pos).nodeBefore)) pos += forward ? 1 : -1;
  if (pos === selection.head) return false;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, arrow && e.shiftKey ? selection.anchor : pos, pos)));
  return false;
}
