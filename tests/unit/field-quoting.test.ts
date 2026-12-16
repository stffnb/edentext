// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A quoted string in a field instruction escapes its backslashes as well as its quotes, so a
// value ending in a backslash or holding one before a quote reads back as written.
import { describe, it, expect } from 'vitest';
import {
  conditionFromWordIf, docVariableInstr, docVariableOf, formatCondition, parseCondition, wordIfField,
  type WordField,
} from '../../src/lib/utils/fieldCondition';
import { mergeFieldAsForeign, mergeFieldOfDocx } from '../../src/lib/editor/extensions/mergeField';

const tricky = ['C:\\temp\\', 'a\\"b', '\\', 'say "hi"'];
const flat = (f: WordField): string => f.instr.map((p) => (typeof p === 'string' ? p : `{${flat(p)}}`)).join('');

describe('field quoting', () => {
  it('a condition string survives the editor spelling', () => {
    for (const v of tricky) {
      const c = parseCondition(`x == "${v.replace(/[\\"]/g, '\\$&')}"`)!;
      expect(c).toBeTruthy();
      expect(parseCondition(formatCondition(c))).toEqual(c);
      expect(JSON.stringify(c)).toContain(JSON.stringify(v).slice(1, -1));
    }
  });

  it('an IF field keeps its texts and compared string', () => {
    for (const v of tricky) {
      const c = parseCondition(`x == "${v.replace(/[\\"]/g, '\\$&')}"`)!;
      const back = conditionFromWordIf(flat(wordIfField(c, v, `${v}!`, new Map([['x', v]]), v)));
      expect(back).toEqual({ condition: c, then: v, otherwise: `${v}!` });
    }
  });

  it('a DOCVARIABLE name reads back', () => {
    for (const v of ['my var\\', 'a "b"']) expect(docVariableOf(docVariableInstr(v))).toBe(v);
  });

  it('a MERGEFIELD name reads back', () => {
    for (const name of ['C:\\data\\', 'col "1"', 'a\\b']) {
      const { code } = mergeFieldAsForeign({ attrs: { name } }, 'docx').attrs;
      expect(mergeFieldOfDocx(code)?.name).toBe(name);
    }
  });
});
