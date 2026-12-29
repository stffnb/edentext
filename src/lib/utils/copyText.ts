// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

/**
 * Puts a text on the clipboard, with its HTML where given; false when the browser refused.
 * Called from a click: over plain HTTP there is no `navigator.clipboard`, and the copy event
 * the browser's own command fires carries it instead.
 */
export async function copyText(text: string, html?: string): Promise<boolean> {
  try {
    if (html !== undefined) {
      const blob = (s: string, type: string) => new Blob([s], { type });
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': blob(html, 'text/html'), 'text/plain': blob(text, 'text/plain') })]);
      return true;
    }
  } catch { /* text alone */ }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { return copyByEvent(text, html); }
}

function copyByEvent(text: string, html?: string): boolean {
  let done = false;
  const copy = (e: ClipboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.clipboardData) return;
    e.clipboardData.setData('text/plain', text);
    if (html !== undefined) e.clipboardData.setData('text/html', html);
    done = true;
  };
  // WebKit offers the command without a selection only where this event is taken.
  const offer = (e: Event) => e.preventDefault();
  window.addEventListener('beforecopy', offer, true);
  window.addEventListener('copy', copy, true);
  try { return document.execCommand('copy') && done; } catch { return false; } finally {
    window.removeEventListener('beforecopy', offer, true);
    window.removeEventListener('copy', copy, true);
  }
}
