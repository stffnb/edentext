<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { MenuEntry } from '../editor/contextMenuItems';
  import { uiRtl } from '../i18n/i18n.svelte';
  import { zoomOf } from '../storage/uiScale.svelte';

  let {
    top,
    left,
    items,
    onClose,
    heading,
  }: {
    top: number;
    left: number;
    items: MenuEntry[];
    onClose: () => void;
    /** A title above the entries, naming what the menu sets. */
    heading?: string;
  } = $props();

  let menuEl: HTMLDivElement | undefined = $state();
  // Set after measuring, in the menu's own pixels: the menu opens towards the interface's
  // end side and down, or the other way when it would leave the window. Taller than the
  // room on either side, it scrolls in the larger one (`maxH`).
  let pos = $state({ dx: 0, dy: 0, maxH: 0 });
  // The one open submenu, by index in items; it opens back over the start side or up
  // when it would leave the window.
  let openSub = $state<number | null>(null);
  let subEl: HTMLDivElement | undefined = $state();

  function activate(entry: Extract<MenuEntry, { kind: 'item' }>) {
    if (entry.disabled) return;
    onClose();
    entry.run();
  }

  // Dismiss on outside click or Escape (standard context-menu behaviour).
  $effect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuEl && !menuEl.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  });

  // Keep the panel inside the window; a right-click near an edge otherwise opens a menu
  // that runs off-screen. Placed by offsets, not transforms, so a submenu can be fixed
  // outside a menu that scrolls; the props are viewport pixels from the offset parent.
  $effect(() => {
    void [top, left, items];
    if (!menuEl) return;
    const z = zoomOf(menuEl);
    const parent = menuEl.offsetParent as HTMLElement | null;
    const pr = parent?.getBoundingClientRect();
    const x = (pr?.left ?? 0) + left - (parent?.scrollLeft ?? 0) * zoomOf(parent);
    const y = (pr?.top ?? 0) + top - (parent?.scrollTop ?? 0) * zoomOf(parent);
    const w = menuEl.offsetWidth * z;
    const h = (menuEl.scrollHeight + menuEl.offsetHeight - menuEl.clientHeight) * z;
    const flipX = uiRtl() ? x - w >= 4 : x + w > window.innerWidth - 4;
    // Too wide for either side of its point (a narrow window): slid back inside the window.
    let start = flipX ? x - w : x;
    start += Math.max(4 - start, Math.min(0, window.innerWidth - 4 - (start + w)));
    const below = window.innerHeight - 4 - y, above = y - 4;
    const up = h > below && (h <= above || above > below);
    const room = up ? above : below;
    pos = { dx: (start - x) / z, dy: up ? -Math.min(h, room) / z : 0, maxH: h > room ? room / z : 0 };
    menuEl.focus({ preventScroll: true });
  });

  // Fixed beside its trigger, so a scrolling menu does not clip it. Measured from where
  // its own origin lands, which an ancestor's transform or zoom may move.
  $effect(() => {
    if (!subEl) return;
    const z = zoomOf(subEl);
    Object.assign(subEl.style, { left: '0px', top: '0px', maxHeight: '' });
    const origin = subEl.getBoundingClientRect();
    const trigger = subEl.parentElement!.getBoundingClientRect();
    const w = subEl.offsetWidth * z;
    const h = Math.min(subEl.offsetHeight * z, window.innerHeight - 8);
    const toLeft = uiRtl() ? trigger.left - w >= 4 : trigger.right + w > window.innerWidth - 4;
    let start = toLeft ? trigger.left - w : trigger.right;
    // With room on neither side (a narrow window) it is slid back inside, over its menu.
    start += Math.max(4 - start, Math.min(0, window.innerWidth - 4 - (start + w)));
    const up = trigger.top - 5 * z + h > window.innerHeight - 4;
    const y = Math.max(4, up ? trigger.bottom + 5 * z - h : trigger.top - 5 * z);
    Object.assign(subEl.style, {
      left: `${(start - origin.left) / z}px`,
      top: `${(y - origin.top) / z}px`,
      maxHeight: `${h / z}px`,
    });
  });

  const hasChecks = (list: MenuEntry[]) => list.some((e) => e.kind === 'item' && e.checked !== undefined);

  function showSub(i: number, focus: boolean) {
    const entry = items[i];
    openSub = entry.kind === 'sub' && !entry.disabled ? i : null;
    if (focus) queueMicrotask(() => subEl?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus());
  }

  // Roving focus with the arrow keys within the focused panel, as in a native menu;
  // the arrow towards the end side opens a submenu, the other goes back to its trigger.
  function onKeydown(e: KeyboardEvent) {
    const focused = document.activeElement as HTMLElement | null;
    const panel = focused?.closest<HTMLElement>('[role=menu]') ?? menuEl;
    const [into, back] = uiRtl() ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    if (e.key === into && focused?.dataset.sub) {
      e.preventDefault();
      showSub(Number(focused.dataset.sub), true);
      return;
    }
    if (e.key === back && panel && panel === subEl) {
      e.preventDefault();
      (panel.previousElementSibling as HTMLElement | null)?.focus();
      openSub = null;
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from(panel?.querySelectorAll<HTMLButtonElement>(':scope > button:not([disabled]), :scope > .cm-subwrap > button:not([disabled])') ?? []);
    const i = buttons.indexOf(focused as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
    buttons[(next + buttons.length) % buttons.length]?.focus();
  }
</script>

<div
  bind:this={menuEl}
  class="cm-menu ui-zoom"
  class:checks={hasChecks(items)}
  style="top: calc({top}px / var(--zoomed, 1) + {pos.dy}px); left: calc({left}px / var(--zoomed, 1) + {pos.dx}px);{pos.maxH ? ` max-height: ${pos.maxH}px; overflow-y: auto;` : ''}"
  onscroll={() => (openSub = null)}
  role="menu"
  tabindex="-1"
  onkeydown={onKeydown}
  aria-label={heading}
>
  {#if heading}<div class="cm-heading" aria-hidden="true">{heading}</div>{/if}
  {#each items as entry, i}
    {#if entry.kind === 'sep'}
      <span class="cm-sep"></span>
    {:else if entry.kind === 'sub'}
      <div class="cm-subwrap">
        <button
          class="cm-item"
          class:open={openSub === i}
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={openSub === i}
          aria-disabled={entry.disabled}
          title={entry.title}
          data-sub={i}
          onpointerenter={() => showSub(i, false)}
          onclick={() => showSub(i, true)}
        >
          <span class="cm-label">{entry.label}</span>
          <svg class="cm-hint icon-flip" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M2.5 1l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>
        </button>
        {#if openSub === i}
          <div bind:this={subEl} class="cm-menu cm-sub" class:checks={hasChecks(entry.items)} role="menu" tabindex="-1">
            {#each entry.items as sub}
              {#if sub.kind === 'item'}{@render item(sub)}{:else if sub.kind === 'sep'}<span class="cm-sep"></span>{/if}
            {/each}
          </div>
        {/if}
      </div>
    {:else}
      {@render item(entry, () => (openSub = null))}
    {/if}
  {/each}
</div>

{#snippet item(entry: Extract<MenuEntry, { kind: 'item' }>, onenter?: () => void)}
  <button
    class="cm-item"
    class:strong={entry.strong}
    role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
    aria-checked={entry.checked}
    disabled={entry.disabled && !entry.title}
    aria-disabled={entry.disabled && entry.title ? true : undefined}
    title={entry.title}
    onpointerenter={onenter}
    onclick={() => activate(entry)}
  >
    {#if entry.checked}<svg class="cm-check" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>{/if}
    <span class="cm-label">{entry.label}</span>
    {#if entry.hint}<span class="cm-hint">{entry.hint}</span>{/if}
  </button>
{/snippet}

<style>
  /* Sibling of the zoomed .paper, so the menu renders constant-size regardless of zoom. */
  .cm-menu {
    position: absolute;
    z-index: 200;
    min-width: 13rem;
    padding: 4px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
  }

  /* As the status bar's other panels head theirs (word count). */
  .cm-heading {
    /* Stays in view while a menu taller than the window scrolls. */
    position: sticky;
    top: -4px;
    z-index: 1;
    background: var(--color-surface);
    margin: -4px -4px 4px;
    padding: 0.45rem 0.75rem 0.3rem;
    border-bottom: 1px solid var(--color-border);
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text);
  }


  .cm-item {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    width: 100%;
    padding: 4px 10px;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    text-align: start;
    white-space: nowrap;
  }

  /* A panel with a checkable entry keeps a column for the tick, so its labels align. */
  .cm-menu.checks > .cm-item, .cm-menu.checks > .cm-subwrap > .cm-item { position: relative; padding-inline-start: 26px; }
  /* In the label's colour: the ribbon and panes map --color-primary to a fill accent,
     too faint on their dark surfaces for a thin tick. */
  .cm-check { position: absolute; inset-inline-start: 9px; }

  .cm-subwrap { position: relative; }
  .cm-sub { position: fixed; overflow-y: auto; }

  .cm-item:hover:not(:disabled, [aria-disabled='true']),
  .cm-item.open,
  .cm-item:focus-visible {
    background: var(--color-btn-hover);
    outline: none;
  }

  /* Spelling suggestions, as in the old spell menu. */
  .cm-item.strong { font-weight: 600; }

  .cm-item:disabled,
  .cm-item[aria-disabled='true'] {
    color: var(--color-text-muted, #888);
    cursor: default;
  }

  .cm-label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cm-hint {
    color: var(--color-text-muted, #888);
    font-size: 0.75rem;
  }

  .cm-sep {
    display: block;
    height: 1px;
    margin: 4px 2px;
    background: var(--color-border);
  }
</style>
