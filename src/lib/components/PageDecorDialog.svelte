<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import {
    DEFAULT_EDGE_CM, DEFAULT_PAGE_BORDER, DEFAULT_WATERMARK, EMPTY_PAGE_DECOR, MAX_EDGE_CM, PICTURE_MARK_SCALES, normalizePageDecor, readBorder, restyleBorder,
    type BorderSide, type PageBorder, type PageDecor, type PageMark, type PictureMark, type Watermark,
  } from '../storage/pageDecor';
  import { t } from '../i18n/i18n.svelte';
  import { lengthAttrs, readLength, withUnit } from '../i18n/lengthUnit.svelte';
  import type { HfSet } from '../storage/headerFooter';
  import { dropOwn } from '../storage/sectionLook';
  import { imageSizeCm } from '../import/imageFormats';
  import { changeMark, shownMark } from '../storage/pageMarks';
  import { addStep, type KeyedSteps } from '../editor/draft';
  import { flushPending, landStates } from '../editor/extensions/stateHistory';
  import { between, commitTick, commitTyped, pickedIn, tickOf } from '../utils/fieldCommit';
  import { insertingPicture } from '../utils/insertingPicture.svelte';
  import { readPicture } from '../utils/pictureData';
  import { tellUnreadable } from './pictureFile';
  import DraftDialog from './DraftDialog.svelte';
  import ColorPicker from './ColorPicker.svelte';

  // LibreOffice's Format ▸ Page Style ▸ Area and Borders plus its Format ▸ Watermark,
  // in one panel — all three decorate the page and all three ride the page layout.
  let { open = $bindable(false), editor, decor = $bindable(EMPTY_PAGE_DECOR), sections = $bindable([]) }: {
    open?: boolean;
    /** The text that gets the keys back on OK. */
    editor: Editor | null;
    decor?: PageDecor;
    /** The later sections, whose own borders give way to one set here, their watermarks to a first one. */
    sections?: HfSet[];
  } = $props();

  // The colour a page background starts at, LibreOffice's own first "recent" yellow.
  const DEFAULT_BACKGROUND = '#FFFFCC';

  // One step per changed field, run on what the document has now: once for what the fields
  // show, once more to apply.
  type Look = { decor: PageDecor; sections: HfSet[] };
  type Step = (look: Look) => Look;
  const NONE: Look = { decor: EMPTY_PAGE_DECOR, sections: [] };
  let base = $derived<Look>(open ? { decor: $state.snapshot(decor) as PageDecor, sections: $state.snapshot(sections) as HfSet[] } : NONE);
  let steps = $state.raw<KeyedSteps<Step>>([]);
  const made = (list: KeyedSteps<Step>) => list.reduce((look, s) => s.step(look), base);
  const compared = (look: Look) => JSON.stringify([normalizePageDecor(look.decor), look.sections.map((s) => [s.border, s.marks])]);
  let draft = $derived(made(steps));
  let changed = $derived(compared(draft) !== compared(base));
  const put = (key: string, step: Step, instead?: string) =>
    (steps = addStep(steps.filter((s) => s.key !== instead), key, step, (list) => compared(made(list))));

  function apply(focus: boolean) {
    const next = draft;
    flushPending();
    decor = next.decor;
    if (next.sections !== base.sections) sections = next.sections;
    landStates();
    if (focus) editor?.commands.focus(null, { scrollIntoView: false });
  }

  const setBackground = (color: string | null) => put('background', (look) => ({ ...look, decor: { ...look.decor, background: color } }));

  const border = $derived(draft.decor.border);
  // A changed border is every section's; one left as it is leaves the sections theirs.
  const bordered = (change: (was: PageBorder | null) => PageBorder | null): Step => (look) => {
    const next = readBorder(change(look.decor.border));
    return JSON.stringify(next) === JSON.stringify(readBorder(look.decor.border)) ? look
      : { decor: { ...look.decor, border: next }, sections: dropOwn(look.sections, 'border') };
  };
  const patchBorder = (key: string, next: Partial<PageBorder>) => put(key, bordered((b) => b && { ...b, ...next }));
  // A width or colour goes to the sides that are there.
  const restyle = (key: string, next: Partial<BorderSide>) => put(key, bordered((b) => b && restyleBorder(b, next)));

  // Blank where the sides that have a line differ in it.
  const width = $derived.by(() => {
    const four = border?.sides?.map((s) => s?.widthPt);
    return four && new Set(four.filter(Boolean)).size > 1 ? { value: '', placeholder: '–', title: four.map((v) => v ?? '–').join(' / ') }
      : { value: String(border?.widthPt ?? DEFAULT_PAGE_BORDER.widthPt) };
  });
  // The sides as they are, where they differ, for the small page beside the checkbox.
  const sidesCss = $derived(border?.sides?.map((s, i) =>
    `border-${['top', 'right', 'bottom', 'left'][i]}: ${s ? `${Math.min(4, Math.max(1, s.widthPt))}px ${s.line ?? 'solid'} ${s.color}` : 'none'}`).join('; '));

  const fromEdge = $derived(border?.from === 'page');
  const maxDistance = $derived(fromEdge ? MAX_EDGE_CM : 5);
  const distanceAttrs = (cm: number) => lengthAttrs(cm, 0, maxDistance);
  // Blank where a file's four distances differ; one typed here goes all round.
  const distance = $derived.by(() => {
    const four = border?.paddings;
    return four ? { ...distanceAttrs(four[0]), value: '', placeholder: '–', title: four.map((cm) => distanceAttrs(cm).value).join(' / ') }
      : distanceAttrs(border?.paddingCm ?? DEFAULT_PAGE_BORDER.paddingCm);
  });
  // The bound as the field shows it may round past the one in cm.
  const readDistance = (input: HTMLInputElement) => {
    const v = readLength(input);
    return v >= 0 && v <= maxDistance + 0.01 ? Math.min(v, maxDistance) : NaN;
  };
  // The two distances have nothing in common, so each starts at its own default.
  const measureFrom = (page: boolean) => put('from', bordered((b) => (!b || (b.from === 'page') === page ? b : {
    ...b, from: page ? 'page' : undefined, paddingCm: page ? DEFAULT_EDGE_CM : DEFAULT_PAGE_BORDER.paddingCm, paddings: undefined,
  })), 'distance');

  const mark = $derived(shownMark(draft.decor, draft.sections));
  // `change` answers undefined to leave the watermark as it is.
  const marked = (change: (was: PageMark | null) => PageMark | null | undefined): Step => (look) => {
    const next = change(shownMark(look.decor, look.sections));
    return next === undefined ? look : changeMark(look.decor, look.sections, next);
  };
  const patchWatermark = (key: string, next: Partial<Watermark>) => put(key, marked((m) => m?.watermark && { watermark: { ...m.watermark, ...next } }));
  // Drafted with every letter, so the dialog need not take the field for one still being typed in.
  // The size a file gave it fits its text: another text takes the size it has by itself.
  const setText = (text: string) => put('text', marked((m) => {
    if (!text) return m?.watermark ? null : undefined;
    const { widthPt, heightPt, trim, ...was } = m?.watermark ?? DEFAULT_WATERMARK;
    return { watermark: { ...was, ...(text === was.text ? { widthPt, heightPt, trim } : {}), text } };
  }));

  // A page has one watermark: a picture replaces the text one and the other way round.
  const patchPicture = (key: string, next: Partial<PictureMark>) => put(key, marked((m) => m?.picture && { picture: { ...m.picture, ...next } }));

  // The picture being read, which OK waits for; one still on its way when the dialog closes is dropped.
  let reading = $state.raw<object | null>(null);
  $effect(() => { if (!open) reading = null; });

  // Read at its own size (the resolution it states, else 96 dpi), Auto scale and washed out:
  // Word's defaults for a new picture watermark.
  async function pickPicture(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const mine = reading = {};
    const pic = await readPicture(file);
    if (mine !== reading) return;
    reading = null;
    if (!pic) { tellUnreadable([file]); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const own = imageSizeCm(bytes), px = imageSizeCm(bytes, true);
    const pt = own && px ? ((own.w / px.w) * 72) / 2.54 : 0.75;
    const picture = { src: pic.src, widthPt: pic.fileWidth * pt, heightPt: pic.fileHeight * pt, scale: 0, washout: true };
    put('picture', marked(() => ({ picture })));
  }
  function removePicture() {
    reading = null;
    put('picture', marked((m) => (m?.picture ? null : undefined)));
  }
  const scaleLabel = (s: number) => (s ? `${s} %` : t().pageDecor.pictureScaleAuto);

  function clear() {
    reading = null;
    steps = [];
    put('clear', (look) => ({ decor: EMPTY_PAGE_DECOR, sections: changeMark(look.decor, dropOwn(look.sections, 'border'), null).sections }));
  }
</script>

<DraftDialog bind:open title={t().pageDecor.title} {changed} waiting={!!reading} width="450px" minWidth="0" onapply={apply} onreset={() => (steps = [])}>
    <fieldset>
      <legend>{t().pageDecor.background}</legend>
      <div class="row">
        <label class="grow">
          <input
            type="checkbox"
            {...tickOf(!!draft.decor.background)}
            onchange={(e) => commitTick(e.currentTarget, !!draft.decor.background, (on) => setBackground(on ? (base.decor.background ?? DEFAULT_BACKGROUND) : null))}
          />
          <span>{t().pageDecor.useBackground}</span>
        </label>
        <ColorPicker
          editor={null}
          currentColor={draft.decor.background ?? null}
          defaultColor={draft.decor.background ?? DEFAULT_BACKGROUND}
          title={t().pageDecor.background}
          chevronTitle={t().pageDecor.background}
          onApply={setBackground}
          onClear={() => setBackground(null)}
        />
      </div>
    </fieldset>

    <fieldset>
      <legend>{t().pageDecor.border}</legend>
      <div class="row">
        <label class="grow">
          <input
            type="checkbox"
            {...tickOf(!!border)}
            onchange={(e) => commitTick(e.currentTarget, !!border, (on) => put('border', bordered((b) => (on ? (b ?? DEFAULT_PAGE_BORDER) : null))))}
          />
          <span>{t().pageDecor.useBorder}</span>
        </label>
        {#if sidesCss}<span class="sides" aria-hidden="true"><span style={sidesCss}></span></span>{/if}
        <ColorPicker
          editor={null}
          currentColor={border?.color ?? DEFAULT_PAGE_BORDER.color}
          defaultColor={border?.color ?? DEFAULT_PAGE_BORDER.color}
          title={t().pageDecor.border}
          chevronTitle={t().pageDecor.border}
          disabled={!border}
          onApply={(c) => restyle('borderColor', { color: c })}
          onClear={() => restyle('borderColor', { color: DEFAULT_PAGE_BORDER.color })}
        />
      </div>
      <label class="row">
        <span class="grow">{t().pageDecor.borderWidth}</span>
        <input type="number" min="0.25" max="20" step="0.25" disabled={!border}
          {...width} onchange={(e) => commitTyped(e.currentTarget, width.value, between(0.25, 20), String, (widthPt) => restyle('width', { widthPt }))} />
      </label>
      <label class="row">
        <span class="grow">{t().pageDecor.borderFrom}</span>
        <select disabled={!border} value={border?.from ?? 'text'} onchange={(e) => measureFrom(pickedIn(e, border?.from ?? 'text') === 'page')}>
          <option value="text">{t().pageDecor.borderFromText}</option>
          <option value="page">{t().pageDecor.borderFromPage}</option>
        </select>
      </label>
      <label class="row">
        <span class="grow">{withUnit(fromEdge ? t().pageDecor.borderEdgeDistance : t().pageDecor.borderPadding)}</span>
        <input type="number" {...distance} disabled={!border}
          onchange={(e) => { const el = e.currentTarget; commitTyped(el, String(distance.value), () => readDistance(el), (cm) => String(distanceAttrs(cm).value), (paddingCm) => patchBorder('distance', { paddingCm, paddings: undefined })); }} />
      </label>
      <label class="row">
        <span class="grow">{t().pageDecor.borderPages}</span>
        <select disabled={!border} value={border?.pages ?? 'all'}
          onchange={(e) => { const v = pickedIn(e, border?.pages ?? 'all'); patchBorder('pages', { pages: v === 'all' ? undefined : (v as PageBorder['pages']) }); }}>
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
          oninput={(e) => { e.stopPropagation(); setText(e.currentTarget.value); }}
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
          onApply={(c) => patchWatermark('color', { color: c })}
          onClear={() => patchWatermark('color', { color: DEFAULT_WATERMARK.color })}
        />
      </div>
      <label class="row">
        <span class="grow">{t().pageDecor.watermarkAngle}</span>
        <input type="number" min="-180" max="180" step="5" disabled={!mark?.watermark}
          value={mark?.watermark?.angle ?? DEFAULT_WATERMARK.angle}
          onchange={(e) => commitTyped(e.currentTarget, String(mark?.watermark?.angle), between(-180, 180), String, (angle) => patchWatermark('angle', { angle }))} />
      </label>
      <label class="row">
        <span class="grow">{t().pageDecor.watermarkTransparency}</span>
        <input type="number" min="0" max="100" step="5" disabled={!mark?.watermark}
          value={mark?.watermark?.transparency ?? DEFAULT_WATERMARK.transparency}
          onchange={(e) => commitTyped(e.currentTarget, String(mark?.watermark?.transparency), between(0, 100), String, (transparency) => patchWatermark('transparency', { transparency }))} />
      </label>
    </fieldset>

    <fieldset>
      <legend>{t().pageDecor.pictureMark}</legend>
      <div class="row">
        <span class="grow">{reading && insertingPicture() ? t().status.busy.picture : mark?.picture ? t().pageDecor.pictureChosen : t().pageDecor.pictureNone}</span>
        <label class="pick">
          {t().pageDecor.pictureChoose}
          <input type="file" accept="image/png,image/jpeg,image/gif" onchange={pickPicture} />
        </label>
        <button class="pick" disabled={!mark?.picture} onclick={removePicture}>{t().pageDecor.pictureRemove}</button>
      </div>
      <label class="row">
        <span class="grow">{t().pageDecor.pictureScale}</span>
        <select disabled={!mark?.picture} value={mark?.picture?.scale ?? 0}
          onchange={(e) => patchPicture('scale', { scale: Number(pickedIn(e, String(mark?.picture?.scale ?? 0))) })}>
          {#each PICTURE_MARK_SCALES as s}
            <option value={s}>{scaleLabel(s)}</option>
          {/each}
        </select>
      </label>
      <label class="row">
        <input type="checkbox" disabled={!mark?.picture} {...tickOf(mark?.picture?.washout ?? true)}
          onchange={(e) => commitTick(e.currentTarget, mark?.picture?.washout ?? true, (washout) => patchPicture('washout', { washout }))} />
        <span class="grow">{t().pageDecor.pictureWashout}</span>
      </label>
    </fieldset>

  {#snippet extra()}
    <button onclick={clear}>{t().pageDecor.clear}</button>
  {/snippet}
</DraftDialog>

<style>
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
</style>
