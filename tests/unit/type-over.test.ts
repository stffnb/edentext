// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Text that comes without a key press over a selection across blocks (typeOver.ts): one
// replacement by the editor, so what follows on the joined line keeps its data.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import { extensions } from '../../src/lib/editor/extensions';
import { applyChart } from '../../src/lib/editor/chart';
import { sampleChart } from '../../src/lib/utils/chartData';

type N = any;

const type = (e: Editor, data: string) => {
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true });
  e.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('text without a key press', () => {
  const open = async () => {
    const e = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions, content: '<p>one two</p><p>three four</p>' });
    e.commands.setTextSelection(20);
    await applyChart(e, sampleChart({ category: 'C', series: 'S' } as N));
    return e;
  };

  it('replaces a selection across blocks, the chart after it staying a chart', async () => {
    const e = await open();
    const { chart } = (e.getJSON().content as N[])[1].content[1].attrs;
    expect(chart).toBeTruthy();
    e.commands.setTextSelection({ from: 4, to: 14 });
    expect(type(e, 'ä')).toBe(true);
    const blocks = e.getJSON().content as N[];
    expect(blocks).toHaveLength(1);
    expect(blocks[0].content.map((n: N) => n.text ?? n.attrs.chart)).toEqual(['oneäe four', chart]);
    e.destroy();
  });

  it('leaves text within one block to the browser', async () => {
    const e = await open();
    e.commands.setTextSelection({ from: 2, to: 4 });
    expect(type(e, 'ä')).toBe(false);
    e.destroy();
  });

  it('leaves a selection of cells to the browser, which types into one of them', async () => {
    const cell = (t: string) => `<td><p>${t}</p></td>`;
    const e = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions, content: `<table><tr>${cell('a')}${cell('b')}</tr></table><p>end</p>` });
    const cells: number[] = [];
    e.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') cells.push(pos); });
    e.view.dispatch(e.state.tr.setSelection(CellSelection.create(e.state.doc, cells[0], cells[1])));
    const before = e.getJSON();
    expect(type(e, 'ä')).toBe(false);
    expect(e.getJSON()).toEqual(before);
    e.destroy();
  });
});
