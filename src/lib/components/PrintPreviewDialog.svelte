<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { onDestroy, tick as settled, untrack } from 'svelte';
  import { t } from '../i18n/i18n.svelte';
  import { isPaginating } from '../editor/extensions/pageBreaks';
  import { alignStrip, type PageBox } from '../utils/pageStrip';
  import { chapterLabels, copyPage } from './pageCopy';
  import {
    DEFAULT_PRINT, fitInCell, printedPages, sheetGroups, sheetLayout,
    keepHiddenText, type PerSheet, type PrintSettings,
  } from '../export/printLayout';
  import { hidingStyles } from '../export/pdf';
  import { printedComments } from '../export/reviewPrint';
  import { MARKUP_MODES, markupMode, markupView, setMarkupMode, type MarkupMode } from '../storage/markup.svelte';
  import { printMarkup, setPrintMarkup } from '../storage/printMarkup.svelte';
  import { desktopPrinters, inDesktopApp, type DesktopPrinter, type DesktopPrintOptions } from '../storage/desktopFiles';
  import Icon from './ribbon/Icon.svelte';
  import { fillEmphasis } from '../editor/extensions/emphasisMarks';

  // File ▸ Print preview: the sheets as they will come out, and what decides them. Each
  // preview page is a copy of the live page (`pageCopy.ts`), made only for the sheet in view.
  // The same options in a browser and the desktop app; a browser's Print… hands the chosen sheets
  // to the raster print, whose dialog then asks printer, copies and sides. The desktop app has no
  // such dialog, so this window is File ▸ Print itself and asks those too (`docs/architecture/print.md`).
  let { open = $bindable(false), editor, tick, pages, currentPage, busy, onPrint, onLayout }: {
    open?: boolean;
    editor: Editor | null;
    tick: number;
    pages: PageBox[];
    currentPage: number;
    busy: boolean;
    onPrint: (settings: PrintSettings, pages: number[], device?: DesktopPrintOptions) => void;
    /** The page is laid out with hidden text (true) or without; null once the preview closes. */
    onLayout: (hidden: boolean | null) => void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let s = $state<PrintSettings>({ ...DEFAULT_PRINT });
  let sheet = $state(0);
  let zoom = $state<'fit' | number>('fit');
  let areaW = $state(0);
  let areaH = $state(0);
  let hasComments = $state(false);
  // Desktop only: the system's printers, null while asked; the choice is kept between prints.
  let printers = $state<DesktopPrinter[] | null>(null);
  let printerError = $state('');
  let device = $state<DesktopPrintOptions>({ deviceName: '', copies: 1, duplex: 'simplex', grayscale: false });
  async function loadPrinters() {
    printers = null;
    printerError = '';
    // Print is disabled until the list is in, so the dialog focused something else: hand it back.
    const opened = document.activeElement;
    try {
      const list = await desktopPrinters!();
      if (!list.some((p) => p.name === device.deviceName)) device.deviceName = (list.find((p) => p.isDefault) ?? list[0])?.name ?? '';
      printers = list;
    } catch (err) {
      printers = [];
      printerError = String((err as Error)?.message ?? err);
    }
    await settled();
    if (document.activeElement === opened || !dialogEl?.contains(document.activeElement)) dialogEl?.querySelector<HTMLElement>('[data-print-go]:not(:disabled)')?.focus();
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      sheet = 0;
      hasComments = !!editor && printedComments(editor.view.dom).length > 0;
      el.showModal();
      if (inDesktopApp) void loadPrinters();
    } else if (!open) {
      // Escape closes the dialog itself, so the page is put back however it closed.
      if (el.open) el.close();
      if (laidOut) untrack(() => putBack());
    }
  });
  // Hidden text takes room only where the page shows it, so the page is laid out to match.
  let laidOut = false;
  $effect(() => {
    const hidden = s.hiddenText;
    if (open) untrack(() => { laidOut = true; onLayout(hidden); });
  });
  function putBack() {
    laidOut = false;
    onLayout(null);
  }

  const count = $derived(Math.max(1, pages.length));
  const chosen = $derived(printedPages(s, count, currentPage));
  const badList = $derived(s.pages === 'list' && s.list.trim() !== '' && !printedPages({ ...s, parity: 'all' }, count, currentPage));
  const groups = $derived(chosen ? sheetGroups(chosen.length, s.perSheet, s.reverse) : []);
  const at = $derived(Math.min(sheet, Math.max(0, groups.length - 1)));
  const group = $derived(groups[at] ?? []);
  const firstBox = $derived(chosen ? pages[chosen[0]] : undefined);
  const layout = $derived.by(() => {
    if (!chosen || !group.length) return null;
    return sheetLayout(s.perSheet === 1 ? pages[chosen[group[0]]] : firstBox!, s.perSheet);
  });
  const scale = $derived.by(() => {
    if (!layout) return 1;
    if (zoom !== 'fit') return zoom / 100;
    return Math.max(0.05, Math.min((areaW - 32) / layout.width, (areaH - 32) / layout.height));
  });
  const copiesOk = $derived(Number.isInteger(device.copies) && device.copies >= 1 && device.copies <= 999);
  const ready = $derived(!!chosen && !busy && (!inDesktopApp || (!!device.deviceName && copiesOk)));
  const commentsFollow = $derived(hasComments && printMarkup() && !!chosen && chosen.length === count);

  // ---- The copies ------------------------------------------------------------------
  // `version` counts settled layouts and option changes a copy shows: a change of either
  // redoes the pages in view once the layout has settled.
  let version = $state(0);
  let idle: ReturnType<typeof setTimeout> | undefined;
  let first = true;
  $effect(() => {
    void tick; void pages; void s.hiddenText; void printMarkup(); void markupView();
    if (first) { first = false; return; }
    clearTimeout(idle);
    const since = performance.now();
    const settle = () => {
      if (editor && isPaginating(editor.view) && performance.now() - since < 3000) { idle = setTimeout(settle, 100); return; }
      version++;
    };
    idle = setTimeout(settle, 200);
  });
  onDestroy(() => clearTimeout(idle));

  function pageCopy(host: HTMLElement, arg: { page: number; version: number; hidden: boolean; markup: boolean }) {
    const draw = (a: typeof arg) => {
      if (!editor || !open) return;
      const made = copyPage(editor, pages, a.page, chapterLabels(editor));
      if (!made) return host.replaceChildren();
      const el = made.el;
      fillEmphasis(el);
      el.classList.remove('show-formatting-marks', 'field-shading');
      if (a.hidden) keepHiddenText(el, hidingStyles());
      if (a.markup) el.querySelectorAll('.change-bar.active').forEach((b) => b.classList.remove('active'));
      else el.querySelectorAll('.change-bar-layer').forEach((b) => b.remove());
      host.replaceChildren(el);
      alignStrip(el);
    };
    draw(arg);
    return {
      update(next: typeof arg) {
        if (next.page === arg.page && next.version === arg.version && next.hidden === arg.hidden && next.markup === arg.markup) return;
        arg = next;
        draw(arg);
      },
      destroy() { host.replaceChildren(); },
    };
  }

  function step(d: number) {
    sheet = Math.max(0, Math.min(groups.length - 1, at + d));
  }

  function keys(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (target.closest('input, select, textarea')) return;
    const d = ({ ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 } as Record<string, number>)[e.key];
    if (d) { e.preventDefault(); step(d); }
    else if (e.key === 'Home') { e.preventDefault(); sheet = 0; }
    else if (e.key === 'End') { e.preventDefault(); sheet = groups.length - 1; }
  }

  /** Prints with the settings in view; Ctrl/Cmd+P in the open preview comes here too. */
  export function print() {
    if (!ready) return;
    const out = chosen!;
    open = false;
    putBack();
    const settings = $state.snapshot(s);
    onPrint(settings, out, inDesktopApp ? { ...$state.snapshot(device), grayscale: settings.grayscale } : undefined);
  }

  const MODE_LABEL: Record<MarkupMode, () => string> = {
    all: () => t().revisions.displayAll,
    simple: () => t().revisions.displaySimple,
    none: () => t().revisions.displayNone,
    original: () => t().revisions.displayOriginal,
  };
  const PER_SHEET: PerSheet[] = [1, 2, 4];
  const ZOOMS = [50, 75, 100, 150];
