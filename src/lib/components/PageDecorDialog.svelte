<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { tick } from 'svelte';
  import {
    DEFAULT_EDGE_CM, DEFAULT_PAGE_BORDER, DEFAULT_WATERMARK, EMPTY_PAGE_DECOR, MAX_EDGE_CM, PICTURE_MARK_SCALES, readBorder, restyleBorder,
    type BorderSide, type PageBorder, type PageDecor, type PageMark, type PictureMark, type Watermark,
  } from '../storage/pageDecor';
  import { t } from '../i18n/i18n.svelte';
  import { parseDecimal } from '../i18n/number';
  import { lengthAttrs, readLength, withUnit } from '../i18n/lengthUnit.svelte';
  import type { HfSet } from '../storage/headerFooter';
  import { dropOwn } from '../storage/sectionLook';
  import { changeMark, shownMark } from '../storage/pageMarks';
  import ColorPicker from './ColorPicker.svelte';

  // LibreOffice's Format ▸ Page Style ▸ Area and Borders plus its Format ▸ Watermark,
  // in one panel — all three decorate the page and all three ride the page layout.
  let { open = $bindable(false), decor = $bindable(EMPTY_PAGE_DECOR), sections = $bindable([]) }: {
    open?: boolean;
    decor?: PageDecor;
    /** The later sections, whose own borders give way to one set here, their watermarks to a first one. */
    sections?: HfSet[];
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  // The colour a page background starts at, LibreOffice's own first "recent" yellow.
  const DEFAULT_BACKGROUND = '#FFFFCC';

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  const num = (e: Event) => parseDecimal((e.currentTarget as HTMLInputElement).value);

  function setBorder(border: PageBorder | null) {
    decor = { ...decor, border };
    sections = dropOwn(sections, 'border');
  }

  function patchBorder(next: Partial<PageBorder>) {
    setBorder(readBorder({ ...(decor.border ?? DEFAULT_PAGE_BORDER), ...next }));
  }

  // A width or colour goes to the sides that are there.
  const restyle = (next: Partial<BorderSide>) => patchBorder(restyleBorder(decor.border ?? DEFAULT_PAGE_BORDER, next));

  // The field shows what is stored: a value capped or refused leaves it as typed otherwise.
  async function borderField(input: HTMLInputElement, change: (() => void) | null, shown: () => number | string) {
    change?.();
    await tick();
    input.value = String(shown());
  }
  // Blank where the sides that have a line differ in it.
  const width = () => {
    const four = decor.border?.sides?.map((s) => s?.widthPt);
    return four && new Set(four.filter(Boolean)).size > 1 ? { value: '', placeholder: '–', title: four.map((v) => v ?? '–').join(' / ') }
      : { value: decor.border?.widthPt ?? DEFAULT_PAGE_BORDER.widthPt };
  };
  // The sides as they are, where they differ, for the small page beside the checkbox.
  const sidesCss = $derived(decor.border?.sides?.map((s, i) =>
    `border-${['top', 'right', 'bottom', 'left'][i]}: ${s ? `${Math.min(4, Math.max(1, s.widthPt))}px ${s.line ?? 'solid'} ${s.color}` : 'none'}`).join('; '));
  // Blank where a file's four distances differ; one typed here goes all round.
  const distance = () => {
    const at = (cm: number) => lengthAttrs(cm, 0, fromEdge ? MAX_EDGE_CM : 5), four = decor.border?.paddings;
    return four ? { ...at(four[0]), value: '', placeholder: '–', title: four.map((cm) => at(cm).value).join(' / ') }
      : at(decor.border?.paddingCm ?? DEFAULT_PAGE_BORDER.paddingCm);
  };

  const fromEdge = $derived(decor.border?.from === 'page');
  // The two distances have nothing in common, so each starts at its own default.
  const measureFrom = (page: boolean) => patchBorder(page
    ? { from: 'page', paddingCm: DEFAULT_EDGE_CM, paddings: undefined } : { from: undefined, paddingCm: DEFAULT_PAGE_BORDER.paddingCm, paddings: undefined });

  const mark = $derived(shownMark(decor, sections));
  function setMark(next: PageMark | null) {
    ({ decor, sections } = changeMark($state.snapshot(decor) as PageDecor, $state.snapshot(sections) as HfSet[], next));
  }
  // The size a file gave it fits its text: another text takes the size it has by itself.
  function patchWatermark(next: Partial<Watermark>) {
    const { widthPt, heightPt, trim, ...was } = mark?.watermark ?? DEFAULT_WATERMARK;
    const size = (next.text ?? was.text) === was.text ? { widthPt, heightPt, trim } : {};
    setMark({ watermark: { ...was, ...size, ...next } });
  }

  // A page has one watermark: a picture replaces the text one and the other way round.
  function patchPicture(next: Partial<PictureMark>) {
    if (mark?.picture) setMark({ picture: { ...mark.picture, ...next } });
  }

  // Read at its own size (96 dpi, as the browser draws it), Auto scale and washed out:
  // Word's defaults for a new picture watermark.
  function pickPicture(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onload = () => {
        if (!img.naturalWidth || !img.naturalHeight) return;
        setMark({ picture: {
          src, widthPt: img.naturalWidth * 0.75, heightPt: img.naturalHeight * 0.75, scale: 0, washout: true,
        } });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  }
  const scaleLabel = (s: number) => (s ? `${s} %` : t().pageDecor.pictureScaleAuto);
</script>

<dialog
  class="live"
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().pageDecor.title}
>
  <div class="body">
    <h2>{t().pageDecor.title}</h2>

    <fieldset>
      <legend>{t().pageDecor.background}</legend>
      <div class="row">
        <label class="grow">
          <input
            type="checkbox"
            checked={!!decor.background}
            onchange={(e) => (decor = { ...decor, background: e.currentTarget.checked ? (decor.background ?? DEFAULT_BACKGROUND) : null })}
          />
          <span>{t().pageDecor.useBackground}</span>
        </label>
        <ColorPicker
          editor={null}
          currentColor={decor.background ?? null}
          defaultColor={decor.background ?? DEFAULT_BACKGROUND}
          title={t().pageDecor.background}
          chevronTitle={t().pageDecor.background}
          onApply={(c) => (decor = { ...decor, background: c })}
          onClear={() => (decor = { ...decor, background: null })}
        />
      </div>
    </fieldset>

    <fieldset>
      <legend>{t().pageDecor.border}</legend>
      <div class="row">
        <label class="grow">
          <input
            type="checkbox"
            checked={!!decor.border}
            onchange={(e) => setBorder(e.currentTarget.checked ? (decor.border ?? DEFAULT_PAGE_BORDER) : null)}
          />
          <span>{t().pageDecor.useBorder}</span>
        </label>
        {#if sidesCss}<span class="sides" aria-hidden="true"><span style={sidesCss}></span></span>{/if}
        <ColorPicker
          editor={null}
          currentColor={decor.border?.color ?? DEFAULT_PAGE_BORDER.color}
          defaultColor={decor.border?.color ?? DEFAULT_PAGE_BORDER.color}
          title={t().pageDecor.border}
          chevronTitle={t().pageDecor.border}
          disabled={!decor.border}
          onApply={(c) => restyle({ color: c })}
          onClear={() => restyle({ color: DEFAULT_PAGE_BORDER.color })}
        />
      </div>
      <label class="row">
        <span class="grow">{t().pageDecor.borderWidth}</span>
        <input type="number" min="0.25" max="20" step="0.25" disabled={!decor.border}
          {...width()} onchange={(e) => { const v = num(e); void borderField(e.currentTarget, v > 0 ? () => restyle({ widthPt: v }) : null, () => width().value); }} />
      </label>
      <label class="row">
        <span class="grow">{t().pageDecor.borderFrom}</span>
        <select disabled={!decor.border} value={decor.border?.from ?? 'text'} onchange={(e) => measureFrom(e.currentTarget.value === 'page')}>
          <option value="text">{t().pageDecor.borderFromText}</option>
          <option value="page">{t().pageDecor.borderFromPage}</option>
        </select>
      </label>
      <label class="row">
        <span class="grow">{withUnit(fromEdge ? t().pageDecor.borderEdgeDistance : t().pageDecor.borderPadding)}</span>
        <input type="number" {...distance()} disabled={!decor.border}
          onchange={(e) => { const v = readLength(e.currentTarget); void borderField(e.currentTarget, v >= 0 ? () => patchBorder({ paddingCm: fromEdge ? Math.min(v, MAX_EDGE_CM) : v, paddings: undefined }) : null, () => distance().value); }} />
      </label>
      <label class="row">
        <span class="grow">{t().pageDecor.borderPages}</span>
        <select disabled={!decor.border} value={decor.border?.pages ?? 'all'}
          onchange={(e) => patchBorder({ pages: e.currentTarget.value === 'all' ? undefined : (e.currentTarget.value as PageBorder['pages']) })}>
          <option value="all">{t().pageDecor.borderPagesAll}</option>
          <option value="first">{t().pageDecor.borderPagesFirst}</option>
          <option value="rest">{t().pageDecor.borderPagesRest}</option>
        </select>
      </label>
    </fieldset>

    <fieldset>
      <legend>{t().pageDecor.watermark}</legend>
      <label class="row">
        <span class="grow">{t().pageDecor.watermarkText}</span>
        <input
          type="text"
          value={mark?.watermark?.text ?? ''}
          placeholder={t().pageDecor.watermarkHint}
          oninput={(e) => {
            const text = e.currentTarget.value;
            if (text) patchWatermark({ text });
            else if (mark?.watermark) setMark(null);
          }}
        />
      </label>
      <div class="row">
        <span class="grow">{t().pageDecor.watermarkColor}</span>
        <ColorPicker
          editor={null}
          currentColor={mark?.watermark?.color ?? DEFAULT_WATERMARK.color}
          defaultColor={mark?.watermark?.color ?? DEFAULT_WATERMARK.color}
          title={t().pageDecor.watermarkColor}
          chevronTitle={t().pageDecor.watermarkColor}
          disabled={!mark?.watermark}
          onApply={(c) => patchWatermark({ color: c })}
          onClear={() => patchWatermark({ color: DEFAULT_WATERMARK.color })}
        />
      </div>
      <label class="row">
        <span class="grow">{t().pageDecor.watermarkAngle}</span>
        <input type="number" min="-180" max="180" step="5" disabled={!mark?.watermark}
          value={mark?.watermark?.angle ?? DEFAULT_WATERMARK.angle} onchange={(e) => patchWatermark({ angle: num(e) })} />
      </label>
      <label class="row">
        <span class="grow">{t().pageDecor.watermarkTransparency}</span>
        <input type="number" min="0" max="100" step="5" disabled={!mark?.watermark}
          value={mark?.watermark?.transparency ?? DEFAULT_WATERMARK.transparency} onchange={(e) => patchWatermark({ transparency: num(e) })} />
      </label>
    </fieldset>

    <fieldset>
      <legend>{t().pageDecor.pictureMark}</legend>
      <div class="row">
        <span class="grow">{mark?.picture ? t().pageDecor.pictureChosen : t().pageDecor.pictureNone}</span>
        <label class="pick">
          {t().pageDecor.pictureChoose}
          <input type="file" accept="image/png,image/jpeg,image/gif" onchange={pickPicture} />
        </label>
        <button class="pick" disabled={!mark?.picture} onclick={() => setMark(null)}>{t().pageDecor.pictureRemove}</button>
      </div>
      <label class="row">
        <span class="grow">{t().pageDecor.pictureScale}</span>
        <select disabled={!mark?.picture} value={mark?.picture?.scale ?? 0}
          onchange={(e) => patchPicture({ scale: Number(e.currentTarget.value) })}>
          {#each PICTURE_MARK_SCALES as s}
            <option value={s}>{scaleLabel(s)}</option>
          {/each}
        </select>
      </label>
      <label class="row">
        <input type="checkbox" disabled={!mark?.picture} checked={mark?.picture?.washout ?? true}
          onchange={(e) => patchPicture({ washout: e.currentTarget.checked })} />
        <span class="grow">{t().pageDecor.pictureWashout}</span>
      </label>
    </fieldset>

    <div class="actions">
      <button class="reset" onclick={() => { setBorder(null); setMark(null); decor = { ...EMPTY_PAGE_DECOR }; }}>{t().pageDecor.clear}</button>
      <span class="spacer"></span>
      <button class="primary" onclick={() => (open = false)}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 380px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  fieldset { min-width: 0; border: 1px solid var(--color-border); border-radius: var(--radius); padding: 8px 10px 10px; }
  legend { color: var(--color-text-muted); padding: 0 4px; }

  .row { display: flex; align-items: center; gap: 8px; padding: 3px 0; }
  .row .grow { flex: 1; color: var(--color-text-muted); }
  .row span { color: var(--color-text-muted); }
  .sides { width: 20px; height: 26px; padding: 3px; background: #fff; border: 1px solid var(--color-border); }
  .sides span { display: block; box-sizing: border-box; height: 100%; }
  .row label.grow { display: flex; align-items: center; gap: 8px; }

  input[type='text'], input[type='number'] {
    height: 26px;
    width: 130px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  select {
    height: 26px;
    min-width: 130px;
    padding-inline-start: 6px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
  }
  .pick {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 3px 10px;
    font: inherit;
    cursor: pointer;
  }
  .pick:hover:not(:disabled) { background: var(--color-btn-hover); }
  .pick input[type='file'] { display: none; }
  input:disabled, select:disabled, .pick:disabled { opacity: 0.5; }

  .actions { display: flex; align-items: center; gap: 8px; }
  .spacer { flex: 1; }

  .actions button {
    border: 1px solid var(--color-primary);
    border-radius: var(--radius);
    background: var(--color-primary);
    color: #fff;
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions .reset {
    border-color: var(--color-border);
    background: var(--color-surface);
    color: var(--color-text-muted);
  }
  .actions .reset:hover { background: var(--color-btn-hover); }
</style>
