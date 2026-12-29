// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, docxPicture, findFormat, toDateValue } from '../../utils/dateTime';
import { FORCE_PAGE_RECALC } from './pageBreaks';
import { LOCKABLE_FIELDS } from './fieldLock';
import { pageFieldInstr } from '../../utils/pageFieldFormat';
import { docInfoText } from './docInfoField';
import { docVariableInstr, parseCondition, wordIfField } from '../../utils/fieldCondition';

// Field codes (Alt+F9, both word processors' View ▸ Field Codes / Field Names): every field
// shows its kind and settings in braces instead of its result. A view of the body only;
// nothing reaches the document or a file. The lock (Word's w:fldLock) is `toggleFieldLock`.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    fieldCodes: {
      toggleFieldCodes: () => ReturnType;
      toggleFieldLock: (pos: number) => ReturnType;
    };
  }
}

const DOC_INFO_CODES: Record<string, string> = {
  title: 'TITLE', author: 'AUTHOR', subject: 'SUBJECT', keywords: 'KEYWORDS', description: 'COMMENTS', fileName: 'FILENAME',
};

// What a field shows with codes on, in Word's spelling; null for a node that is no field.
export function fieldCode(node: PMNode): string | null {
  const a = node.attrs;
  switch (node.type.name) {
    case 'pageNumber': case 'pageCount': return pageFieldInstr(node.type.name, a.format);
    case 'chapterField': return `STYLEREF ${Number(a.level) || 1}`;
    case 'dateTimeField': {
      const time = a.kind === 'time';
      const fmt = findFormat(String(a.format ?? '')) ?? findFormat(time ? DEFAULT_TIME_FORMAT : DEFAULT_DATE_FORMAT);
      return `${time ? 'TIME' : 'DATE'}${fmt ? ` \\@ "${docxPicture(fmt)}"` : ''}`;
    }
    case 'docInfoField': return DOC_INFO_CODES[String(a.kind)] ?? 'TITLE';
    case 'crossRef': {
      const verb = a.format === 'page' ? 'PAGEREF' : a.kind === 'note' ? 'NOTEREF' : 'REF';
      return `${verb} ${String(a.name ?? '')}`;
    }
    case 'variableField': return docVariableInstr(String(a.name ?? ''));
    case 'conditionalText': {
      const c = parseCondition(String(a.condition ?? ''));
      if (!c) return 'IF';
      const code = (f: ReturnType<typeof wordIfField>): string => f.instr.map((p) => (typeof p === 'string' ? p : `{ ${code(p)} }`)).join('');
      return code(wordIfField(c, String(a.then ?? ''), String(a.else ?? ''), new Map(), '', a.columns));
    }
    case 'mergeField': return `MERGEFIELD ${String(a.name ?? '')}`;
    case 'sequenceField': return `SEQ ${String(a.category ?? '')}`;
    case 'bibliographyEntry': return `CITATION ${String(a.identifier ?? '')}`;
    case 'foreignField': {
      const code = String(a.code ?? '');
      if (a.format === 'docx') return code.trim();
      return /^<([\w:-]+)/.exec(code)?.[1] ?? 'FIELD';
    }
    default: return null;
  }
}

const fieldCodesKey = new PluginKey<boolean>('fieldCodes');

export const fieldCodesShown = (state: EditorState): boolean => fieldCodesKey.getState(state) === true;

// Whether the field at `pos` keeps its result through updates.
export function fieldLocked(node: PMNode | null | undefined): boolean | null {
  const attr = node ? LOCKABLE_FIELDS[node.type.name] : undefined;
  return attr ? node!.attrs[attr] === true : null;
}

const cache = new WeakMap<PMNode, DecorationSet>();

function decorations(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isInline) return true;
    const code = fieldCode(node);
    if (code === null) return false;
    decos.push(Decoration.widget(pos, () => {
      const el = document.createElement('span');
      el.className = 'pm-field-code';
      el.textContent = `{ ${code} }`;
      return el;
    }, { side: -1, key: `fc:${code}` }));
    decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'pm-field-code-hidden' }));
    return false;
  });
  return DecorationSet.create(doc, decos);
}

export const FieldCodes = Extension.create({
  name: 'fieldCodes',

  addCommands() {
    return {
      toggleFieldCodes: () => ({ state, tr, dispatch }) => {
        if (dispatch) dispatch(tr.setMeta(fieldCodesKey, !fieldCodesShown(state)).setMeta(FORCE_PAGE_RECALC, true).setMeta('addToHistory', false));
        return true;
      },
      // A lock freezes what the field shows now: a date its moment, a document field its value.
      toggleFieldLock: (pos) => ({ state, tr, dispatch }) => {
        const node = state.doc.nodeAt(pos);
        const locked = fieldLocked(node);
        if (!node || locked === null) return false;
        if (!dispatch) return true;
        if (node.type.name === 'dateTimeField') {
          tr.setNodeAttribute(pos, 'fixed', !locked);
          if (!locked) tr.setNodeAttribute(pos, 'value', toDateValue(new Date()));
        } else {
          if (!locked && node.type.name === 'docInfoField') tr.setNodeAttribute(pos, 'text', docInfoText(node.attrs));
          tr.setNodeAttribute(pos, 'locked', !locked);
        }
        dispatch(tr);
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [new Plugin<boolean>({
      key: fieldCodesKey,
      state: {
        init: () => false,
        apply: (tr, on) => tr.getMeta(fieldCodesKey) ?? on,
      },
      props: {
        decorations(state) {
          if (!fieldCodesShown(state)) return null;
          let set = cache.get(state.doc);
          if (!set) cache.set(state.doc, (set = decorations(state.doc)));
          return set;
        },
      },
    })];
  },
});
