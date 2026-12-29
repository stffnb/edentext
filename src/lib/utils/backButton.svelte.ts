// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A phone's or tablet's Back button closes what is open first. Each open layer (a menu, a dialog,
// a pane over the document) adds one history entry, the user's Back takes it away and closes the
// layer; one closed otherwise takes its entry back (docs/architecture/back-button.md).

import { untrack } from 'svelte';
import { embedded } from '../embed/mode';
import { isTouch } from './phone';

/** The host's page owns the history of an embedded editor. */
const active = !embedded && isTouch();

interface Layer { close: () => void; dialog?: HTMLDialogElement }
// In the order they opened.
let layers: Layer[] = [];

// How many of the current history entry's predecessors are layers' entries.
const DEPTH = 'edentextLayers';
const depth = (): number => (history.state as Record<string, number> | null)?.[DEPTH] ?? 0;

// Within one step a menu gives way to the dialog it opens: the entry stays then.
const SETTLE_MS = 80;
let timer: ReturnType<typeof setTimeout> | undefined;
// Our own way back, until its popstate comes (or never does, where the browser dropped it).
let going: ReturnType<typeof setTimeout> | undefined;
// The address and depth of the entry last left standing.
let href = '';
let was = 0;

function soon(): void {
  clearTimeout(timer);
  timer = setTimeout(settle, SETTLE_MS);
}

function settle(): void {
  if (going) return;
  // A dialog taken out of the page tells nobody.
  layers = layers.filter((l) => !l.dialog || (l.dialog.isConnected && l.dialog.open));
  const have = depth(), want = layers.length;
  for (let i = have; i < want; i++) history.pushState({ ...history.state, [DEPTH]: i + 1 }, '');
  href = location.href;
  was = Math.max(have, want);
  if (have > want) {
    going = setTimeout(() => { going = undefined; soon(); }, 1000);
    history.go(want - have);
  }
  if (layers.some((l) => l.dialog)) timer = setTimeout(settle, 400);
}

function onPop(): void {
  // The address belongs to the page, not to the layer: a session may have ended meanwhile.
  if (was > depth() && location.href !== href) history.replaceState(history.state, '', href);
  const ours = !!going;
  clearTimeout(going);
  going = undefined;
  was = depth();
  // Closed from the top; one that refuses (a running backup) gets its entry again.
  if (!ours) for (const layer of layers.slice(depth()).reverse()) layer.close();
  soon();
}

/** Something opened that Back closes; returns how to say that it is closed. */
export function backLayer(close: () => void): () => void {
  if (!active) return () => {};
  const layer: Layer = { close };
  layers.push(layer);
  soon();
  return () => {
    layers = layers.filter((l) => l !== layer);
    soon();
  };
}

/** Called as a component starts: while `open()` holds, Back runs `close`. */
export function backCloses(open: () => boolean, close: () => void): void {
  if (!active) return;
  const shown = $derived(open());
  $effect(() => (shown ? untrack(() => backLayer(close)) : undefined));
}

// As Escape does it, so a dialog that holds against that stays. `requestClose` is not everywhere.
function dismiss(dialog: HTMLDialogElement): void {
  if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
}

/** Changes the page's address in place, whatever is open. */
export function replaceAddress(url: string): void {
  history.replaceState(history.state, '', url);
  href = location.href;
}

/** Every dialog is a layer by itself, and the entries a reload left behind go. Call once. */
export function startBackButton(): void {
  if (!active) return;
  href = location.href;
  window.addEventListener('popstate', onPop);
  new MutationObserver((records) => {
    for (const { target } of records) {
      if (!(target instanceof HTMLDialogElement)) continue;
      const known = layers.some((l) => l.dialog === target);
      if (target.open && !known) layers.push({ dialog: target, close: () => dismiss(target) });
      if (target.open !== known) soon();
    }
  }).observe(document.body, { subtree: true, attributeFilter: ['open'] });
  soon();
}
