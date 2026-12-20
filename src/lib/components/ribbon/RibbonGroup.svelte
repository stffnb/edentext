<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { reading } from '../../collab/reading.svelte';
  import { restrictionMode } from '../../storage/editRestriction.svelte';

  // `onLauncher` renders Word's ↘ corner arrow, which opens the group's dialog.
  // A group edits the document unless it `reads`: a reader's tab, and Restrict Editing, grey all of it.
  let { label, grow = false, reads = false, onLauncher, launcherTitle, launcherCmd, children }: {
    label: string;
    grow?: boolean;
    reads?: boolean;
    onLauncher?: () => void;
    launcherTitle?: string;
    launcherCmd?: string;
    children: Snippet;
  } = $props();
</script>

<fieldset class="ribbon-group read-gate" class:grow disabled={(reading() || !!restrictionMode()) && !reads}>
  <div class="ribbon-group-items">{@render children()}</div>
  <div class="ribbon-group-foot">
    <span class="ribbon-group-label">{label}</span>
    {#if onLauncher}
      <button class="ribbon-launcher" data-cmd={launcherCmd} onclick={onLauncher} title={launcherTitle ?? label} aria-label={launcherTitle ?? label}>
        <svg class="icon-flip" width="9" height="9" viewBox="0 0 9 9" fill="none" aria-hidden="true">
          <path d="M8 1v7H1" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M6.6 6.6 3.2 3.2" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
        </svg>
      </button>
    {/if}
  </div>
</fieldset>

<style>
  .ribbon-group {
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    padding: 0 4px;
  }

  /* Takes the slack down to a floor of two gallery tiles plus its chevron; past
     that the band scrolls. It is the one group that may shrink at all. */
  .ribbon-group.grow {
    flex: 1;
    min-width: 163px;
  }

  /* Top, not centred: a two-line label makes its button taller, and centred that
     lifts every one-line button's icon out of the row the others share. */
  .ribbon-group-items {
    display: flex;
    align-items: flex-start;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  /* A column of small buttons taller than the band wraps into a second column, rather
     than pushing the group's label out of the ribbon at a larger interface size. A grid
     flowing into implicit columns, not a wrapping column flexbox: Safari sizes the latter
     to its first column, so the wrapped one painted over the next buttons. The rows are as
     many 18 px small buttons as the band holds; auto-fit drops the ones a column leaves
     empty, so a short column stays centred as before. */
  .ribbon-group-items > :global(.rb-col) {
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(auto-fit, minmax(18px, auto));
    align-content: center;
    gap: 2px;
    /* The band less its padding and the label row. */
    max-height: calc(var(--w-ribbon-h) - 19px);
  }

  /* A run of small buttons keeps its centred place: it has no icon row to line up
     with, and pinned to the top it hangs over the gap the group's height leaves. */
  .ribbon-group-items > :global(.rb-small),
  .ribbon-group-items > :global(:has(> .rb-small)),
  .ribbon-group-items > :global(.read-gate > :has(> .rb-small)) { align-self: center; }

  /* Word's labelled group footer; the ↘ launcher sits at its right edge. */
  .ribbon-group-foot {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    height: 13px;
  }

  /* Stays inside its own group, so a label longer than the controls above it reads
     as cut off. */
  .ribbon-group-label {
    min-width: 0;
    font-family: var(--w-font);
    font-size: 10px;
    line-height: 13px;
    color: var(--w-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ribbon-launcher {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 13px;
    height: 13px;
    border: none;
    background: none;
    border-radius: 2px;
    color: var(--w-text-dim);
    cursor: pointer;
  }

  /* A closed gate disables its buttons, but a picker's trigger (Table, Symbol, galleries) has
     no disabled look and its caption is no control: the gate greys them as a ribbon button
     greys itself, a colour split as a whole; the captioned box takes no hover or click. */
  .ribbon-group:disabled :global(:is(button:disabled:not(.color-split *), .rb-caption, .color-split)) {
    opacity: 0.4;
    cursor: default;
  }
  .ribbon-group:disabled :global(.rb-captioned) { pointer-events: none; }

  .ribbon-launcher:hover:not(:disabled) { background: var(--w-hover); color: var(--w-text); }
  .ribbon-launcher:disabled { opacity: 0.4; cursor: default; }
</style>
