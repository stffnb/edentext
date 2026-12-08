<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { WrapMode } from '../editor/extensions/image';
  import type { ShapeKind, TextBoxAttrs, TextVAlign } from '../editor/extensions/textBox';
  import FrameMenus from './toolbar/FrameMenus.svelte';
  import Icon from './ribbon/Icon.svelte';
  import { WRAP_CHOICES, setFrameWrap, wrapChoice, wrapLabel, type WrapChoice } from './frameCommands';
  import ColorPicker from './ColorPicker.svelte';
  import ShapePicker from './ShapePicker.svelte';
  import BorderWidthBox from './BorderWidthBox.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { keepInView } from './toolbar/island';
  import { findTextBox } from '../editor/extensions/textBox';
  import { DRAWN_WARPS, isDrawnWarp, warpBoxAttrs, type TextWarp } from '../utils/textWarp';

  let {
    editor,
    top,
    left,
    wrap,
    inFront,
    wrapAlign,
    shapeKind,
    fillColor,
    strokeColor,
    strokeWidthPt,
    textVertical,
    textVAlign = 'top',
    wrapDist = null,
    tick,
  }: {
    editor: Editor | null;
    top: number;
    left: number;
    wrap: WrapMode;
    inFront: boolean;
    wrapAlign: string | null;
    shapeKind: ShapeKind;
    fillColor: string | null;
    strokeColor: string | null;
    strokeWidthPt: number;
    textVertical: boolean | 'up';
    textVAlign?: TextVAlign;
    wrapDist?: unknown;
    tick: number;
  } = $props();

  const VALIGNS: { key: TextVAlign; icon: 'alignTop' | 'alignMiddle' | 'alignBottom'; label: () => string }[] = [
    { key: 'top', icon: 'alignTop', label: () => t().textBox.vAlignTop },
    { key: 'middle', icon: 'alignMiddle', label: () => t().textBox.vAlignMiddle },
    { key: 'bottom', icon: 'alignBottom', label: () => t().textBox.vAlignBottom },
  ];

  // The box's warp (WordArt), read as the selection stands.
  const warpBox = $derived(tick >= 0 && editor ? findTextBox(editor.state)?.node.attrs ?? null : null);
  const textWarp = $derived((warpBox?.textWarp ?? null) as TextWarp | null);

  let fillOpen = $state(false);
  let strokeOpen = $state(false);

  function set(attrs: Partial<TextBoxAttrs>) {
    editor?.chain().focus().setTextBoxAttrs(attrs).run();
  }

  // As on an image: the two run-through entries are one mode told apart by inFront.
  const wrapModes = WRAP_CHOICES;
  const activeWrap = $derived(wrapChoice(wrap, inFront));
  const setWrap = (m: WrapChoice) => setFrameWrap(editor, 'shape', m, wrap);
  const wrapTitle = (m: WrapChoice) => wrapLabel('shape', m);

  // Where the box sits across the band it spans. Only a band-wrapped box has such a
  // choice of its own: a side wrap names the side, and a box in the line is a character
  // its paragraph places — there the ordinary paragraph alignment does it, as on a
  // picture, so a second control here would only be the same thing under a frame icon.
  const alignModes = ['left', 'center', 'right'] as const;
  const alignable = $derived(wrap === 'topBottom');
  const current = $derived(wrapAlign ?? 'left');
  function alignTitle(a: (typeof alignModes)[number]): string {
    return a === 'left' ? t().textBox.alignLeft
      : a === 'center' ? t().textBox.alignCenter
      : t().textBox.alignRight;
  }
  // An imported box placed by coordinate keeps that x over any alignment, so picking
  // one drops it.
  function setAlign(a: (typeof alignModes)[number]) {
    set({ wrapAlign: a === 'left' ? null : a, wrapOffset: null });
  }

  const strokeWidths = [0.5, 1, 2.25];
</script>

<div
  class="tb-toolbar ui-zoom"
  use:keepInView={[left, top]}
  style="top: calc({top}px / var(--zoomed, 1)); left: calc({left}px / var(--zoomed, 1));"
  role="toolbar"
  tabindex="-1"
  aria-label={t().textBox.toolbar}
  onmousedown={(e) => {
    // Keep the box selection/caret; buttons work via click.
    if ((e.target as HTMLElement).closest('select, input') === null) e.preventDefault();
  }}