</script>

<dialog
  bind:this={dialogEl}
  class="print-preview"
  onclose={() => !dialogEl?.open && (open = false)}
  onkeydown={keys}
  aria-label={inDesktopApp ? t().printPreview.title : t().app.printPreview}
>
  {#if open}
    <div class="frame">
      <form class="side" onsubmit={(e) => { e.preventDefault(); print(); }}>
        <h2>{inDesktopApp ? t().printPreview.title : t().app.printPreview}</h2>
        <div class="options">
          {#if inDesktopApp}
            <fieldset>
              <legend>{t().printPreview.printer}</legend>
              {#if printers?.length}
                <select bind:value={device.deviceName} aria-label={t().printPreview.printer} data-print-printer>
                  {#each printers as p (p.name)}<option value={p.name}>{p.displayName}</option>{/each}
                </select>
              {:else if printers}<p class="error" role="alert">{printerError || t().printPreview.noPrinter}</p>{/if}
              <label class="row">{t().printPreview.copies}
                <input type="number" min="1" max="999" step="1" bind:value={device.copies} data-print-copies />
              </label>
              <label class="row">{t().printPreview.duplex}
                <select bind:value={device.duplex} data-print-duplex>
                  <option value="simplex">{t().printPreview.duplexOff}</option>
                  <option value="longEdge">{t().printPreview.duplexLong}</option>
                  <option value="shortEdge">{t().printPreview.duplexShort}</option>
                </select>
              </label>
            </fieldset>
          {:else}
            <p class="hint">{t().printPreview.dialogHint}</p>
          {/if}

          <fieldset>
            <legend>{t().pdfExport.pages}</legend>
            <!-- The range comes first, then odd or even filters it, in the browser as on the desktop. -->
            <label><input type="radio" name="print-pages" value="all" bind:group={s.pages} onchange={() => (sheet = 0)} /> {t().pdfExport.all}</label>
            <label><input type="radio" name="print-pages" value="current" bind:group={s.pages} onchange={() => (sheet = 0)} /> {t().pdfExport.current(currentPage)}</label>
            <label class="list">
              <input type="radio" name="print-pages" value="list" bind:group={s.pages} /> {t().pdfExport.range}
              <input type="text" dir="ltr" data-print-range bind:value={s.list} placeholder={t().pdfExport.rangeHint}
                aria-invalid={badList} onfocus={() => (s.pages = 'list')} oninput={() => (sheet = 0)} />
            </label>
            <select bind:value={s.parity} onchange={() => (sheet = 0)} aria-label={t().printPreview.parityBoth} data-print-parity>
              <option value="all">{t().printPreview.parityBoth}</option>
              <option value="odd">{t().printPreview.parityOdd}</option>
              <option value="even">{t().printPreview.parityEven}</option>
            </select>
            {#if badList}<p class="error" role="alert">{t().pdfExport.badRange(count)}</p>
            {:else if !chosen}<p class="error" role="alert">{t().printPreview.nothing}</p>{/if}
          </fieldset>

          <!-- One grid: labels in the first column, the lists aligned in the second. Not the
               fieldset itself: WebKit gives the legend a cell of its own there. -->
          <fieldset>
            <legend>{t().printPreview.settings}</legend>
            <div class="grid">
              <label class="row"><span>{t().printPreview.perSheet}</span>
                <select bind:value={s.perSheet} onchange={() => (sheet = 0)} data-print-per-sheet>
                  {#each PER_SHEET as n}<option value={n}>{t().printPreview.perSheetN(n)}</option>{/each}
                </select>
              </label>
              <label title={t().revisions.printMarkupHint}><input type="checkbox" checked={printMarkup()} data-print-markup
                onchange={(e) => setPrintMarkup((e.currentTarget as HTMLInputElement).checked)} /> {t().revisions.printMarkup}</label>
              <!-- Depends on Print markup: indented under it, greyed and skipped by Tab while it is off. -->
              <label class="row sub" class:dim={!printMarkup()}><span>{t().printPreview.markup}</span>
                <select value={markupMode()} disabled={!printMarkup()} data-print-markup-mode
                  onchange={(e) => setMarkupMode((e.currentTarget as HTMLSelectElement).value as MarkupMode)}>
                  {#each MARKUP_MODES as m}<option value={m}>{MODE_LABEL[m]()}</option>{/each}
                </select>
              </label>
              <label><input type="checkbox" bind:checked={s.hiddenText} data-print-hidden /> {t().printPreview.hiddenText}</label>
              <label><input type="checkbox" bind:checked={s.grayscale} data-print-gray /> {t().printPreview.grayscale}</label>
              <label><input type="checkbox" bind:checked={s.reverse} data-print-reverse /> {t().printPreview.reverse}</label>
            </div>
          </fieldset>
          {#if commentsFollow}<p class="hint">{t().printPreview.commentsAfter}</p>{/if}
        </div>
        <!-- Below the scrolling options, so both stay in view. -->
        <div class="actions">
          <button type="button" onclick={() => (open = false)}>{t().common.cancel}</button>
          <!-- svelte-ignore a11y_autofocus -->
          <button type="submit" class="primary go" data-print-go disabled={!ready} autofocus>{inDesktopApp ? t().app.print : t().printPreview.print}</button>
        </div>
      </form>

      <div class="view">
        <div class="bar">
          <button type="button" onclick={() => step(-1)} disabled={at <= 0} aria-label={t().printPreview.prev} title={t().printPreview.prev}>‹</button>
          <span class="count" data-print-count>{t().printPreview.sheetOf(groups.length ? at + 1 : 0, groups.length)}</span>
          <button type="button" onclick={() => step(1)} disabled={at >= groups.length - 1} aria-label={t().printPreview.next} title={t().printPreview.next}>›</button>
          <span class="spacer"></span>
          <label>{t().printPreview.zoom}
            <select value={String(zoom)} onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; zoom = v === 'fit' ? 'fit' : Number(v); }}>
              <option value="fit">{t().printPreview.fit}</option>
              {#each ZOOMS as z}<option value={String(z)}>{z} %</option>{/each}
            </select>
          </label>
          <button type="button" class="close" onclick={() => (open = false)} aria-label={t().common.close} title={t().common.close}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div class="area" bind:clientWidth={areaW} bind:clientHeight={areaH} class:fit={zoom === 'fit'}>
          {#if layout}
            <div class="sheet" data-print-sheet style:width="{layout.width * scale}px" style:height="{layout.height * scale}px"
              style:filter={s.grayscale ? 'grayscale(1)' : null}>
              {#each group as item, c (item)}
                {@const page = chosen![item]}
                {@const box = pages[page]}
                {@const r = fitInCell(box, layout.cells[c])}
                <div class="cell" data-print-page={page + 1} style:left="{r.x * scale}px" style:top="{r.y * scale}px"
                  style:width="{r.width * scale}px" style:height="{r.height * scale}px">
                  <span class="zoom" style:transform="scale({(r.width / box.width) * scale})" inert aria-hidden="true"
                    use:pageCopy={{ page: page + 1, version, hidden: s.hiddenText, markup: printMarkup() }}></span>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</dialog>

<style>
  .print-preview { width: min(1180px, calc(94vw / var(--zoomed, 1))); max-width: none; }
  .frame {
    display: flex;
    height: calc(86vh / var(--zoomed, 1));
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 10px;
    /* As wide as its controls want, up to 40 %, else they wrap; hints never widen it. */
    width: max-content;
    min-width: 270px;
    max-width: 40%;
    flex: none;
    min-height: 0;
    border-inline-end: 1px solid var(--color-border);
  }
  h2 { font-size: 1rem; padding: 18px 16px 0; }
  .options {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0 16px 10px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 16px 14px;
    border-top: 1px solid var(--color-border);
  }
  fieldset {
    display: flex;
    flex-direction: column;
    gap: 6px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: 6px 10px 8px;
    margin: 0;
    min-inline-size: 0;
  }
  legend { color: var(--color-text-muted); padding: 0 4px; }
  label { display: flex; align-items: center; gap: 6px; }
  label.row { justify-content: space-between; flex-wrap: wrap; row-gap: 3px; }
  label.list { flex-wrap: wrap; }
  input[type='text'], input[type='number'], select {
    min-width: 0;
    height: 24px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .list input[type='text'] { flex: 1 1 7em; }
  input[aria-invalid='true'] { border-color: var(--color-danger); outline-color: var(--color-danger); }
  input[type='checkbox'], input[type='radio'] { margin: 0; inline-size: 13px; block-size: 13px; flex: none; }
  .grid { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 12px; row-gap: 6px; }
  .grid > label { grid-column: 1 / -1; }
  .grid > label.row { display: contents; }
  /* A dependent option starts under its checkbox's label text. */
  .grid > label.sub > span { padding-inline-start: calc(13px + 6px); }
  .grid > label.dim > span { color: var(--w-text-tertiary); }
  select:disabled { opacity: 0.6; cursor: default; }
  input[type='number'] { width: 5em; }
  .hint { color: var(--color-text-muted); font-size: 0.78rem; contain: inline-size; }
  .error { color: var(--color-danger); font-size: 0.78rem; contain: inline-size; }
  .spacer { flex: 1; }
  button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
  .go { font-weight: 600; }

  .view { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--color-bg, #e8e8e8); }
  .area { flex: 1; min-height: 0; overflow: auto; padding: 16px; display: flex; }
  .sheet {
    position: relative;
    flex: none;
    margin: auto;
    overflow: clip;
    background: #fff;
    box-shadow: 0 1px 6px rgb(0 0 0 / 0.25);
    --color-page-bg: #fff;
    --color-page-text: #000;
    --color-page-border: transparent;
  }
  .cell { position: absolute; overflow: clip; contain: strict; background: var(--color-page-bg); }
  /* Several to a sheet: a faint edge shows where each page ends (screen only). */
  .cell + .cell, .cell:has(+ .cell) { outline: 1px solid rgb(0 0 0 / 0.1); }
  .zoom { all: initial; direction: ltr; position: absolute; top: 0; left: 0; transform-origin: top left; pointer-events: none; }
  .zoom :global(.tiptap [style*='--thumb-outline']::before) { content: var(--thumb-outline) !important; }
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 6px 12px;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .bar button { padding: 2px 10px; font-size: 1rem; line-height: 1; }
  .bar .close {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--w-text-dim);
  }
  .bar .close:hover { background: var(--w-hover); color: var(--color-text); }
  .count { font-variant-numeric: tabular-nums; min-width: 9em; text-align: center; }
</style>
