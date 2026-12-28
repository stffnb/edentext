// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The unit every length field and the rulers show: conversion, parsing and formatting
// in one place. The model stays in cm (pt where it already was); only the display moves.
import { locale, t } from './i18n.svelte';
import { regionTag } from './config';
import { formatDecimal, parseDecimal } from './number';
import { prefs, onRestored } from '../storage/prefs';
import { hostDefaults } from '../storage/hostConfig.svelte';

export type LengthUnit = 'cm' | 'mm' | 'in' | 'pt' | 'pc';
export const LENGTH_UNITS: readonly LengthUnit[] = ['cm', 'mm', 'in', 'pt', 'pc'];

const KEY = 'edentext-length-unit';
const CM_PER: Record<LengthUnit, number> = { cm: 1, mm: 0.1, in: 2.54, pt: 2.54 / 72, pc: 2.54 / 6 };
// A spin button's step and the decimals a field shows, as the word processors offer them.
const STEP: Record<LengthUnit, number> = { cm: 0.1, mm: 1, in: 0.05, pt: 1, pc: 0.5 };
const DIGITS: Record<LengthUnit, number> = { cm: 2, mm: 1, in: 2, pt: 1, pc: 2 };
// Typed suffixes, any UI language; the catalog's own symbols are added at parse time.
const SUFFIX: Record<string, LengthUnit> = {
  cm: 'cm', mm: 'mm', in: 'in', inch: 'in', inches: 'in', '"': 'in', '″': 'in', pt: 'pt', pc: 'pc', pi: 'pc',
};

const isUnit = (v: unknown): v is LengthUnit => LENGTH_UNITS.includes(v as LengthUnit);

// Unset, the United States get inches and everyone else centimetres, as both products do;
// an interface in another language than the browser's (a host's `locale`) has no such region.
export function defaultLengthUnit(lang = regionTag(locale())): LengthUnit {
  return /-US$/i.test(lang) ? 'in' : 'cm';
}

const storedUnit = prefs.getItem(KEY);
// The user's unit; until one is picked, the installation's default, else by region.
let chosen = $state<LengthUnit | null>(isUnit(storedUnit) ? storedUnit : null);
const current = $derived<LengthUnit>(chosen ?? hostDefaults().unit ?? defaultLengthUnit());

export function lengthUnit(): LengthUnit { return current; }

export function setLengthUnit(u: LengthUnit): void {
  chosen = u;
  prefs.setItem(KEY, u);
}

export const cmToUnit = (cm: number, u: LengthUnit = current): number => cm / CM_PER[u];
export const unitToCm = (v: number, u: LengthUnit = current): number => v * CM_PER[u];
export const unitStep = (u: LengthUnit = current): number => STEP[u];

const round = (v: number, u: LengthUnit) => Math.round(v * 10 ** DIGITS[u]) / 10 ** DIGITS[u];

// The unit's symbol in the UI language (`см`, `厘米`, `in`).
export const unitSymbol = (u: LengthUnit = current): string => t().ruler.units[u];

// A cm length as a field shows it, in the current unit; `suffix` appends the symbol.
// A mixed selection's '' (or no value) stays an empty field.
export function formatLength(cm: number | '' | null | undefined, suffix = false, u: LengthUnit = current): string {
  if (cm === '' || cm == null || !Number.isFinite(cm)) return '';
  const s = formatDecimal(round(cmToUnit(cm, u), u), DIGITS[u]);
  return suffix ? `${s} ${unitSymbol(u)}` : s;
}

// A typed length in cm, or NaN. A unit suffix ("2 in", "12pt", "1,5cm") wins over the
// current unit; the UI language's own symbols count too.
export function parseLength(raw: string, u: LengthUnit = current): number {
  const m = /^\s*([^\s\p{L}"″]*)\s*(\p{L}+|"|″)?\s*$/u.exec(raw);
  if (!m) return NaN;
  let unit = u;
  if (m[2]) {
    const key = m[2].toLowerCase();
    const own = LENGTH_UNITS.find((x) => t().ruler.units[x].toLowerCase() === key);
    const found = SUFFIX[key] ?? own;
    if (!found) return NaN;
    unit = found;
  }
  const v = parseDecimal(m[1]);
  return Number.isFinite(v) ? unitToCm(v, unit) : NaN;
}

// The attributes a `type=number` length field spreads: value, step and bounds in the unit.
export function lengthAttrs(cm: number | null | undefined | '', minCm?: number, maxCm?: number) {
  const u = current;
  return {
    value: cm === '' || cm == null || !Number.isFinite(cm) ? '' : round(cmToUnit(cm, u), u),
    step: STEP[u],
    min: minCm == null ? undefined : round(cmToUnit(minCm, u), u),
    max: maxCm == null ? undefined : round(cmToUnit(maxCm, u), u),
  };
}

// What a length field holds, in cm: NaN when empty or unreadable.
export const readLength = (input: EventTarget | null): number =>
  parseLength((input as HTMLInputElement | null)?.value ?? '');

// A field label written with the cm symbol ("Indent (cm)") in the current unit.
export function withUnit(label: string): string {
  const cm = t().ruler.units.cm;
  return current === 'cm' ? label : label.split(cm).join(unitSymbol());
}

onRestored(KEY, () => { const v = prefs.getItem(KEY); chosen = isUnit(v) ? v : null; });
