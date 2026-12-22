// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { normalizeTableRaw, type TableRawPlace } from '../../utils/docxTableRaw';

const at = (types: string[], place: TableRawPlace) => ({
  types,
  attributes: {
    docxRaw: {
      default: null,
      parseHTML: (element: HTMLElement) => normalizeTableRaw(place, element.getAttribute('data-docx-raw')),
      renderHTML: (attributes: Record<string, unknown>) => {
        const raw = normalizeTableRaw(place, attributes.docxRaw);
        return raw ? { 'data-docx-raw': JSON.stringify(raw) } : {};
      },
    },
  },
});

// DOCX table properties drawn by nobody (utils/docxTableRaw.ts), carried for its export.
export const TableDocxRaw = Extension.create({
  name: 'tableDocxRaw',
  addGlobalAttributes() {
    return [at(['table'], 'table'), at(['tableRow'], 'row'), at(['tableCell', 'tableHeader'], 'cell')];
  },
});
