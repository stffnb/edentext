// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A field showing what the document has: the text or tick goes back to what was shown and the
// document's answer redraws it, so a refused, clamped or unchanged entry never stays standing.

/** Applies a typed number, unless the field already shows it ('' for a mixed selection). */
export function commitTyped(input: HTMLInputElement, shown: string, parse: (raw: string) => number, format: (v: number) => string, apply: (v: number) => void): void {
  const v = parse(input.value);
  input.value = shown;
  if (!isNaN(v) && format(v) !== shown) apply(v);
}

/** Applies a clicked checkbox; `shown` is undefined for a mixed selection, which a click ticks. */
export function commitTick(input: HTMLInputElement, shown: boolean | undefined, apply: (v: boolean) => void): void {
  const v = shown === undefined || input.checked;
  input.checked = shown === true;
  input.indeterminate = shown === undefined;
  apply(v);
}
