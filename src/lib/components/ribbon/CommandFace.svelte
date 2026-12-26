<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import Icon from './Icon.svelte';
  import { commandFace } from './commandIcons';
  import TextEffectsIcon from '../toolbar/TextEffectsIcon.svelte';
  import { t } from '../../i18n/i18n.svelte';

  // A command's icon or letter away from its own control; `fallback` where it has neither.
  let { id, size = 16, fallback = '' }: { id: string; size?: number; fallback?: string } = $props();
  const face = $derived(commandFace(id, t().toolbar.glyphs));
</script>

{#if id === 'textEffects'}<TextEffectsIcon {size} />
{:else if !face}{#if fallback}<span class="name">{fallback}</span>{/if}
{:else if 'icon' in face}<Icon name={face.icon} {size} />
{:else}<span class="letter" dir="ltr" aria-hidden="true"><span style={face.style}>{face.text}</span>{#if face.sup}<small class="sup">{face.sup}</small>{/if}{#if face.sub}<small class="sub">{face.sub}</small>{/if}</span>
{/if}

<style>
  .name { max-width: 9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .letter { display: inline-flex; font-size: 14px; line-height: 1; }
  small { font-size: 8px; line-height: 1; }
  .sup { align-self: flex-start; }
  .sub { align-self: flex-end; }
</style>
