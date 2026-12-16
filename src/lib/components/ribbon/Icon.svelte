<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { STROKED, FILLED, MIRRORED, TINTS, UPRIGHT, pinnedStroke, tintClass, type IconName } from './icons';

  let { name, size = 20 }: { name: IconName; size?: number } = $props();

  let stroked = $derived((STROKED as Record<string, readonly string[]>)[name] ?? []);
  let upright = $derived(UPRIGHT[name] ?? []);
  let filled = $derived((FILLED as Record<string, readonly string[]>)[name] ?? []);
  let tint = $derived(TINTS[name]);
  const strokeClass = (i: number) =>
    [upright.includes(i) && 'icon-keep', tintClass(tint, 'stroke', i), tintClass(tint, 'wash', i)].filter(Boolean).join(' ') || undefined;
</script>

<svg
  class:icon-flip={MIRRORED.has(name)}
  width={size}
  height={size}
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width={pinnedStroke(size)}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each stroked as d, i}<path {d} class={strokeClass(i)} />{/each}
  {#each filled as d, i}<path {d} class={tintClass(tint, 'fill', i)} fill="currentColor" stroke="none" />{/each}
</svg>
