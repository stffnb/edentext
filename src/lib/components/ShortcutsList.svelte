<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import {
    DEFAULT_SHORTCUTS, FIXED_SHORTCUTS, comboFromEvent, comboHint, shortcutConflict, shortcutHint, withBinding, withSwap,
    shortcut, type CaptureRefusal, type ShortcutId,
  } from '../editor/shortcuts';
  import { setShortcutOverrides, shortcutOverrides } from '../storage/shortcuts.svelte';
  import { embedded } from '../embed/mode';

  const ISSUES_URL = 'https://github.com/stffnb/edentext/issues';
  import { SHORTCUT_GROUPS, ownKeyLabel, rowCombo, rowSetting, shortcutLabel, type ShortcutRow } from './shortcutList';

  // Settings' Keyboard shortcuts section (Ctrl+/, the command search): three tips, then
  // every key the app binds, by group. In edit mode a click on a row takes the next key
  // press as its new key; a key another command has is offered as a swap. `capturing`
  // tells the dialog to keep Escape for the capture.
  let { capturing = $bindable(null) }: { capturing?: ShortcutId | null } = $props();
  let editing = $state(false);
  let pending = $state<{ id: ShortcutId; combo: string; other: ShortcutId } | null>(null);
  let message = $state('');

  function stopCapture() {
    capturing = null;
    pending = null;
  }

  function startCapture(id: ShortcutId) {
    capturing = id;
    pending = null;
    message = '';
  }

  const refusal = (r: CaptureRefusal): string => {
    const k = t().keys;
    return r === 'needsModifier' ? k.keyNeedsModifier : r === 'browser' ? k.keyBrowser : r === 'altGr' ? k.keyTypes : k.keyUnusable;
  };

  function bind(next: Record<string, string>) {
    setShortcutOverrides(next);
    stopCapture();
  }

  // Keys go to the capture before anything else, wherever the focus is (a clicked button
  // keeps none in WebKit): no browser action, no window shortcut.
  $effect(() => {
    if (!capturing) return;
    window.addEventListener('keydown', onKeydown, true);
    return () => window.removeEventListener('keydown', onKeydown, true);
  });
  function onKeydown(e: KeyboardEvent) {
    const id = capturing;
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      stopCapture();
      message = '';
      return;
    }
    const read = comboFromEvent(e);
    if ('refused' in read) {
      if (read.refused !== 'modifierOnly') message = refusal(read.refused);
      return;
    }
    const { combo } = read;
    pending = null;
    if (combo === shortcut(id)) return stopCapture();
    const conflict = shortcutConflict(id, combo);
    if (conflict && 'id' in conflict && !FIXED_SHORTCUTS.has(conflict.id)) {
      pending = { id, combo, other: conflict.id };
      message = t().keys.keyInUse(shortcutLabel(conflict.id, t()), comboHint(combo));
    } else if (conflict) {
      const by = 'id' in conflict ? shortcutLabel(conflict.id, t()) : ownKeyLabel(conflict.reserved, t());
      message = by ? t().keys.keyKept(by) : t().keys.keyUnusable;
    } else {
      bind(withBinding(shortcutOverrides(), id, combo));
      message = '';
    }
  }

  const editable = (row: ShortcutRow): row is ShortcutRow & { id: ShortcutId } => !!row.id && !FIXED_SHORTCUTS.has(row.id);
  const own = (id: ShortcutId) => !!shortcutOverrides()[id];
  function reset(id: ShortcutId) {
    const next = { ...shortcutOverrides() };
    delete next[id];
    // The default may be taken by now: then the key stays as it is.
    if (shortcutConflict(id, DEFAULT_SHORTCUTS[id], next)) {
      message = t().keys.keyResetTaken;
      return;
    }
    bind(next);
    message = '';
  }
</script>

