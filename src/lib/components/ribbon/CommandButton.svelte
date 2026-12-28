<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import CommandFace from './CommandFace.svelte';
  import Icon from './Icon.svelte';
  import { closePanel, panelOf, pressCloses } from './menu.svelte';
  import type { RibbonCommand } from './commands';
  import { ABSENT, type CommandState } from './commandStates.svelte';
  import { shortcutHint, type ShortcutId } from '../../editor/shortcuts';
  import { t } from '../../i18n/i18n.svelte';

  // A button standing in for a ribbon command: it shows the control's state and `onRun`
  // works the control. Greyed by `aria-disabled`, so it keeps the focus and its tooltip.
  let { cmd, state: shown, onRun, tabindex = 0, named = false }: {
    cmd: RibbonCommand;
    state: CommandState;
    onRun: (cmd: RibbonCommand, button: HTMLElement) => Promise<void>;
    tabindex?: number;
    /** With its name beside the icon, as a row in a group of the band. */
    named?: boolean;
  } = $props();

  const label = $derived(cmd.label(t()));
  const tooltip = $derived.by(() => {
    if (shown === ABSENT) return `${label}\n${t().quickAccess.unavailable}`;
    const said = shown.title.includes(label) ? shown.title : shown.title ? `${label}\n${shown.title}` : label;
    const key = shortcutHint(cmd.id as ShortcutId);
    return key && !said.includes(key) ? said.replace(label, `${label} (${key})`) : said;
  });

  // A press leaves the focus where it is, so the text goes on from there after any command.
  // The press that lands on the button has already closed its panel; it must not open again.
  let wasOpen = false;
  function onpointerdown(e: PointerEvent) { wasOpen = pressCloses(e.currentTarget as HTMLElement); }

  async function onclick(e: MouseEvent) {
    const button = e.currentTarget as HTMLElement;
    const closing = wasOpen && e.detail > 0;
    wasOpen = false;
    if (closing) return closePanel(button);
    if (shown.disabled) return;
    await onRun(cmd, button);
    if (e.detail > 0) return;
    // By keyboard the focus goes into the panel, which may sit elsewhere in the page, and back on Escape.
    requestAnimationFrame(() => {
      const panel = panelOf(button);
      if (!panel || panel.contains(document.activeElement)) return;
      panel.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]')?.focus();
      const back = (k: KeyboardEvent) => {
        if (k.key !== 'Escape' && panelOf(button)) return;
        window.removeEventListener('keydown', back, true);
        if (k.key === 'Escape' && panel.contains(document.activeElement)) button.focus();
      };
      window.addEventListener('keydown', back, true);
    });
  }
</script>

<button
  class="cmd-btn"
  class:named
  class:pressed={shown.pressed || shown.expanded}
  data-pin={cmd.id}
  title={tooltip}
  aria-label={label}
  aria-disabled={shown.disabled || undefined}
  aria-pressed={shown.pressed || undefined}
  aria-haspopup={shown.menu ? 'menu' : undefined}
  aria-expanded={shown.menu ? shown.expanded : undefined}
  {tabindex}
  {onpointerdown}
  onmousedown={(e) => e.preventDefault()}
  {onclick}
>{#if named}<span class="face"><CommandFace id={cmd.id} size={14} /></span><span class="text">{cmd.short ?? label}</span>{#if shown.menu}<Icon name="chevronDown" size={10} />{/if}
{:else}<CommandFace id={cmd.id} fallback={label} />{/if}</button>

<style>
  .cmd-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    min-width: 28px;
    height: 26px;
    padding: 0 6px;
    border: none;
    background: none;
    border-radius: 4px;
    color: var(--w-text);
    font-family: inherit;
    font-size: 12px;
    white-space: nowrap;
    cursor: pointer;
  }
  .cmd-btn:hover:not([aria-disabled]) { background: var(--w-hover); }
  .cmd-btn.pressed, .cmd-btn.pressed:hover:not([aria-disabled]) { background: var(--w-pressed); }
  .named { justify-content: flex-start; gap: 5px; height: 20px; padding: 0 8px; border-radius: 3px; }
  .face { display: inline-flex; justify-content: center; flex: none; width: 16px; }
  .text { max-width: 11rem; overflow: hidden; text-overflow: ellipsis; }
  .cmd-btn[aria-disabled] { opacity: 0.4; cursor: default; }
</style>
