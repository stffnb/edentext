// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A field's lock (Word's w:fldLock, ODF text:fixed): it keeps the result it shows
// through every update. Shared by the reference and document-information fields; a
// date or time has its own `fixed`, which is the same thing.
export const LOCKED_ATTR = {
  default: false,
  parseHTML: (el: HTMLElement) => el.hasAttribute('data-locked'),
  renderHTML: (attrs: Record<string, unknown>) => (attrs.locked ? { 'data-locked': '' } : {}),
};

// The fields a lock applies to, and the attribute holding it.
export const LOCKABLE_FIELDS: Record<string, 'locked' | 'fixed'> = {
  crossRef: 'locked', docInfoField: 'locked', dateTimeField: 'fixed',
};
