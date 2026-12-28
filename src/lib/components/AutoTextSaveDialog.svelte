<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  import type { AutoTextCapture } from '../editor/autoTextContent';
  import { locale, t } from '../i18n/i18n.svelte';
  import { localeTag } from '../utils/dateTime';
  import type { AutoTextOutcome } from '../storage/autoText.svelte';
  import { AUTOTEXT_LIMITS } from '../storage/autoTextLimits';
  import { MAX_FOLDERS, folderLabel, folderNamed, type FolderPath } from '../storage/folders';

  // Save as AutoText, wherever the content comes from (a selection, a copied item, a form
  // control): asks for name, shortcut and category and stores the entry itself.
  let request = $state.raw<{ capture: AutoTextCapture | null; name: string; folder: FolderPath; done: (name: string | null) => void } | null>(null);

  /** Resolves to the name it was saved under, or null. Take the capture before anything moves the focus. */
  export async function askAutoText(from: Promise<AutoTextCapture | null>, name = '', folder: FolderPath = []): Promise<string | null> {
    let capture: AutoTextCapture | null = null;
    try { capture = await from; } catch { /* the dialog says there is nothing to keep */ }
    request?.done(null);
    return new Promise((done) => (request = { capture, name, folder, done }));
  }

  /** What refused a change, and what to do about it. */
  export function refusedText(by: Exclude<AutoTextOutcome, 'stored'>): string {
    const m = t().autoText;
    if (by === 'storage') return m.saveFailed;
    if (by === 'folders') return t().folders.tooMany(MAX_FOLDERS);
    if (by === 'count') return m.limitCount(AUTOTEXT_LIMITS.count.toLocaleString(localeTag(locale())));
    return by === 'entry' ? m.limitEntry(AUTOTEXT_LIMITS.entry / 1e6) : m.limitTotal(AUTOTEXT_LIMITS.total / 1e6);
  }
</script>

<script lang="ts">
  import { autoTextPreview, freeName, inFolderOf } from '../storage/autoText';
  import { addAutoText, autoTextEntries, autoTextFolders, autoTextLoaded } from '../storage/autoText.svelte';
  import AutoTextFields from './AutoTextFields.svelte';

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let nameEl = $state<HTMLInputElement | null>(null);
  let name = $state('');
  let shortcut = $state('');
  let category = $state('');
  let ok = $state(false);
  let busy = $state(false);
  let refused = $state('');
  let shown: typeof request = null;

  const capture = $derived(request?.capture ?? null);
  const preview = $derived(capture ? autoTextPreview({ content: capture.content }, 240) : '');
  const problem = $derived(!request ? '' : !capture ? t().autoText.nothingToSave : capture.missing ? t().autoText.pictureMissing : refused);

  // The first words of the text, as a name to type over.
  function suggested(text: string): string {
    const words = text.replace(/…$/, '').split(' ').slice(0, 5);
    while (words.length > 1 && words.join(' ').length > 40) words.pop();
    const first = [...words.join(' ')].slice(0, 40).join('').replace(/[\s.,;:]+$/, '');
    return first && freeName(first, new Set(autoTextEntries().map((e) => e.name)));
  }

  function show(el: HTMLDialogElement) {
    shown = request;
    name = suggested(request!.name.trim() || preview);
    shortcut = '';
    category = folderLabel(request!.folder);
    refused = '';
    busy = false;
    if (!el.open) el.showModal();
    queueMicrotask(() => { nameEl?.focus(); nameEl?.select(); });
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (request && request !== shown) show(el);
    else if (!request && el.open) el.close();
  });

  function finish(saved: string | null) {
    const r = request;
    request = null;
    shown = null;
    r?.done(saved);
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    const r = request;
    if (!r?.capture || r.capture.missing || !ok || busy) return;
    busy = true;
    await autoTextLoaded();
    const entry = { name: name.trim(), shortcut: shortcut.trim(), ...inFolderOf(folderNamed(category, autoTextFolders())), content: r.capture.content };
    const stored = await addAutoText([entry]);
    busy = false;
    if (request !== r) return;
    if (stored === 'stored') finish(entry.name);
    else refused = refusedText(stored);
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && !busy && finish(null)}
  onclick={(e) => e.target === dialogEl && !busy && finish(null)}
  oncancel={(e) => busy && e.preventDefault()}
  aria-label={t().autoText.saveAs}
>
  {#if request}
    <form class="body" onsubmit={save}>
      <h2>{t().autoText.saveAs}</h2>
      <AutoTextFields bind:name bind:shortcut bind:category bind:ok bind:nameEl />
      {#if preview}<p class="preview doc-quote" dir="auto">{preview}</p>{/if}
      <p class="hint">{t().autoText.f3Hint}</p>
      {#if problem}<p class="warn" role="alert">{problem}</p>{/if}
      <div class="actions">
        <button type="button" onclick={() => finish(null)}>{t().common.cancel}</button>
        <button type="submit" class="primary" data-save disabled={!ok || busy || !capture || !!capture.missing}>{t().autoText.save}</button>
      </div>
    </form>
  {/if}
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 10px; width: 400px; max-width: 92vw; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; }
  p { margin: 0; }
  .preview { max-height: 5.6em; overflow: hidden; border-inline-start: 2px solid var(--color-border); padding-inline-start: 8px; color: var(--color-text-muted); overflow-wrap: anywhere; }
  .hint { color: var(--color-text-muted); font-size: 0.8rem; }
  .warn { color: var(--color-danger); }
  .actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 4px; }
  .actions button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 14px; font: inherit; cursor: pointer; }
  .actions button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
