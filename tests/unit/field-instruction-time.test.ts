// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A field instruction comes from the document, so reading one must not take longer the
// more switches it carries: a pattern that let a switch's value run into the next switch
// tried every way of dividing them once the instruction ended in something else.
import { describe, it, expect } from 'vitest';
import { docInfoOfDocx } from '../../src/lib/editor/extensions/docInfoField';
import { docVariableOf } from '../../src/lib/utils/fieldCondition';

const SWITCHES = '\\*a'.repeat(200);
const quick = (run: () => unknown) => { const start = performance.now(); const got = run(); expect(performance.now() - start).toBeLessThan(200); return got; };

describe('a document-info instruction', () => {
  it('is read with its format switches', () => {
    expect(docInfoOfDocx(' TITLE ')).toBe('title');
    expect(docInfoOfDocx('TITLE \\* MERGEFORMAT')).toBe('title');
    expect(docInfoOfDocx('TITLE \\* Upper \\* MERGEFORMAT')).toBe('title');
    expect(docInfoOfDocx('TITLE \\*Upper\\*MERGEFORMAT')).toBe('title');
    expect(docInfoOfDocx('TITLE "x"')).toBeNull();
  });
  it('is turned down at once however many switches precede what it cannot read', () => {
    expect(quick(() => docInfoOfDocx(`TITLE ${SWITCHES} b`))).toBeNull();
  });
});

describe('a DOCVARIABLE instruction', () => {
  it('is read with its switches', () => {
    expect(docVariableOf('DOCVARIABLE status')).toBe('status');
    expect(docVariableOf('DOCVARIABLE "my status" \\* MERGEFORMAT')).toBe('my status');
    expect(docVariableOf('DOCVARIABLE n \\# "0.00" \\* MERGEFORMAT')).toBe('n');
    expect(docVariableOf('DOCVARIABLE d \\@ dd.MM.yyyy')).toBe('d');
    expect(docVariableOf('DOCVARIABLE n \\# 0.00"€"')).toBe('n');
  });
  it('is turned down at once however many switches precede what it cannot read', () => {
    expect(quick(() => docVariableOf(`DOCVARIABLE x ${SWITCHES} b`))).toBeNull();
    expect(quick(() => docVariableOf(`DOCVARIABLE x ${'\\* "a" '.repeat(200)}b`))).toBeNull();
  });
});
