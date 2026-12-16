<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '../i18n/i18n.svelte';
  import { featuresCss, formatFeatures } from '../utils/fontFeatures';
  import { fontFeatureSupport } from '../fonts/fontFeatureSupport';

  // The OpenType features of a selection (Character dialog) or a style (Styles dialog):
  // each as `feats` shows it, undefined where runs differ; offered where the font has it,
  // all of them where its file is unknown, and always where the set holds it.
  let { feats, family, active, sample, previewExtra = '', hidden = false, onchange, extra }: {
    feats: Map<string, number | undefined>; family: string; active: boolean; sample: string;
    previewExtra?: string; hidden?: boolean; onchange: (change: Record<string, number | null> | null) => void; extra?: Snippet;
  } = $props();

  const featValue = (tag: string, byDefault = 0) => (feats.has(tag) ? feats.get(tag) : byDefault);
  const featOn = (tag: string, byDefault = 0) => (featValue(tag, byDefault) ?? 0) > 0;
  const featMixed = (tag: string) => feats.has(tag) && feats.get(tag) === undefined;
  const pairOf = (a: string, b: string) => (featMixed(a) || featMixed(b) ? '-' : feats.get(b) ? b : feats.get(a) ? a : '');
  let numberStyle = $derived(pairOf('lnum', 'onum'));
  let numberWidth = $derived(pairOf('pnum', 'tnum'));
  const SETS = Array.from({ length: 20 }, (_, i) => `ss${String(i + 1).padStart(2, '0')}`);
  let fontHas = $state<Set<string> | null>(null);
  $effect(() => {
    const name = family;
    fontHas = null;
    if (!active || !name) return;
    let live = true;
    void fontFeatureSupport(name).then((has) => { if (live) fontHas = has; });
    return () => { live = false; };
  });
  const offered = (...tags: string[]) => tags.some((tag) => !fontHas || fontHas.has(tag) || feats.has(tag));
  let sets = $derived(SETS.filter((tag) => offered(tag)));
  let offersAny = $derived(offered('liga', 'dlig', 'calt', 'hlig', 'smcp', 'lnum', 'onum', 'pnum', 'tnum', 'frac', 'zero', ...SETS));
  let previewStyle = $derived([`font-family: '${family || 'Liberation Serif'}'`,
    featuresCss(formatFeatures(new Map([...feats].filter((e): e is [string, number] => e[1] !== undefined)))),
    previewExtra].filter(Boolean).join('; '));
</script>

<div class="features" class:off={hidden}>
  {#snippet feat(tag: string, label: string, byDefault = 0)}
    <label class="check"><input type="checkbox" data-feature={tag} checked={featOn(tag, byDefault)} indeterminate={featMixed(tag)}
      onchange={(e) => onchange({ [tag]: e.currentTarget.checked ? 1 : byDefault ? 0 : null })} /><span>{label}</span></label>
  {/snippet}
  <div class="feature-checks">
    {#if offered('liga')}{@render feat('liga', t().characterDialog.featLigatures, 1)}{/if}
    {#if offered('dlig')}{@render feat('dlig', t().characterDialog.featDiscretionary)}{/if}
    {#if offered('calt')}{@render feat('calt', t().characterDialog.featContextual, 1)}{/if}
    {#if offered('hlig')}{@render feat('hlig', t().characterDialog.featHistorical)}{/if}
    {#if offered('smcp')}{@render feat('smcp', t().characterDialog.featSmallCaps)}{/if}
    {#if offered('frac')}{@render feat('frac', t().characterDialog.featFractions)}{/if}
    {#if offered('zero')}{@render feat('zero', t().characterDialog.featSlashedZero)}{/if}
    {@render extra?.()}
  </div>

  {#if offered('lnum', 'onum')}
    <label class="row newline"><span>{t().characterDialog.featNumberStyle}</span>
      <select data-feature="numForm" value={numberStyle} onchange={(e) => onchange({ lnum: e.currentTarget.value === 'lnum' ? 1 : null, onum: e.currentTarget.value === 'onum' ? 1 : null })}>
        {#if numberStyle === '-'}<option value="-">—</option>{/if}
        <option value="">{t().characterDialog.featDefault}</option>
        <option value="lnum">{t().characterDialog.featLining}</option>
        <option value="onum">{t().characterDialog.featOldStyle}</option>
      </select>
    </label>
  {/if}
  {#if offered('pnum', 'tnum')}
    <label class="row" class:newline={!offered('lnum', 'onum')}><span>{t().characterDialog.featNumberSpacing}</span>
      <select data-feature="numSpacing" value={numberWidth} onchange={(e) => onchange({ pnum: e.currentTarget.value === 'pnum' ? 1 : null, tnum: e.currentTarget.value === 'tnum' ? 1 : null })}>
        {#if numberWidth === '-'}<option value="-">—</option>{/if}
        <option value="">{t().characterDialog.featDefault}</option>
        <option value="pnum">{t().characterDialog.featProportional}</option>
        <option value="tnum">{t().characterDialog.featTabular}</option>
      </select>
    </label>
  {/if}

  {#if sets.length}
    <fieldset class="sets">
      <legend>{t().characterDialog.featStylisticSets}</legend>
      {#each sets as tag (tag)}
        <label class="check"><input type="checkbox" data-feature={tag} checked={featOn(tag)} indeterminate={featMixed(tag)} onchange={(e) => onchange({ [tag]: e.currentTarget.checked ? 1 : null })} /><span>{Number(tag.slice(2))}</span></label>
      {/each}
    </fieldset>
  {/if}

  <div class="preview-wrap">
    <span class="caption">{t().characterDialog.featPreview}</span>
    <div class="preview" dir="auto" style={previewStyle}>{sample}</div>
    <p class="hint">{fontHas && !offersAny ? t().characterDialog.featNone : fontHas ? t().characterDialog.featHintKnown : t().characterDialog.featHint}</p>
  </div>
  <div class="reset"><button disabled={!feats.size} onclick={() => onchange(null)}>{t().characterDialog.featReset}</button></div>
</div>

<style>
  /* Two equal columns, as the dialogs' other fields: a row of boxes would widen a dialog
     as wide as its content, so they take the columns too. */
  .features { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; align-content: start; }
  .off { visibility: hidden; }
  .newline { grid-column: 1; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; white-space: nowrap; color: var(--color-text-muted); }
  .row select {
    max-width: 200px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .feature-checks { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 20px; }
  .check { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .sets { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(10, auto); gap: 4px 10px; border: 1px solid var(--color-border); border-radius: var(--radius); padding: 6px 10px 8px; margin: 0; }
  .sets legend { color: var(--color-text-muted); padding: 0 4px; }
  .preview-wrap { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 4px; }
  .preview-wrap .caption, .hint { color: var(--color-text-muted); }
  .hint { margin: 0; font-size: 0.8rem; }
  .preview { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-page-bg, #fff); color: var(--color-page-text, #000);
    padding: 8px 12px; font-size: 22px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 520px; }
  .reset { grid-column: 1 / -1; display: flex; justify-content: flex-end; }
  .reset button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 4px 12px; font: inherit; cursor: pointer; }
  .reset button:disabled { opacity: 0.5; cursor: default; }
  @media (max-width: 600px) {
    .features, .feature-checks { grid-template-columns: 1fr; }
    .row > span { white-space: normal; }
  }
</style>
