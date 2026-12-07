<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import { comboHint, shortcutHint } from '../editor/shortcuts';
  import { embedded } from '../embed/mode';

  const ISSUES_URL = 'https://github.com/stffnb/edentext/issues';
  import { SHORTCUT_GROUPS, rowCombo } from './shortcutList';

  // Help: three ways in, then the keyboard overview (Ctrl+/, File menu, the command search):
  // every key the app binds, by group. An embedding host gets no link to this project.
  let { open = $bindable(false) }: { open?: boolean } = $props();
  let dialogEl: HTMLDialogElement | null = $state(null);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });
</script>

<dialog
  class="shortcuts"
  bind:this={dialogEl}
  onclose={() => { if (!dialogEl?.open) open = false; }}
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
    <div class="groups">
      {#each SHORTCUT_GROUPS as group}
        <section>
          <h3>{group.title(t())}</h3>
          <dl>
            {#each group.rows as row}
              <div class="row"><dt>{row.label(t())}</dt><dd><kbd>{comboHint(rowCombo(row))}</kbd></dd></div>
            {/each}
          </dl>
        </section>
      {/each}
    </div>
    <p class="note">{t().keys.browserKeys}</p>
    <div class="actions"><button class="primary" onclick={() => (open = false)}>{t().common.close}</button></div>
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
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; border-bottom: 1px solid var(--w-border, rgba(0, 0, 0, 0.08)); }
  dt { min-width: 0; }
  dd { margin: 0; white-space: nowrap; }
  kbd { font-family: inherit; font-size: 0.78rem; opacity: 0.85; }
  .note { margin: 8px 0 0; opacity: 0.75; }
  .actions { display: flex; justify-content: flex-end; margin-top: 10px; }
</style>
