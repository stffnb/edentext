<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import { featureOn } from '../features';
  import {
    DEFAULT_SHORTCUTS, FIXED_SHORTCUTS, comboFromEvent, comboHint, shortcutConflict, shortcutHint, withBinding, withSwap,
    shortcut, type CaptureRefusal, type ShortcutId,
  } from '../editor/shortcuts';
  import { setShortcutOverrides, shortcutOverrides } from '../storage/shortcuts.svelte';
  import { embedded } from '../embed/mode';

  const ISSUES_URL = 'https://github.com/stffnb/edentext/issues';
  import { SHORTCUT_GROUPS, ownKeyLabel, rowCombo, shortcutLabel, type ShortcutRow } from './shortcutList';

  // Help: three ways in, then the keyboard overview (Ctrl+/, File menu, the command search):
  // every key the app binds, by group. In edit mode a click on a row takes the next key
  // press as its new key; a key another command has is offered as a swap.
  let { open = $bindable(false) }: { open?: boolean } = $props();
  let dialogEl: HTMLDialogElement | null = $state(null);
  let editing = $state(false);
  let capturing = $state<ShortcutId | null>(null);
  let pending = $state<{ id: ShortcutId; combo: string; other: ShortcutId } | null>(null);
  let message = $state('');

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (open) return;
    editing = false;
    stopCapture();
  });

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

  // Keys go to the capture before anything else: no browser action, no window shortcut.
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

<dialog
  class="shortcuts"
  bind:this={dialogEl}
  onclose={() => { if (!dialogEl?.open) open = false; }}
  oncancel={(e) => { if (capturing) e.preventDefault(); }}
  onkeydowncapture={onKeydown}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-labelledby="shortcuts-title"
>
  {#if open}
    <h2 id="shortcuts-title">{t().keys.helpMenu}</h2>
    <ul class="tips">
      <li>{t().keys.tipSearch(shortcutHint('commandSearch'))}</li>
      <li>{t().keys.tipContext}</li>
      {#if !embedded}<li>{t().keys.tipIssue} <a href={ISSUES_URL} target="_blank" rel="noopener">{t().keys.issueLink}</a></li>{/if}
    </ul>
    <h2>{t().keys.title}</h2>
    {#if editing}<p class="edit-hint">{t().keys.editHint}</p>{/if}
    <div class="groups">
      {#each SHORTCUT_GROUPS as group}
        <section>
          <h3>{group.title(t())}</h3>
          <dl>
            {#each group.rows.filter((r) => !r.feature || featureOn(r.feature)) as row}
              <div class="row" class:own={row.id && own(row.id)}>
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
    <div class="actions">
      {#if editing && message}
        <p class="message" role="status">{message}</p>
        {#if pending}
          {@const p = pending}
          <button onclick={() => { bind(withSwap(shortcutOverrides(), p.id, p.combo, p.other)); message = ''; }}>{t().keys.swapKeys}</button>
          <button onclick={() => { stopCapture(); message = ''; }}>{t().common.cancel}</button>
        {/if}
      {/if}
      {#if editing}
        <button disabled={!Object.keys(shortcutOverrides()).length} onclick={() => { bind({}); message = ''; }}>{t().keys.resetAll}</button>
      {/if}
      <button onclick={() => { editing = !editing; stopCapture(); message = ''; }}>{editing ? t().keys.editDone : t().keys.editKeys}</button>
      <button class="primary" onclick={() => (open = false)}>{t().common.close}</button>
    </div>
  {/if}
</dialog>

<style>
  .shortcuts { width: min(860px, calc(92vw / var(--zoomed, 1))); max-height: calc(86vh / var(--zoomed, 1)); padding: 18px 22px 16px; font-family: var(--font-sans); font-size: 0.82rem; }
  h2 { margin: 0 0 12px; font-size: 1rem; }
  .tips { margin: 0 0 14px; padding-inline-start: 18px; }
  .tips li { margin: 2px 0; }
  .groups { columns: 2 300px; column-gap: 28px; }
  section { break-inside: avoid; margin-bottom: 14px; }
  h3 { margin: 0 0 4px; font-size: 0.85rem; color: var(--w-accent, inherit); }
  dl { margin: 0; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 2px 0; border-bottom: 1px solid var(--w-border, rgba(0, 0, 0, 0.08)); }
  .row.own kbd { font-weight: 600; opacity: 1; }
  dt { min-width: 0; }
  dd { margin: 0; white-space: nowrap; display: flex; align-items: center; gap: 4px; }
  kbd { font-family: inherit; font-size: 0.78rem; opacity: 0.85; }
  .key { min-width: 7em; padding: 1px 6px; text-align: end; font: inherit; }
  .key.capturing { font-style: italic; outline: 2px solid var(--w-accent, Highlight); }
  .reset { padding: 1px 5px; font: inherit; }
  .edit-hint { margin: -6px 0 10px; opacity: 0.8; }
  .note { margin: 8px 0 0; opacity: 0.75; }
  .actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .message { margin: 0 auto 0 0; }
</style>
