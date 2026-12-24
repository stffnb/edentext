// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { commandTarget, type RibbonCommand } from './commands';

export type CommandState = { disabled: boolean; pressed: boolean; title: string; menu: boolean; expanded: boolean };

const FREE: CommandState = { disabled: false, pressed: false, title: '', menu: false, expanded: false };
/** Its control is not there: a tab for an object that is not selected. */
export const ABSENT: CommandState = { ...FREE, disabled: true };

function stateOf(cmd: RibbonCommand, controls: Map<string, HTMLElement>): CommandState {
  if (cmd.direct) return FREE;
  const el = controls.get(cmd.via ?? cmd.id);
  const target = commandTarget(el ?? null);
  if (!el || !target) return ABSENT;
  // An entry in a closed menu says nothing of itself: the menu's button stands for it.
  if (cmd.via) return target.matches(':disabled') ? { ...FREE, disabled: true, title: target.title } : FREE;
  const attr = (name: string) => target.getAttribute(name);
  const popup = !!attr('aria-haspopup');
  return {
    disabled: target.matches(':disabled') || attr('aria-disabled') === 'true',
    pressed: !popup && (target.classList.contains('active') || attr('aria-pressed') === 'true' || (target instanceof HTMLInputElement && target.checked)),
    title: target.title || el.title,
    menu: popup,
    expanded: popup && attr('aria-expanded') === 'true',
  };
}

/** What the ribbon's own controls under `root` show of `commands`, for buttons standing in
 *  for them. Read once a frame at most, when a control changed or `pulse` did. */
export function commandStates(root: () => HTMLElement | undefined, commands: () => readonly RibbonCommand[], pulse: () => unknown): (id: string) => CommandState {
  let states = $state.raw<Record<string, CommandState>>({});
  let frame = 0;
  function read(): void {
    frame = 0;
    const controls = new Map<string, HTMLElement>();
    for (const el of root()?.querySelectorAll<HTMLElement>('[data-cmd]') ?? []) if (!controls.has(el.dataset.cmd!)) controls.set(el.dataset.cmd!, el);
    const next = Object.fromEntries(commands().map((c) => [c.id, stateOf(c, controls)]));
    if (JSON.stringify(next) !== JSON.stringify(states)) states = next;
  }
  const soon = () => { frame ||= requestAnimationFrame(read); };
  $effect(() => {
    const el = root();
    if (!el) return;
    const observer = new MutationObserver(soon);
    observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'disabled', 'title', 'aria-pressed', 'aria-disabled', 'aria-expanded'] });
    el.addEventListener('change', soon);
    return () => {
      observer.disconnect();
      el.removeEventListener('change', soon);
      cancelAnimationFrame(frame);
      frame = 0;
    };
  });
  $effect(() => { commands(); pulse(); soon(); });
  return (id) => states[id] ?? ABSENT;
}
