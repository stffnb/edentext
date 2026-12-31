// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { holdMenu, type MenuHold } from '../editor/held';

/** Around fields of a ribbon or toolbar: each writes only into what was selected when it took
 *  the focus; that gone, its value is put back and a line says so. */
export function heldFields(root: HTMLElement, editor: Editor | null) {
  let field: { el: HTMLInputElement; was: string; typed: boolean; hold: MenuHold } | null = null;
  const leave = () => {
    const f = field;
    field = null;
    if (f?.typed) f.hold.there();
    f?.hold.release();
  };
  const enter = ({ target }: FocusEvent) => {
    leave();
    if (!editor || !(target instanceof HTMLInputElement)) return;
    field = { el: target, was: target.value, typed: false, hold: holdMenu(editor) };
  };
  const type = ({ target }: Event) => { if (field?.el === target) field!.typed = true; };
  // Before the field's own handler, which stands on the field or, delegated, above `root`.
  const change = (e: Event) => {
    if (!field || field.el !== e.target) return;
    field.typed = false;
    if (field.hold.there()) return;
    e.stopPropagation();
    field.el.value = field.was;
  };
  root.addEventListener('focusin', enter);
  root.addEventListener('focusout', leave);
  root.addEventListener('input', type, true);
  root.addEventListener('change', change, true);
  return { update(now: Editor | null) { editor = now; }, destroy: leave };
}
