<script lang="ts">
  import { STROKED, FILLED, MIRRORED, TINTED, UPRIGHT, pinnedStroke, type IconName } from './icons';

  let { name, size = 20 }: { name: IconName; size?: number } = $props();

  let stroked = $derived((STROKED as Record<string, readonly string[]>)[name] ?? []);
  let upright = $derived(UPRIGHT[name] ?? []);
  let filled = $derived((FILLED as Record<string, readonly string[]>)[name] ?? []);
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
  {#each stroked as d, i}<path {d} class:icon-keep={upright.includes(i)} />{/each}
  {#each filled as d}<path {d} class:icon-tint={TINTED.has(name)} fill="currentColor" stroke="none" />{/each}
</svg>

<style>
  .icon-tint { fill: var(--w-icon-layer, currentColor); }
  @media (forced-colors: active) {
    .icon-tint { fill: currentColor; }
  }
</style>