<div class="shortcuts">
  <ul class="tips">
    <li>{t().keys.tipSearch(shortcutHint('commandSearch'))}</li>
    <li>{t().keys.tipContext}</li>
    {#if !embedded}<li>{t().keys.tipIssue} <a href={ISSUES_URL} target="_blank" rel="noopener">{t().keys.issueLink}</a></li>{/if}
  </ul>
  <div class="actions">
    {#if editing && message}
      <p class="message" role="status">{message}</p>
      {#if pending}
        {@const p = pending}
        <button class="btn" onclick={() => { bind(withSwap(shortcutOverrides(), p.id, p.combo, p.other)); message = ''; }}>{t().keys.swapKeys}</button>
        <button class="btn" onclick={() => { stopCapture(); message = ''; }}>{t().common.cancel}</button>
      {/if}
    {:else if editing}
      <p class="hint">{t().keys.editHint}</p>
    {/if}
    {#if editing}
      <button class="btn" disabled={!Object.keys(shortcutOverrides()).length} onclick={() => { bind({}); message = ''; }}>{t().keys.resetAll}</button>
    {/if}
    <button class="btn" onclick={() => { editing = !editing; stopCapture(); message = ''; }}>{editing ? t().keys.editDone : t().keys.editKeys}</button>
  </div>
  <div class="groups">
    {#each SHORTCUT_GROUPS as group}
      <section>
        <h3>{group.title(t())}</h3>
        <dl>
          {#each group.rows as row}
            <div class="row" class:own={row.id && own(row.id)} data-setting={rowSetting(row)}>
              <dt>{row.label(t())}</dt>
              <dd>
                {#if editing && editable(row)}
                  <button class="key" class:capturing={capturing === row.id} aria-pressed={capturing === row.id} onclick={() => startCapture(row.id)}>
                    {#if capturing === row.id}{t().keys.pressKeys}{:else}<kbd>{comboHint(rowCombo(row))}</kbd>{/if}
                  </button>
                  {#if own(row.id)}
                    <button class="reset" title={t().keys.resetKey} aria-label={`${t().keys.resetKey}: ${row.label(t())}`} onclick={() => reset(row.id)}>↺</button>
                  {/if}
                {:else}
                  <kbd>{comboHint(rowCombo(row))}</kbd>
                {/if}
              </dd>
            </div>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
  <p class="note">{t().keys.browserKeys}</p>
</div>

<style>
  .shortcuts { font-size: 0.82rem; }
  .tips { margin: 0; padding-inline-start: 18px; color: var(--color-text-muted); }
  .tips li { margin: 2px 0; }
  /* Stays in view while the list scrolls under it: the capture's message and Swap with it. */
  .actions {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 0;
    margin-bottom: 4px;
    background: var(--color-surface);
    border-bottom: 1px solid var(--w-border);
  }
  .message, .hint { margin: 0 auto 0 0; flex: 1 1 12em; min-width: 0; }
  .hint { color: var(--color-text-muted); }
  .btn, .key, .reset {
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
  .btn { padding: 5px 12px; }
  .btn:hover:not(:disabled), .key:hover, .reset:hover { background: var(--color-btn-hover); }
  .btn:disabled { opacity: 0.45; cursor: default; }
  .groups { columns: 2 280px; column-gap: 28px; }
  section { break-inside: avoid; margin-top: 12px; }
  h3 { margin: 0 0 4px; font-size: 0.85rem; color: var(--w-accent, inherit); }
  dl { margin: 0; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 2px 0; border-bottom: 1px solid var(--w-border, rgba(0, 0, 0, 0.08)); }
  .row.own kbd { font-weight: 600; opacity: 1; }
  dt { min-width: 0; }
  dd { margin: 0; white-space: nowrap; display: flex; align-items: center; gap: 4px; }
  kbd { font-family: inherit; font-size: 0.78rem; opacity: 0.85; }
  .key { min-width: 7em; padding: 1px 6px; text-align: end; }
  .key.capturing { font-style: italic; outline: 2px solid var(--w-accent, Highlight); }
  .reset { padding: 1px 5px; }
  .note { margin: 12px 0 0; color: var(--color-text-muted); }
</style>
