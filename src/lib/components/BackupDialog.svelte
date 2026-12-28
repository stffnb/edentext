<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { t } from '../i18n/i18n.svelte';
  import { saveMade } from '../export/saveFile';
  import { embedded } from '../embed/mode';
  import { autoTextEntries, autoTextFolders, autoTextLoaded } from '../storage/autoText.svelte';
  import { backupFileName, makeBackup, openBackup, restoreBackup, type Backup, type Restored } from '../storage/backupFile';
  import { settingsForBackup } from '../storage/backupSettings';
  import { formatMoment } from '../storage/dateFormat.svelte';
  import { ownTemplateOffer, ownTemplates, ownTemplatesLoaded, templateFolders } from '../storage/ownTemplates.svelte';
  import { storageBlocked } from '../storage/prefs';
  import { refusalText } from '../templates/own';
  import { refusedText } from './AutoTextSaveDialog.svelte';
  import { OPEN_BACKUP_EVENT } from './ribbon/commands';

  // Back up and Restore (docs/architecture/backup.md), opened from Settings and the command search.
  let { bodyEditor }: { bodyEditor: Editor | null } = $props();

  type Holding = { settings: number; autoText: { count: number; folders: number }; templates: { count: number; folders: number } };
  type Line = { text: string; warn?: boolean };

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);
  let mode = $state<'backup' | 'restore'>('backup');
  let busy = $state('');
  let share = $state<number | null>(null);
  let notice = $state<Line | null>(null);
  let mine = $state<Holding | null>(null);
  let backup = $state.raw<Backup | null>(null);
  let wanted = $state({ settings: true, autoText: true, templates: true });
  let result = $state.raw<{ part: string; lines: Line[] }[] | null>(null);
  let stop = false;

  const canTemplates = $derived(ownTemplateOffer().save);
  const holding = $derived<Holding | null>(mode === 'backup' ? mine : backup && {
    settings: backup.settings.count,
    autoText: { count: backup.autoText.count, folders: backup.autoText.folders },
    templates: { count: backup.templates.list.length, folders: backup.templates.folders },
  });
  const parts = $derived(holding ? [
    { id: 'settings' as const, label: t().settings.title, detail: t().backup.settingsHint, has: holding.settings > 0 },
    { id: 'autoText' as const, label: t().autoText.title, detail: amounts(t().backup.entries, holding.autoText), has: holding.autoText.count + holding.autoText.folders > 0 },
    { id: 'templates' as const, label: t().ownTemplates.title, detail: amounts(t().backup.templates, holding.templates), has: holding.templates.count + holding.templates.folders > 0 },
  ] : []);
  const allowed = (id: string) => mode === 'backup' || id !== 'templates' || canTemplates;
  const chosen = $derived(parts.some((p) => p.has && allowed(p.id) && wanted[p.id]));

  function amounts(count: (n: number) => string, of: { count: number; folders: number }): string {
    return [count(of.count), of.folders && t().backup.folders(of.folders)].filter(Boolean).join(' · ');
  }

  $effect(() => {
    const show = (e: Event) => {
      if (embedded || storageBlocked || dialogEl?.open) return;
      mode = (e as CustomEvent<'backup' | 'restore'>).detail;
      notice = null; mine = null; backup = null; result = null; share = null;
      dialogEl?.showModal();
      if (mode === 'backup') void count();
    };
    window.addEventListener(OPEN_BACKUP_EVENT, show);
    return () => window.removeEventListener(OPEN_BACKUP_EVENT, show);
  });

  async function count() {
    await Promise.all([autoTextLoaded(), ownTemplatesLoaded()]);
    mine = {
      settings: Object.keys(settingsForBackup()).length,
      autoText: { count: autoTextEntries().length, folders: autoTextFolders().length },
      templates: { count: ownTemplates().length, folders: templateFolders().length },
    };
  }

  const cancelled = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

  async function save() {
    stop = false; notice = null;
    let began = false;
    try {
      const name = await saveMade(() => {
        began = true; busy = t().backup.working; share = 0;
        return makeBackup((done) => {
          if (stop) throw new DOMException('Cancelled', 'AbortError');
          share = done;
        });
      }, backupFileName(), 'zip');
      notice = { text: t().backup.saved(name) };
    } catch (err) {
      // Closing the browser's own dialog needs no word.
      if (!cancelled(err)) { console.warn('[backup] not made:', err); notice = { text: t().backup.failed, warn: true }; }
      else if (began) notice = { text: t().backup.cancelled };
    } finally { busy = ''; share = null; }
  }

  async function choose(e: Event) {
    const input = e.currentTarget as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    backup = null; result = null; notice = null;
    busy = t().backup.reading;
    const read = await openBackup(file);
    busy = '';
    if (typeof read === 'string') { notice = { text: t().backup[read], warn: true }; return; }
    backup = read;
    wanted = { settings: true, autoText: true, templates: true };
  }

  async function restore() {
    if (!backup || !bodyEditor) return;
    busy = t().backup.restoring; share = 0; notice = null;
    const has = Object.fromEntries(parts.map((p) => [p.id, p.has && allowed(p.id) && wanted[p.id]])) as typeof wanted;
    try {
      result = said(await restoreBackup(backup, has, bodyEditor.schema, (done) => (share = done)));
      backup = null;
    } catch (err) {
      console.warn('[backup] restore stopped:', err);
      notice = { text: `${t().backup.stopped} ${t().backup.again}`, warn: true };
    } finally { busy = ''; share = null; }
  }

  // At most a few names; the count says how many there are.
  const some = (names: string[]) => names.slice(0, 5).join(', ') + (names.length > 5 ? ', …' : '');

  function said(done: Restored) {
    const m = t().backup, a = t().autoText, out: { part: string; lines: Line[] }[] = [];
    const lines = (...all: (Line | string | false | 0 | null)[]) => all.filter((l) => !!l).map((l) => (typeof l === 'string' ? { text: l } : l) as Line);
    if (done.settings) out.push({ part: t().settings.title, lines: [done.settings === 'done' ? { text: m.settingsDone } : { text: m.settingsRefused, warn: true }] });
    if (done.autoText) {
      const r = done.autoText;
      out.push({ part: a.title, lines: lines(
        a.importAdded(r.added), r.skipped && a.importSkipped(r.skipped), r.noShortcut && a.importNoShortcut(r.noShortcut),
        r.raised && t().folders.raised(r.raised), r.unreadable && { text: a.importUnreadable(r.unreadable), warn: true },
        r.left.length > 0 && { text: m.left(r.left.length, some(r.left)), warn: true }, r.why && { text: refusedText(r.why), warn: true }, !r.folders && { text: m.foldersLeft, warn: true }) });
    }
    if (done.templates) {
      const r = done.templates;
      out.push({ part: t().ownTemplates.title, lines: lines(
        a.importAdded(r.added), r.skipped && a.importSkipped(r.skipped), r.unreadable && { text: a.importUnreadable(r.unreadable), warn: true },
        r.left.length > 0 && { text: m.left(r.left.length, some(r.left)), warn: true }, r.why && { text: refusalText(r.why), warn: true }, !r.folders && { text: m.foldersLeft, warn: true }) });
    }
    if (done.settings === 'refused' || done.autoText?.left.length || done.templates?.left.length) out.push({ part: '', lines: [{ text: m.again }] });
    return out;
  }
