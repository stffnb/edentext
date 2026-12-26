// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A header's or footer's edit joins the undo stack as a step of its own, which the recording
// must let pass whatever is selected in the body.
import { it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import { extensions } from '../../src/lib/editor/extensions';
import { pushState } from '../../src/lib/editor/extensions/stateHistory';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { closeEditors } from '../openEditors';

afterEach(() => { setRecordChanges(false); closeEditors(); });

const cell = (text: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
it.each([false, true])('a header edit with cells selected, recording %s', (recording) => {
  const e = new Editor({ extensions, content: { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('a'), cell('b')] }] }, { type: 'paragraph' }] } });
  setRecordChanges(recording);
  const at: number[] = [];
  e.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') at.push(pos); });
  e.view.dispatch(e.state.tr.setSelection(CellSelection.create(e.state.doc, at[0], at[1])));
  expect(() => pushState(e, 'hf:0:header', { type: 'doc' }, { type: 'doc', content: [] })).not.toThrow();
  expect(e.state.doc.textContent).toBe('ab');
  e.destroy();
});
