// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Random everyday edits under recording: rejecting all gives the document back after every
// edit, accepting all what the same edits give unrecorded, a crash and an edit lost from the
// record count as well.
import { it, expect, afterEach } from 'vitest';
import { edit, open } from '../trackChangesCases';
import { check, checkFile, js, oneByOne, randomEdits, run, STARTS, type Op } from '../trackChangesRandom';
import { closeEditors } from '../openEditors';
import { revisions, settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { mulberry32 } from '../fuzzDoc';

afterEach(() => { setRecordChanges(false); closeEditors(); });

const KEPT: [string, string, ...Op[]][] = [
  ['a list on a block behind a struck mark', 'paras', ['delEnd', 0.09, 0.97], ['ulSel', 0.8, 0.9]],
  ['a heading on a block behind a struck mark', 'pics', ['backStart', 0.93, 0.16], ['h1', 0.82, 0.88]],
  ['Delete over struck text up to the next block', 'heads', ['selDel', 0.27, 0.76], ['delEnd', 0.6, 0.96]],
  ['dragging up to a block with a page break', 'breaks', ['move', 0.02, 0.93]],
  ['dragging over a struck paragraph mark', 'list', ['delEnd', 0.09, 0.94], ['move', 0.28, 0.97]],
  ['a new block above pasted ones', 'runs', ['paste3', 0.86, 0.35], ['insC', 0.41, 0.44]],
  ['another style on a pasted block', 'pics', ['pasteC', 0.09, 0.48], ['style', 0.93, 0.49]],
  ['another style on the first of pasted blocks', 'pics', ['delEnd', 0.11, 0.11], ['paste3', 0.71, 0.4], ['style', 0.5, 0.41]],
  ['pasting over a pasted block', 'breaks', ['paste2', 0.36, 0.21], ['insC', 0.86, 0.88], ['backStart', 0.91, 0.4], ['selPaste', 0.35, 0.35]],
  ['another style above new text in an empty block', 'blanks', ['paste2', 0.77, 0.22], ['selEnter', 0.1, 0.67], ['h1', 0.42, 0.73]],
  ['dragging from the end of a block to the start of one', 'paras', ['move', 0.68, 0.82]],
  ['dragging items of a numbered list', 'num', ['move', 0.32, 0.97]],
  ['centring blocks from one behind a struck mark', 'blanks', ['selPaste', 0.1, 0.88], ['center', 0.33, 0.58]],
];
it.each(KEPT)('%s', async (_name, start, ...ops) => expect(await check(start, ops)).toBeNull());

it('one change after the other rejects as all at once, in any order', async () => {
  const e = open(STARTS.blanks);
  setRecordChanges(true);
  await edit(e, [(x) => run(x, ['insC', 0.16, 0.08], true), (x) => run(x, ['paste', 0.04, 0.33], true)]);
  setRecordChanges(false);
  // The record that guards the old block against the new one above it is no change to list.
  expect([...new Set(revisions(e.state.doc).map((r) => r.kind))]).toEqual(['insertion']);
  await edit(e, [(x) => { x.commands.setTextSelection(6); return x.commands.setTextAlign('right'); }]);
  for (let seed = 1; seed < 5; seed++) expect(js(oneByOne(e.state.doc, false, mulberry32(seed)))).toEqual(js(settledDoc(e.state.doc, false)));
});

const docx = async (doc: any) => importDocx(await buildDocx(doc, DEFAULT_MARGINS)).content;
// Pending changes saved and reopened settle as they would have before.
const IN_DOCX: [string, string, ...Op[]][] = [
  ['a centred paragraph above another', 'paras', ['insC', 0.41, 0.64]],
  ['a centred paragraph above an item', 'nested', ['insC', 0.41, 0.64]],
  ['centred paragraphs pasted above another', 'runs', ['pasteC2', 0.8, 0.38], ['del', 0.49, 0.75]],
];
it.each(IN_DOCX)('through DOCX: %s', async (_name, start, ...ops) => expect(await checkFile(start, ops, docx)).toEqual({ reject: null, accept: null }));

it.each([17, 21])('rejecting gives the document back, accepting the edits, seed %i', async (seed) => {
  const bad: string[] = [];
  for (const [start, ops] of randomEdits(seed)) {
    const res = await check(start, ops);
    if (res) bad.push(`${JSON.stringify([start, ...ops])}: ${res}`);
  }
  expect(bad).toEqual([]);
}, 30000);
