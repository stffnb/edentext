// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Reports a scroller's client size, now and whenever it changes. A scrollbar that takes room
// changes only the content box, which `bind:clientWidth`/`bind:clientHeight` do not watch.
export function clientBox(node: HTMLElement, report: (width: number, height: number) => void) {
  const read = () => report(node.clientWidth, node.clientHeight);
  const ro = new ResizeObserver(read);
  ro.observe(node);
  read();
  return {
    update(next: typeof report) { report = next; },
    destroy: () => ro.disconnect(),
  };
}
