<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import Icon from '../Icon.svelte';
  import { anchored, clickOutside, isMenuOpen, showMenu, closeMenu } from '../menu.svelte';
  import { uniformFont } from '../../../utils/selectionFormat';
  import { canListAllFonts, ensureDetection, fontFromLabel, fontLabel, fontMatches, isAsianFont, listAllFonts, noteFontUse, otherFonts, recentFonts, WEB_SAFE_FONTS } from '../fontList.svelte';
  import { saveRange, type SavedRange } from '../selection';
  import { t } from '../../../i18n/i18n.svelte';
  import { focusInPlace } from '../../../editor/extensions/overlay';

  let { editor, tick }: { editor: Editor | null; tick: number } = $props();

  const ID = 'fontFamily';
  let open = $derived(isMenuOpen(ID));
  let focused = $state(false);
  let value = $state('');
  let range: SavedRange = null;

  let current = $derived(tick >= 0 && editor ? uniformFont(editor.state) : '');

  // The box mirrors the selection unless the user is typing into it.
  $effect(() => {
    if (!focused && !open) value = fontLabel(current);
  });

  let filter = $derived(open && value !== fontLabel(current) ? value.trim().toLowerCase() : '');
  const matches = (f: string) => !filter || fontMatches(f, filter);

  let recentShown = $derived(recentFonts().filter(matches));
  let webSafeShown = $derived(WEB_SAFE_FONTS.filter(matches));
  let otherShown = $derived(otherFonts().filter(matches));

  function openBox() {
    if (!editor) return;
    range = saveRange(editor);
    void ensureDetection();
    showMenu(ID);
  }

  function pick(font: string) {
    closeMenu();
    focused = false;
    if (!editor) return;
    const r = range ?? saveRange(editor);
    range = null;
    const chain = editor.chain().focus().setTextSelection(r!);
    (isAsianFont(font) ? chain.setFontFamilyAsian(font) : chain.setFontFamily(font)).run();
    noteFontUse(font);
  }

  // Enter and Escape hand the keys back to the text, where the selection still is.
  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const known = [...recentFonts(), ...WEB_SAFE_FONTS, ...otherFonts()];
      // A name in no list is applied as typed, as both word processors do: the font may
      // be installed only where the document is read.
      const typed = value.trim();
      if (typed) pick(fontFromLabel(typed, known) ?? typed);
      else closeMenu();
      editor?.commands.focus();
    } else if (e.key === 'Escape') {
      closeMenu();
      value = fontLabel(current);
      if (editor) focusInPlace(editor.view);
    }
  }
</script>

<div class="rb-combo-wrap" use:clickOutside={ID}>
  <div class="rb-combo" style="width: 142px">
    <input
      class="rb-combo-input"
      type="text"
      dir="ltr"
      bind:value
      placeholder={current === '' ? '—' : ''}
      title={t().toolbarExpanded.fontName}
      onfocus={(e) => { focused = true; openBox(); (e.currentTarget as HTMLInputElement).select(); }}
      onblur={() => (focused = false)}
      onkeydown={onKeydown}
    />
    <button class="rb-combo-caret" title={t().toolbarExpanded.fontName} onclick={() => (open ? closeMenu() : openBox())} aria-haspopup="menu" aria-expanded={open}>
      <Icon name="chevronDown" size={10} />
    </button>
  </div>
  {#if open}
    <div class="ribbon-menu rb-font-menu" use:anchored role="menu">
      <div class="menu-scroll">
        {#if recentShown.length}
          <div class="rb-menu-label">{t().toolbarExpanded.recent}</div>
          {#each recentShown as f}
            <button class:selected={current === f} style="font-family: '{f}'" onclick={() => pick(f)}><bdi>{fontLabel(f)}</bdi></button>
          {/each}
        {/if}
        {#if webSafeShown.length}
          <div class="rb-menu-label">{t().toolbarExpanded.webSafe}</div>
          {#each webSafeShown as f}
            <button class:selected={current === f} style="font-family: '{f}'" onclick={() => pick(f)}><bdi>{fontLabel(f)}</bdi></button>
          {/each}
        {/if}
        {#if otherShown.length}
          <div class="rb-menu-label">{t().toolbarExpanded.allFonts}</div>
          {#each otherShown as f}
            <button class:selected={current === f} style="font-family: '{f}'" onclick={() => pick(f)}><bdi>{fontLabel(f)}</bdi></button>
          {/each}
        {/if}
      </div>
      {#if canListAllFonts()}
        <button class="rb-menu-foot" onclick={() => void listAllFonts()}>{t().toolbarExpanded.loadAllFonts}</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .rb-font-menu {
    max-height: 340px;
    overflow: hidden;
    min-width: 200px;
  }
</style>
