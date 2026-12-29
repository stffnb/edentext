// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The print runs in a hidden frame after `printPdf` is done: a failure there reaches the
// caller, and the frame goes.
import { afterEach, expect, it, vi } from 'vitest';
import { printPdf } from '../../src/lib/export/pdf';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';

afterEach(() => vi.restoreAllMocks());

it('reports a print that fails in the hidden frame', async () => {
  const of = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!.get!;
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockImplementation(function (this: HTMLIFrameElement) {
    const w = of.call(this);
    if (w) { w.focus = () => {}; w.print = () => { throw new Error('no printer'); }; }
    return w;
  });
  const failed = vi.fn();
  await printPdf({ json: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] }, margins: DEFAULT_MARGINS, orientation: 'portrait', pageFormat: 'A4', onError: failed } as unknown as Parameters<typeof printPdf>[0]);
  await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
  expect((failed.mock.calls[0][0] as Error).message).toBe('no printer');
  expect(document.querySelector('iframe')).toBeNull();
});
