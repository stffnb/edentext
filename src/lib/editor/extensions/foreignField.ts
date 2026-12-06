import { Node, mergeAttributes } from '@tiptap/core';

// A field of the file the editor has no model for (AUTHOR, DOCPROPERTY, IF, a Zotero
// citation; ODF text:title, text:user-field-get, …): an inline atom showing the result the
// file cached and carrying the field itself, which its own format's export writes back as
// it came. `code` is a DOCX field instruction or an ODF field element's XML, `decl` the ODF
// variable declaration it reads. The other format gets the cached result as text.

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
    return ['span', mergeAttributes(HTMLAttributes), String(node.attrs.text ?? '')];
  },

  renderText({ node }) {
    return String(node.attrs.text ?? '');
  },
});
