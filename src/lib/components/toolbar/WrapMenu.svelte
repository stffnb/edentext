<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { WrapMode } from '../../editor/extensions/image';
  import Icon from '../ribbon/Icon.svelte';
  import IslandMenu from './IslandMenu.svelte';
  import MenuFields from './MenuFields.svelte';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { WRAP_CHOICES, gapFields, hasWrapGap, setFrameWrap, wrapChoice, wrapIcon, wrapLabel, type FrameKind } from '../frameCommands';
  import { t } from '../../i18n/i18n.svelte';

  // The frame toolbars' wrap modes in one menu, as the ribbon's Wrap Text: the button
  // shows the current mode's icon. Below the modes, the space the frame keeps to the text.
  let { editor, kind, wrap, inFront, wrapDist = null }: { editor: Editor | null; kind: FrameKind; wrap: WrapMode; inFront: boolean; wrapDist?: unknown } = $props();

  const active = $derived(wrapChoice(wrap, inFront));
</script>

<IslandMenu id={`${kind}-wrap`} icon={wrapIcon(active)} cmd="wrapMenu" title={`${t().contextMenu.wrapText}: ${wrapLabel(kind, active)}`}>
  {#each WRAP_CHOICES as w (w)}
    <button role="menuitemradio" aria-checked={active === w} class:selected={active === w} data-cmd={`wrap-${w}`}
      onclick={() => { closeMenu(); setFrameWrap(editor, kind, w, wrap); }}>
      <Icon name={wrapIcon(w)} size={16} />{wrapLabel(kind, w)}
    </button>
  {/each}
  <hr />
  <div class="im-label">{t().image.wrapGap}</div>
  <MenuFields island fields={gapFields(editor, kind, wrapDist)} disabled={!hasWrapGap(wrap)} hint={t().image.wrapGapNeedsWrap} />
</IslandMenu>
