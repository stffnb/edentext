<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  export type PdfKind = 'raster' | 'vector';
  export type PdfChoice = { kind: PdfKind; range: number[] | null; bookmarks: boolean; pdfa: boolean };
</script>

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import { parsePageRange } from '../export/pdfNav';

  // File ▸ Export as PDF…: which path, which pages, and the bookmarks. The raster path
  // prints the editor's own pages, so its range is in their numbers; the vector path
  // paginates anew in the print engine, whose dialog asks for the pages itself.
  // Without pages (web, draft, outline view) `numPages` is the last layout's count, and with
  // the formatting marks on it counts hidden text the file leaves out: a range is then
  // checked against the pages `pageCount` lays out as the export will.
  let { open = $bindable(false), numPages, currentPage, desktop, onExport, pageCount }: {
    open?: boolean;
    numPages: number;
    currentPage: number;
    desktop: boolean;
    onExport: (choice: PdfChoice) => void;
    pageCount?: () => Promise<number>;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let kind = $state<PdfKind>('raster');
  let which = $state<'all' | 'current' | 'list'>('all');
  let list = $state('');
  let bookmarks = $state(true);
  let pdfa = $state(false);
  let error = $state('');

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { error = ''; el.showModal(); }
    else if (!open && el.open) el.close();
  });

  const rangeOff = $derived(kind === 'vector');

  let checking = $state(false);

  async function submit() {
    if (checking) return;
    let range: number[] | null = null;
    if (!rangeOff && which === 'current') range = [Math.min(numPages, Math.max(1, currentPage)) - 1];
    if (!rangeOff && which === 'list') {
      let pages = numPages;
      if (pageCount) {
        checking = true;
        try { pages = await pageCount(); } finally { checking = false; }
      }
      range = parsePageRange(list, pages);
      if (!range) { error = t().pdfExport.badRange(pages); return; }
    }
    open = false;
    onExport({ kind, range, bookmarks, pdfa: pdfa && kind === 'raster' });
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().pdfExport.title}
>
  <form class="body" onsubmit={(e) => { e.preventDefault(); submit(); }}>
    <h2>{t().pdfExport.title}</h2>

    <fieldset>
      <legend>{t().pdfExport.kind}</legend>
      <label><input type="radio" name="pdf-kind" value="raster" bind:group={kind} /> {t().app.rasterPdf} <span class="hint">{t().app.rasterHint}</span></label>
      <label><input type="radio" name="pdf-kind" value="vector" bind:group={kind} /> {t().app.vectorPdf} <span class="hint">{t().app.vectorHint}</span></label>
    </fieldset>

    <fieldset disabled={rangeOff}>
      <legend>{t().pdfExport.pages}</legend>
      <label><input type="radio" name="pdf-pages" value="all" bind:group={which} /> {t().pdfExport.all}</label>
      <label><input type="radio" name="pdf-pages" value="current" bind:group={which} /> {t().pdfExport.current(currentPage)}</label>
      <label class="list">
        <input type="radio" name="pdf-pages" value="list" bind:group={which} /> {t().pdfExport.range}
        <input
          type="text"
          dir="ltr"
          data-pdf-range
          bind:value={list}
          placeholder={t().pdfExport.rangeHint}
          onfocus={() => (which = 'list')}
          oninput={() => (error = '')}
        />
      </label>
      {#if rangeOff}<p class="hint">{t().pdfExport.vectorPages}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </fieldset>

    <label class="check">
      <input type="checkbox" bind:checked={bookmarks} disabled={kind === 'vector' && !desktop} />
      {t().pdfExport.bookmarks}
    </label>
    {#if kind === 'vector' && !desktop}<p class="hint">{t().pdfExport.vectorBookmarks}</p>{/if}

    <label class="check">
      <input type="checkbox" data-pdfa bind:checked={pdfa} disabled={kind === 'vector'} />
      {t().pdfExport.pdfa}
    </label>
    {#if kind === 'vector'}<p class="hint">{t().pdfExport.pdfaRaster}</p>{/if}

    <div class="actions">
      <span class="spacer"></span>
      <button type="button" onclick={() => (open = false)}>{t().common.cancel}</button>
      <button type="submit" class="primary" data-pdf-export-go disabled={checking}>{t().pdfExport.export}</button>
    </div>
  </form>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 420px;
    max-height: calc(80vh / var(--zoomed, 1));
    overflow-y: auto;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  fieldset {
    display: flex;
    flex-direction: column;
    gap: 4px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: 6px 10px 8px;
    margin: 0;
  }
  fieldset:disabled label { opacity: 0.55; }
  legend { color: var(--color-text-muted); padding: 0 4px; }
  label { display: flex; align-items: center; gap: 6px; }
  .list input[type='text'] {
    flex: 1;
    min-width: 0;
    height: 24px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .hint { color: var(--color-text-muted); font-size: 0.78rem; }
  .error { color: var(--color-danger, #c62828); font-size: 0.78rem; }

  .actions { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .spacer { flex: 1; }

  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