>
  {#each wrapModes as m}
    <button
      class="tb-btn"
      class:active={activeWrap === m}
      title={wrapTitle(m)}
      data-cmd={`wrap-${m}`}
      aria-label={wrapTitle(m)}
      aria-pressed={activeWrap === m}
      onclick={() => setWrap(m)}
    >
      {#if m === 'inline'}
        <svg width="22" height="22" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <line x1="2.5" y1="3" x2="15.5" y2="3" stroke="currentColor" stroke-width="1.2" />
          <line x1="2.5" y1="12" x2="5.5" y2="12" stroke="currentColor" stroke-width="1.2" />
          <rect x="6.5" y="6" width="5" height="6" rx="1" fill="currentColor" />
          <line x1="12.5" y1="12" x2="15.5" y2="12" stroke="currentColor" stroke-width="1.2" />
          <line x1="2.5" y1="15" x2="15.5" y2="15" stroke="currentColor" stroke-width="1.2" />
        </svg>
      {:else if m === 'left'}
        <svg width="22" height="22" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <line x1="2.5" y1="3" x2="15.5" y2="3" stroke="currentColor" stroke-width="1.2" />
          <rect x="2.5" y="6" width="6" height="6" rx="1" fill="currentColor" />
          <line x1="10" y1="7" x2="15.5" y2="7" stroke="currentColor" stroke-width="1.2" />
          <line x1="10" y1="10" x2="15.5" y2="10" stroke="currentColor" stroke-width="1.2" />
          <line x1="2.5" y1="15" x2="15.5" y2="15" stroke="currentColor" stroke-width="1.2" />
        </svg>
      {:else if m === 'right'}
        <svg width="22" height="22" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <line x1="2.5" y1="3" x2="15.5" y2="3" stroke="currentColor" stroke-width="1.2" />
          <rect x="9.5" y="6" width="6" height="6" rx="1" fill="currentColor" />
          <line x1="2.5" y1="7" x2="8" y2="7" stroke="currentColor" stroke-width="1.2" />
          <line x1="2.5" y1="10" x2="8" y2="10" stroke="currentColor" stroke-width="1.2" />
          <line x1="2.5" y1="15" x2="15.5" y2="15" stroke="currentColor" stroke-width="1.2" />
        </svg>
      {:else if m === 'behind'}
        <svg width="22" height="22" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <rect x="5" y="4.5" width="8" height="9" rx="1" stroke="currentColor" stroke-width="1.2" opacity="0.45" />
          <line x1="2.5" y1="6" x2="15.5" y2="6" stroke="currentColor" stroke-width="1.2" />
          <line x1="2.5" y1="9" x2="15.5" y2="9" stroke="currentColor" stroke-width="1.2" />
          <line x1="2.5" y1="12" x2="15.5" y2="12" stroke="currentColor" stroke-width="1.2" />
        </svg>
      {:else if m === 'front'}
        <svg width="22" height="22" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <line x1="2.5" y1="6" x2="15.5" y2="6" stroke="currentColor" stroke-width="1.2" opacity="0.45" />
          <line x1="2.5" y1="9" x2="15.5" y2="9" stroke="currentColor" stroke-width="1.2" opacity="0.45" />
          <line x1="2.5" y1="12" x2="15.5" y2="12" stroke="currentColor" stroke-width="1.2" opacity="0.45" />
          <rect x="5" y="4.5" width="8" height="9" rx="1" fill="currentColor" />
        </svg>
      {:else}
        <svg width="22" height="22" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <line x1="2.5" y1="3" x2="15.5" y2="3" stroke="currentColor" stroke-width="1.2" />
          <rect x="6" y="6" width="6" height="6" rx="1" fill="currentColor" />
          <line x1="2.5" y1="15" x2="15.5" y2="15" stroke="currentColor" stroke-width="1.2" />
        </svg>
      {/if}
    </button>
  {/each}

  {#if alignable}
    <span class="tb-sep"></span>

    {#each alignModes as a}
      <button
        class="tb-btn"
        class:active={current === a}
        title={alignTitle(a)}
        aria-label={alignTitle(a)}
        aria-pressed={current === a}
        onclick={() => setAlign(a)}
      >
        <svg width="22" height="22" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <line x1="2.5" y1="3" x2="15.5" y2="3" stroke="currentColor" stroke-width="1.2" />
          <rect x={a === 'left' ? 2.5 : a === 'center' ? 6 : 9.5} y="6" width="6" height="6" rx="1" fill="currentColor" />
          <line x1="2.5" y1="15" x2="15.5" y2="15" stroke="currentColor" stroke-width="1.2" />
        </svg>
      </button>
    {/each}
  {/if}

  <span class="tb-sep"></span>

  <button
    class="tb-btn"
    class:active={textVertical === true}
    title={t().textBox.verticalText}
    data-cmd="verticalText"
    aria-pressed={textVertical === true}
    onclick={() => set({ textVertical: textVertical !== true })}
  >
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M6.5 3.5h5M9 3.5v11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
      <path d="M14.5 6.5v5M12.6 9.6 14.5 11.5l1.9-1.9" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </button>
  <button
    class="tb-btn"
    class:active={textVertical === 'up'}
    title={t().textBox.verticalTextUp}
    data-cmd="verticalTextUp"
    aria-pressed={textVertical === 'up'}
    onclick={() => set({ textVertical: textVertical === 'up' ? false : 'up' })}
  >
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M6.5 3.5h5M9 3.5v11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
      <path d="M14.5 11.5v-5M12.6 8.4 14.5 6.5l1.9 1.9" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </button>
  <select class="tb-warp" data-cmd="textWarp" title={t().textBox.textWarp} aria-label={t().textBox.textWarp} value={textWarp ?? 'none'}
    onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; if (v !== 'other') set(warpBoxAttrs(v === 'none' ? null : v as TextWarp, warpBox?.width, warpBox?.height)); }}>
    {#each ['none', ...DRAWN_WARPS] as const as w}<option value={w}>{t().textBox.textWarps[w]}</option>{/each}
    {#if textWarp && !isDrawnWarp(textWarp)}<option value={textWarp}>{t().textBox.textWarps.other}</option>{/if}
  </select>

  {#each VALIGNS as v}
    <button
      class="tb-btn"
      class:active={textVAlign === v.key}
      title={v.label()}
      aria-label={v.label()}
      aria-pressed={textVAlign === v.key}
      data-cmd={`textAlign-${v.icon.slice(5)}`}
      onclick={() => set({ textVAlign: v.key })}
    ><Icon name={v.icon} size={16} /></button>
  {/each}

  <span class="cmd" data-cmd="shape"><ShapePicker value={shapeKind} onPick={(k) => set({ shapeKind: k })} compact /></span>

  <span class="tb-sep"></span>

  <span class="cmd" data-cmd="fillColor"><ColorPicker
    {editor}
    bind:open={fillOpen}
    currentColor={fillColor}
    defaultColor="#FFFFFF"
    title={t().textBox.fillColor}
    chevronTitle={t().textBox.chooseFillColor}
    clearLabel={t().textBox.noFill}
    onOpen={() => (strokeOpen = false)}
    onApply={(c) => set({ fillColor: c })}
    onClear={() => set({ fillColor: null })}
  >
    {#snippet icon()}
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M7.5 2.5l6 6-5 5a1.4 1.4 0 0 1-2 0l-4-4a1.4 1.4 0 0 1 0-2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M7.5 2.5L6 1" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        <path d="M15 12c0 1-.7 2-1.5 2S12 13 12 12c0-.8 1.5-2.3 1.5-2.3S15 11.2 15 12z" fill="currentColor" stroke="none"/>
      </svg>
    {/snippet}
  </ColorPicker></span>

  <span class="cmd" data-cmd="borderColor"><ColorPicker
    {editor}
    bind:open={strokeOpen}
    currentColor={strokeColor}
    defaultColor="#000000"
    title={t().textBox.borderColor}
    chevronTitle={t().textBox.chooseBorderColor}
    clearLabel={t().textBox.noBorder}
    onOpen={() => (fillOpen = false)}
    onApply={(c) => set({ strokeColor: c })}
    onClear={() => set({ strokeColor: null })}
  >
    {#snippet icon()}
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <rect x="3" y="3" width="12" height="12" rx="1" stroke="currentColor" stroke-width="1.6" />
        <rect x="6.5" y="6.5" width="5" height="5" stroke="currentColor" stroke-width="0.9" stroke-dasharray="1.6 1.2" />
      </svg>
    {/snippet}
  </ColorPicker></span>

  <span class="cmd" data-cmd="borderWidth"><BorderWidthBox value={String(strokeWidthPt)} presets={strokeWidths} none={false} style="flex: none; width: 4.5rem; height: 1.7rem"
    onChange={(w) => set({ strokeWidthPt: Number(w) })} /></span>

  <span class="tb-sep"></span>

  <FrameMenus {editor} {tick} kind="shape" {wrap} {wrapDist} />
</div>

<style>
  .tb-warp { max-width: 9em; font: inherit; font-size: 12px; }
  .tb-toolbar {
    --toolbar-btn-size: 1.7rem;
    position: absolute;
    transform: translateY(calc(-100% - 6px));
    z-index: 150;
    display: flex;
    /* Wider than the window (a large interface size): it wraps rather than running off. */
    flex-wrap: wrap;
    max-width: calc(100vw / var(--zoomed, 1) - 16px);
    align-items: center;
    gap: 1px;
    padding: 3px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
  }

  .tb-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.7rem;
    height: 1.7rem;
    min-width: unset;
    padding: 0;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }

  .tb-btn:hover {
    background: var(--color-btn-hover);
  }

  .tb-btn.active {
    background: var(--color-btn-active, var(--color-btn-hover));
    color: var(--color-accent, #3b82f6);
  }

  .cmd { display: contents; }

  .tb-sep {
    width: 1px;
    height: 1.1rem;
    margin: 0 3px;
    background: var(--color-border);
  }

</style>
