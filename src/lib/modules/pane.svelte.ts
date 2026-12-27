// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

let open = $state(false);
export const modulePaneOpen = (): boolean => open;
export function setModulePaneOpen(value: boolean): void { open = value; }
