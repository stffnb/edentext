// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Fragment, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { isInTable, selectedRect } from './tableSelection';
import { onTableParts } from './tableParts';
import { REBUILDING } from './trackChanges';

// Word's Convert Text to Table and Convert to Text (LibreOffice's Table ▸ Convert). A
// separator character splits each paragraph into cells; `paragraph` makes every paragraph
// one cell, `columns` of them to a row. Pasted text is never converted by itself.

export type TableSeparator = 'tab' | 'semicolon' | 'comma' | 'paragraph';
export const TABLE_SEPARATORS: TableSeparator[] = ['tab', 'semicolon', 'comma', 'paragraph'];
const CHAR: Record<Exclude<TableSeparator, 'paragraph'>, string> = { tab: '\t', semicolon: ';', comma: ',' };

/** Event the dialog listens for; detail is the direction. */
export const OPEN_TABLE_CONVERT_EVENT = 'odf-open-table-convert';
export const openTableConvert = (mode: 'toTable' | 'toText') => window.dispatchEvent(new CustomEvent(OPEN_TABLE_CONVERT_EVENT, { detail: mode }));

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableConvert: {
      /** The paragraphs the selection touches become a table. */
      textToTable: (separator: TableSeparator, columns?: number) => ReturnType;
      /** The cursor's table becomes paragraphs, its cells joined by the separator. */
      tableToText: (separator: TableSeparator) => ReturnType;
    };
  }
}

// A text block's content cut at every separator character, the separators left out.
function splitAt(block: PMNode, ch: string): Fragment[] {
  const cuts: number[] = [];
  block.forEach((child, offset) => {
    if (!child.isText) return;
    for (let i = child.text!.indexOf(ch); i >= 0; i = child.text!.indexOf(ch, i + 1)) cuts.push(offset + i);
  });
  const parts: Fragment[] = [];
  let from = 0;
  for (const at of cuts) { parts.push(block.content.cut(from, at)); from = at + 1; }
  parts.push(block.content.cut(from));
  return parts;
}

const cellBlock = (block: PMNode, content: Fragment) => block.type.create({ ...block.attrs, breakBefore: null, sectionBreak: null }, content, block.marks);

function buildTable(schema: Schema, blocks: PMNode[], separator: TableSeparator, columns: number): PMNode {
  const { table, tableRow, tableCell, paragraph } = schema.nodes;
  let rows: PMNode[][];
  if (separator === 'paragraph') {
    const n = Math.max(1, columns);
    rows = [];
    for (let i = 0; i < blocks.length; i += n) rows.push(blocks.slice(i, i + n).map((b) => cellBlock(b, b.content)));
  } else {
    rows = blocks.map((b) => splitAt(b, CHAR[separator]).map((part) => cellBlock(b, part)));
  }
  const width = Math.max(...rows.map((r) => r.length));
  return table.create(null, rows.map((cells) => tableRow.create(null, Array.from({ length: width }, (_, i) =>
    tableCell.create(null, cells[i] ?? paragraph.create())))));
}

// The table's blocks as text: a row is one paragraph, its cells joined by the separator; a
// cell's later paragraphs and nested blocks stay blocks of their own, as in Word.
function tableBlocks(schema: Schema, table: PMNode, separator: TableSeparator): PMNode[] {
  const out: PMNode[] = [];
  const sep = separator === 'paragraph' ? null : schema.text(CHAR[separator]);
  table.forEach((row) => {
    let line: PMNode | null = null;
    row.forEach((cell, _o, k) => {
      cell.forEach((block, _p, j) => {
        if (!block.isTextblock) {
          if (line) out.push(line);
          line = null;
          out.push(block);
          return;
        }
        if (sep && j === 0 && k > 0 && line) line = line.copy(line.content.append(Fragment.from(sep)).append(block.content));
        else if (sep && j === 0 && k > 0) line = block.copy(Fragment.from(sep).append(block.content));
        else { if (line) out.push(line); line = block; }
      });
    });
    if (line) out.push(line);
  });
  return out.length ? out : [schema.nodes.paragraph.create()];
}

export const TableConvert = Extension.create({
  name: 'tableConvert',

  addCommands() {
    return {
      textToTable: (separator, columns = 1) => ({ state, tr }) => {
        const { $from, $to } = state.selection;
        const range = $from.blockRange($to);
        if (!range) return false;
        const blocks: PMNode[] = [];
        for (let i = range.startIndex; i < range.endIndex; i++) blocks.push(range.parent.child(i));
        if (!blocks.every((b) => b.isTextblock)) return false;
        const node = buildTable(state.schema, blocks, separator, columns);
        if (!range.parent.canReplaceWith(range.startIndex, range.endIndex, node.type)) return false;
        tr.setMeta(REBUILDING, true);
        tr.replaceWith(range.start, range.end, node);
        tr.setSelection(Selection.near(tr.doc.resolve(range.start + 1)));
        return true;
      },
      tableToText: (separator) => onTableParts(({ state, tr }) => {
        if (!isInTable(state)) return false;
        const rect = selectedRect(state);
        const pos = rect.tableStart - 1;
        tr.setMeta(REBUILDING, true);
        tr.replaceWith(pos, pos + rect.table.nodeSize, tableBlocks(state.schema, rect.table, separator));
        tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
        return true;
      }),
    };
  },
});
