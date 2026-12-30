// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Change Case rewrites the letters, keeps each run's marks, cycles on Shift+F3 and is
// recorded like any replacement; the lowercase/capitalize look survives a DOCX save.
import { describe, it, expect, afterEach } from 'vitest';
import { open, select, edit } from '../trackChangesCases';
import { applyCase, type CaseChange } from '../../src/lib/editor/changeCase';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';

const P = '<p>hello <strong>wORLD</strong>. it\'s fine</p>';
const ALL = [1, 23] as const;

describe('change case', () => {
  afterEach(() => setRecordChanges(false));

  it.each<[CaseChange, string]>([
    ['upper', "HELLO WORLD. IT'S FINE"],
    ['lower', "hello world. it's fine"],
    ['capitalize', "Hello World. It's Fine"],
    ['sentence', "Hello world. It's fine"],
    ['toggle', "HELLO World. IT'S FINE"],
  ])('%s rewrites the text and keeps the marks', (mode, want) => {
    const e = open(P);
    select(e, ...ALL);
    applyCase(e, mode);
    expect(e.state.doc.textContent).toBe(want);
    expect(e.getHTML()).toMatch(/<strong>\w+<\/strong>/);
    e.destroy();
  });

  it('cycles on over the whole selection while changes are recorded', async () => {
    const cycled = [];
    for (const record of [false, true]) {
      setRecordChanges(record);
      const e = open('<p>one two</p><p>three four</p>');
      await edit(e, [(ed) => select(ed, 1, 19), ...[1, 2, 3].map(() => (ed: typeof e) => applyCase(ed, 'cycle'))]);
      e.commands.acceptRevisions(true);
      cycled.push(e.state.doc.textBetween(0, e.state.doc.content.size, '|'));
    }
    expect(cycled[1]).toBe(cycled[0]);
  });

  it('takes the word at a bare caret and cycles with Shift+F3', () => {
    const e = open('<p>one Two three</p>');
    select(e, 6);
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) { e.commands.keyboardShortcut('Shift-F3'); seen.push(e.state.doc.textContent); }
    expect(seen).toEqual(['one TWO three', 'one two three', 'one Two three']);
    e.destroy();
  });

  it('is recorded as a deletion and an insertion', async () => {
    setRecordChanges(true);
    const e = open('<p>abc</p>');
    await edit(e, [(x) => select(x, 1, 4), (x) => applyCase(x, 'upper')]);
    expect(revisions(e.state.doc).map((r) => [r.kind, r.text])).toEqual([['deletion', 'abc'], ['insertion', 'ABC']]);
    e.destroy();
  });

  it('writes a lowercase or capitalize look into DOCX as the letters it shows', async () => {
    const run = (text: string, caps: string) => ({ type: 'text', text, marks: [{ type: 'textStyle', attrs: { caps } }] });
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [run('ABC ', 'lowercase'), run('two words', 'capitalize'), run('x', 'smallCaps')] }] };
    const res = importDocx(await buildDocx(doc as never));
    const texts: string[] = [];
    const caps: unknown[] = [];
    (function walk(n: { text?: string; marks?: { attrs?: { caps?: unknown } }[]; content?: unknown[] }) {
      if (n.text) { texts.push(n.text); caps.push(n.marks?.find((m) => m.attrs?.caps)?.attrs?.caps ?? null); }
      (n.content as typeof n[] | undefined)?.forEach(walk);
    })(res.content as never);
    expect(texts.join('')).toBe('abc Two Wordsx');
    expect(caps.at(-1)).toBe('smallCaps');
  });
});
