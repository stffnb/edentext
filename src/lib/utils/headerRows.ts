// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A table's repeated header rows: its `repeatHeader` attr is `true` for one row or a count
// of leading rows, the rows ODF's <table:table-header-rows> holds and Word marks w:tblHeader.

/** How many leading rows repeat on every page, at most `rows`. */
export function headerRowCount(value: unknown, rows = Infinity): number {
  const n = value === true || value === 'true' ? 1 : Math.floor(Number(value)) || 0;
  return Math.max(0, Math.min(n, rows));
}

/** The attr for `n` repeated rows: null for none, `true` for one, else the count. */
export const headerRowAttr = (n: number): true | number | null => (n <= 0 ? null : n === 1 ? true : n);
