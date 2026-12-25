// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A field showing what the document has: the text or tick goes back to what was shown and the
// document's answer redraws it, so a refused, clamped or unchanged entry never stays standing.

/** Applies a typed number, unless the field already shows it ('' for a mixed selection). */
export function commitTyped(input: HTMLInputElement, shown: string, parse: (raw: string) => number, format: (v: number) => string, apply: (v: number) => void): void {
  const v = parse(input.value);
  input.value = shown;
  if (!isNaN(v) && format(v) !== shown) apply(v);
}

/** A picked option; the box goes back to what was shown, so one refused never stays standing. */
export function pickedIn(e: Event & { currentTarget: HTMLSelectElement }, shown: string): string {
  const v = e.currentTarget.value;
  e.currentTarget.value = shown;
  return v;
}

/** A typed number within min and max, NaN for anything else. */
export const between = (min: number, max: number) => (raw: string): number => {
  const v = parseFloat(raw);
  return v >= min && v <= max ? v : NaN;
};

/** What a checkbox shows: undefined is half set. */
export const tickOf = (v: boolean | undefined) => ({ checked: v === true, indeterminate: v === undefined });

/** Applies a clicked checkbox; `shown` is undefined for a mixed selection, which a click ticks. */
export function commitTick(input: HTMLInputElement, shown: boolean | undefined, apply: (v: boolean) => void): void {
  const v = shown === undefined || input.checked;
  input.checked = shown === true;
  input.indeterminate = shown === undefined;
  apply(v);
}
