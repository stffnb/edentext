<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import Icon from '../Icon.svelte';
  import { anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { blockStyleName } from '../../../editor/extensions/paragraphStyle';
  import { activeCharacterStyle } from '../../../editor/extensions/characterStyle';
  import { DEFAULT_STYLE, fontPairDeclarations, headingStyleName, resolveStyle, visibleStyles, type StyleFamily } from '../../../styles/styleSheet';
  import { MAX_HEADING_LEVEL } from '../../../styles/headings';
  import { normalizeColor } from '../../../utils/color';
  import { showAllStyles, styleSheet, toggleAllStyles } from '../../../styles/sheet.svelte';
  import { styleLabel, t } from '../../../i18n/i18n.svelte';
  import { shortcutHint, type ShortcutId } from '../../../editor/shortcuts';

  let { editor, tick, onManageStyles }: {
    editor: Editor | null;
    tick: number;
    onManageStyles?: (family: StyleFamily) => void;
  } = $props();

  const ID = 'styleGallery';

  let sheet = $derived(styleSheet());

  let current = $derived.by<string>(() => {
    if (tick < 0 || !editor) return DEFAULT_STYLE;
    return blockStyleName(editor.state.selection.$from.parent as never);
  });

  let paraStyles = $derived(visibleStyles(sheet, showAllStyles(), current));

  let currentChar = $derived.by<string | null>(() => {
    if (tick < 0 || !editor) return null;
    return activeCharacterStyle(editor.state as never);
  });

  let charStyles = $derived(visibleStyles(sheet, showAllStyles(), currentChar, 'character'));

  // Only the styles the Shortcuts extension binds carry a hint.
  function styleShortcut(name: string): string | undefined {
    if (name === DEFAULT_STYLE) return shortcutHint('styleStandard');
    const level = sheet.paragraph[name]?.outlineLevel;
    if (!level || level > MAX_HEADING_LEVEL || name !== headingStyleName(level)) return undefined;
    return shortcutHint(`heading${level}` as ShortcutId);
  }

  // Previews the style at 1px per pt. A tile takes 21 as its ceiling — measured:
  // the widest four letters at that size still clear its inner width — and a menu
  // row keeps the smaller one, since it also carries a shortcut hint.
  function tileStyle(name: string, max = 15, family: StyleFamily = 'paragraph'): string {
    const s = resolveStyle(sheet, name, family);
    const pt = s.text.fontSizePt ?? 12;
    return `font-size: ${Math.min(max, Math.max(Math.min(13, max), pt))}px;`
      + `font-weight: ${s.text.bold ? 700 : 400};`
      + `font-style: ${s.text.italic ? 'italic' : 'normal'};`
      // The editor's own stack, so a missing family shows the substitute the page renders.
      + fontPairDeclarations(s.text.fontFamily, s.text.fontFamilyAsian).map((d) => `${d};`).join('')
      + (normalizeColor(s.text.color) ? `color: ${normalizeColor(s.text.color)};` : '');
  }

  // The strip shows a handful of tiles; the caret's style stays among them.
  let strip = $state<HTMLElement>();
  $effect(() => {
    const at = paraStyles.findIndex((s) => s.name === current);
    const tile = strip?.children[at];
    if (!strip || !tile) return;
    const box = strip.getBoundingClientRect(), own = tile.getBoundingClientRect();
    if (own.left < box.left) strip.scrollLeft -= box.left - own.left;
    else if (own.right > box.right) strip.scrollLeft += own.right - box.right;
  });

  function apply(name: string) {
    closeMenu();
    if (!editor) return;
    const level = sheet.paragraph[name]?.outlineLevel;
    // The header/footer schema has no heading node.
    if (level && !editor.schema.nodes.heading) return;
    editor.commands.setParagraphStyle(name);
  }

  function applyChar(name: string) {
    closeMenu();
    if (!editor) return;
    // Clicking the active one removes it, like a toggle.
    if (currentChar === name) editor.chain().focus().unsetCharacterStyle().run();
    else editor.chain().focus().setCharacterStyle(name).run();
  }
</script>

<div class="gallery-wrap" use:clickOutside={ID}>
  <div class="gallery-strip" bind:this={strip}>
    {#each paraStyles as s}
      <button
        class="tile"
        data-cmd={`style-${s.name}`}
        data-style={s.name}
        class:active={current === s.name}
        onclick={() => apply(s.name)}
        title={styleShortcut(s.name) ? `${styleLabel(s.name)} (${styleShortcut(s.name)})` : styleLabel(s.name)}
        aria-pressed={current === s.name}
      >
        <span class="tile-sample" style={tileStyle(s.name, 21)}>{t().styles.sample}</span>
        <span class="tile-name">{styleLabel(s.name)}</span>
      </button>
    {/each}
  </div>
  <!-- The panel anchors to its parent, so it hangs off this button rather than the
       stretched wrapper — whose right edge is the ribbon's, a strip away. -->
  <div class="gallery-more-wrap">
    <button class="gallery-more" onclick={() => toggleMenu(ID)} title={t().toolbar.styles.title} aria-haspopup="menu" aria-expanded={isMenuOpen(ID)}>
      <Icon name="chevronDown" size={10} />
    </button>
    {#if isMenuOpen(ID)}
      <div class="ribbon-menu gallery-menu" use:anchored={'right'} role="menu">
        <div class="menu-scroll">
          <div class="rb-menu-label">{t().toolbar.styles.title}</div>
          {#each paraStyles as s}
            <button data-style={s.name} class:selected={current === s.name} style={tileStyle(s.name)} onclick={() => apply(s.name)}>
              {styleLabel(s.name)}
              {#if styleShortcut(s.name)}<span class="menu-key">{styleShortcut(s.name)}</span>{/if}
            </button>
          {/each}
          <button class="show-all" class:selected={showAllStyles()} aria-pressed={showAllStyles()} onclick={toggleAllStyles}>
            {t().styles.showAll}
          </button>
          {#if charStyles.length}
            <div class="rb-menu-label">{t().styles.characterStyles}</div>
            {#each charStyles as c}
              <button data-style={c.name} data-family="character" class:selected={currentChar === c.name} style={tileStyle(c.name, 15, 'character')} onclick={() => applyChar(c.name)}>{styleLabel(c.name)}</button>
            {/each}
          {/if}
        </div>
        <button class="rb-menu-foot" onclick={() => { closeMenu(); onManageStyles?.('paragraph'); }}>{t().styles.manage}</button>
      </div>
    {/if}
  </div>
</div>

<style>
  /* The group centres its controls; a gallery tile is Word's full-height card, so
     it opts out and fills the band instead — short of the group label, which a
     tile edge would otherwise sit straight on top of. */
  .gallery-wrap {
    position: relative;
    display: flex;
    align-items: stretch;
    align-self: stretch;
    flex: 1;
    min-width: 0;
    gap: 3px;
    margin: 2px 0 5px;
  }

  /* Scrolls rather than wrapping, so the group keeps the band's fixed height. */
  .gallery-strip {
    display: flex;
    align-items: stretch;
    gap: 3px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .gallery-strip::-webkit-scrollbar { display: none; }

  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    /* Holds the longest style name in either locale, so a numbered family keeps the
       number that distinguishes it: 'Überschrift 4' measures 58.4px. */
    width: 72px;
    border: 1px solid var(--w-border);
    border-radius: 4px;
    background: var(--w-surface);
    padding: 4px;
    cursor: pointer;
    overflow: hidden;
  }

  .tile:hover:not(:disabled) { border-color: var(--w-accent); background: var(--w-hover); }
  .tile:disabled, .gallery-more:disabled { opacity: 0.4; cursor: default; }
  .tile.active { border-color: var(--w-accent); background: var(--w-accent-soft, #e8f1fb); }

  /* Takes the height the name leaves over and centres the sample in it, so the
     name stays on the tile's bottom edge whatever the sample's size. */
  .tile-sample {
    display: flex;
    align-items: center;
    flex: 1;
    line-height: 1.1;
    white-space: nowrap;
    color: var(--w-text);
  }

  .tile-name {
    max-width: 100%;
    font-family: var(--w-font);
    font-size: 9px;
    font-weight: 400;
    font-style: normal;
    color: var(--w-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .gallery-more-wrap {
    display: flex;
    flex-shrink: 0;
  }

  .gallery-more {
    flex-shrink: 0;
    width: 17px;
    border: 1px solid var(--w-border);
    border-radius: 4px;
    background: var(--w-surface);
    color: var(--w-text-dim);
    cursor: pointer;
  }

  .gallery-more:hover:not(:disabled) { background: var(--w-hover); }

  .show-all {
    color: var(--w-text-dim);
    font-size: 11px;
  }

  .gallery-menu {
    max-height: 380px;
    min-width: 220px;
    overflow: hidden;
  }
</style>
