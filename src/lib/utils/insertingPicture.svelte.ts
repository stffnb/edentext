// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whether a picture on its way into the document has taken long enough to say so; the status
// bar's indicator names it. Every picture is read through `readPicture`, which reports here.

const SHOW_AFTER_MS = 300;
// Before a step that holds the page up, a wait this long already is announced at once; on a
// phone or tablet any is, since the step alone takes longer there than the notice's delay.
const soonMs = () => (matchMedia('(pointer: coarse)').matches ? 0 : 150);

const running = new Set<object>();
let shown = $state(false);
let since = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export const insertingPicture = (): boolean => shown;

// A tab in the background gets no frames.
const painted = () => new Promise<void>((done) => {
  setTimeout(done, 100);
  requestAnimationFrame(() => setTimeout(done));
});

function stop(): void {
  running.clear();
  clearTimeout(timer);
  shown = false;
}

/** Another document is open: what was on its way to the last one is no longer waited for. */
export function pictureWaitOver(): void {
  opened++;
  stop();
}
let opened = 0;
/** Counts the documents opened, for work that must not outlive one. */
export const documentsOpened = (): number => opened;

/** Runs `work` as part of one wait, which ends with the last of them. */
export async function whileInserting<T>(work: () => Promise<T>): Promise<T> {
  const one = {};
  if (!running.size) {
    since = performance.now();
    timer = setTimeout(() => { shown = true; }, SHOW_AFTER_MS);
  }
  running.add(one);
  try { return await work(); } finally {
    if (running.delete(one) && !running.size) {
      const was = shown;
      stop();
      // Gone from the screen before a message about a failure holds it.
      if (was) await painted();
    }
  }
}

/** Between two long steps of the work: lets the notice on screen, now if it is nearly due. */
export async function beforeLongStep(): Promise<void> {
  if (running.size && performance.now() - since >= soonMs()) shown = true;
  if (shown) await painted();
}