</script>

<dialog
  bind:this={dialogEl}
  class="backup"
  aria-labelledby="backup-title"
  oncancel={(e) => { if (busy) e.preventDefault(); }}
  onclick={(e) => e.target === dialogEl && !busy && dialogEl?.close()}
>
  <div class="body">
    <h2 id="backup-title">{mode === 'backup' ? t().backup.backupTitle : t().backup.restoreTitle}</h2>
    {#if !result}<p>{mode === 'backup' ? t().backup.backupIntro : t().backup.restoreIntro}</p>{/if}

    {#if mode === 'restore'}
      <input bind:this={fileInput} type="file" accept=".zip,application/zip" hidden onchange={choose} />
      {#if !result}<div><button data-cmd="backup-file" disabled={!!busy} onclick={() => fileInput?.click()}>{t().backup.choose}</button></div>{/if}
      {#if backup?.created}<h3>{t().backup.holds(formatMoment(backup.created.getTime()))}</h3>{/if}
    {/if}

    {#if parts.length && !result}
      <ul class="parts">
        {#each parts as p (p.id)}
          <li data-part={p.id}>
            {#snippet about()}
              <span class="info">
                <span class="label">{p.label}</span>
                <span class="meta">{p.has || mode === 'backup' ? p.detail : t().backup.nothing}{#if p.has && !allowed(p.id)}<br />{t().backup.templatesOff}{/if}</span>
              </span>
            {/snippet}
            {#if mode === 'restore'}
              <label>
                <input type="checkbox" disabled={!!busy || !p.has || !allowed(p.id)} checked={p.has && allowed(p.id) && wanted[p.id]} onchange={(e) => (wanted[p.id] = e.currentTarget.checked)} />
                {@render about()}
              </label>
            {:else}{@render about()}{/if}
          </li>
        {/each}
      </ul>
      {#if mode === 'restore'}<p class="muted">{t().backup.restoreHint}</p>{/if}
    {/if}

    {#if mode === 'backup'}
      <p class="muted">{t().backup.notIncluded}</p>
      <p>{t().backup.notEncrypted}</p>
    {/if}

    {#if result}
      <dl>
        {#each result as r, i (i)}
          {#if r.part}<dt>{r.part}</dt>{/if}
          {#each r.lines as line, k (k)}<dd class:warn={line.warn} dir="auto">{line.text}</dd>{/each}
        {/each}
      </dl>
    {/if}

    <div class="state" role="status">
      {#if busy}<span>{busy}</span>{#if share !== null}<progress value={share} max="1" aria-label={busy}></progress>{/if}
      {:else if notice}<span class:warn={notice.warn} dir="auto">{notice.text}</span>{/if}
    </div>

    <div class="actions">
      {#if mode === 'backup'}
        <button onclick={() => (busy ? (stop = true) : dialogEl?.close())}>{busy ? t().common.cancel : t().common.close}</button>
        <button class="primary" data-cmd="backup-save" disabled={!!busy || !mine} onclick={save}>{t().backup.save}</button>
      {:else}
        <button disabled={!!busy} onclick={() => dialogEl?.close()}>{t().common.close}</button>
        {#if !result}<button class="primary" data-cmd="backup-restore" disabled={!!busy || !chosen || !bodyEditor} onclick={restore}>{t().backup.restoreNow}</button>{/if}
      {/if}
    </div>
  </div>
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 10px; width: min(480px, calc(100vw / var(--zoomed, 1) - 32px)); max-height: calc(85vh / var(--zoomed, 1)); overflow-y: auto; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; }
  h3 { font-size: 0.85rem; font-weight: 600; }
  p { margin: 0; }
  .parts { list-style: none; margin: 0; padding: 0; border: 1px solid var(--color-border); border-radius: var(--radius); }
  .parts li { padding: 7px 10px; }
  .parts li + li { border-top: 1px solid var(--color-border); }
  .parts label { display: flex; align-items: flex-start; gap: 8px; }
  .info { display: flex; flex-direction: column; min-width: 0; }
  .label, dt { font-weight: 600; }
  .muted, .meta { color: var(--color-text-muted); font-size: 0.78rem; }
  dl { margin: 0; }
  dt:not(:first-child), dd + dt { margin-top: 8px; }
  dd { margin: 2px 0 0; overflow-wrap: anywhere; }
  .state { display: flex; flex-direction: column; gap: 6px; overflow-wrap: anywhere; }
  .state:empty { display: none; }
  progress { width: 100%; accent-color: var(--color-primary); }
  .warn { color: var(--color-danger); }
  .actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 4px; }
  button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 14px; font: inherit; cursor: pointer; }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
