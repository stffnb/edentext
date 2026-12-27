// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The measurement unit: one module converts, parses and formats every length field, and no
// field shows centimetres of its own (a raw cm label, or a unit-labelled catalog text read
// without `withUnit`).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import en from '../../src/lib/i18n/locales/en';
import { LOCALES, regionTag, type Locale } from '../../src/lib/i18n/config';
import { defaultLengthUnit, formatLength, lengthAttrs, lengthUnit, parseLength, setLengthUnit } from '../../src/lib/i18n/lengthUnit.svelte';
import { scaleMarks } from '../../src/lib/components/rulerScale';

describe('length unit', () => {
  it('defaults to inches in the United States only', () => {
    expect(defaultLengthUnit('en-US')).toBe('in');
    expect(defaultLengthUnit('en-GB')).toBe('cm');
    expect(defaultLengthUnit('de-DE')).toBe('cm');
  });

  it('follows the language of the interface, not the browser alone', () => {
    const langs = vi.spyOn(navigator, 'languages', 'get'), lang = vi.spyOn(navigator, 'language', 'get');
    const unit = (browser: string[], ui: Locale) => {
      lang.mockReturnValue(browser[0]);
      langs.mockReturnValue(browser);
      return defaultLengthUnit(regionTag(ui));
    };
    // What the browser says, the interface's language, the unit.
    for (const [browser, ui, want] of [
      [['en-US'], 'en', 'in'], [['en-US', 'en', 'de'], 'de', 'cm'], [['en-US'], 'de', 'cm'], [['en-US', 'es-US'], 'es', 'in'],
      [['es-US'], 'es', 'in'], [['en-GB'], 'en', 'cm'], [['de-DE', 'de', 'en-US', 'en'], 'en', 'cm'], [['en'], 'en', 'cm'], [['fi-FI'], 'en', 'cm'],
    ] as [string[], Locale, string][]) expect([browser, ui, unit(browser, ui)]).toEqual([browser, ui, want]);
    vi.restoreAllMocks();
  });

  it('is cm once the interface is switched to German in an en-US browser, until a unit is picked', async () => {
    expect(navigator.language).toBe('en-US');
    localStorage.clear();
    vi.resetModules();
    const { setLocale } = await import('../../src/lib/i18n/i18n.svelte');
    const m = await import('../../src/lib/i18n/lengthUnit.svelte');
    expect(m.lengthUnit()).toBe('in');
    await setLocale('de', false);
    expect(m.lengthUnit()).toBe('cm');
    m.setLengthUnit('in');
    expect(m.lengthUnit()).toBe('in');
    await setLocale('en', false);
    vi.resetModules();
  });

  it('reads a typed suffix over the chosen unit, either decimal separator', () => {
    setLengthUnit('cm');
    expect(parseLength('2 in')).toBeCloseTo(5.08);
    expect(parseLength('2"')).toBeCloseTo(5.08);
    expect(parseLength('12pt')).toBeCloseTo(12 * 2.54 / 72);
    expect(parseLength('1,5cm')).toBeCloseTo(1.5);
    expect(parseLength('15 mm')).toBeCloseTo(1.5);
    expect(parseLength('1.5')).toBeCloseTo(1.5);
    expect(parseLength('2 furlongs')).toBeNaN();
    expect(parseLength('')).toBeNaN();
    setLengthUnit('in');
    expect(parseLength('1')).toBeCloseTo(2.54);
    expect(parseLength('-0,5')).toBeCloseTo(-1.27);
  });

  it('shows a cm value in the chosen unit and survives a reload', () => {
    setLengthUnit('in');
    expect(formatLength(2.54)).toBe('1');
    expect(formatLength(2.54, true)).toBe('1 in');
    expect(formatLength('')).toBe('');
    expect(lengthAttrs(2.54, 0, 25.4)).toEqual({ value: 1, step: 0.05, min: 0, max: 10 });
    expect(localStorage.getItem('edentext-length-unit')).toBe('in');
    setLengthUnit('mm');
    expect(formatLength(2.54)).toBe('25.4');
    setLengthUnit('cm');
    expect(formatLength(2.54)).toBe('2.54');
    expect(lengthUnit()).toBe('cm');
  });

  it('draws inch rulers in eighths and labels mm in tens', () => {
    const inch = scaleMarks(0, 21, 2, 'in');
    expect(inch.ticks[1].cm).toBeCloseTo(2.54);
    expect(inch.subTicks.filter((s) => s.cm > 0 && s.cm < 2.54)).toHaveLength(7);
    expect(scaleMarks(0, 21, 1, 'mm').ticks.find((x) => x.cm === 3)?.label).toBe('30');
  });

  it('gives every UI language unit symbols and names', async () => {
    for (const l of LOCALES) {
      const m = (await import(`../../src/lib/i18n/locales/${l}.ts`)).default;
      for (const u of ['cm', 'mm', 'in', 'pt', 'pc'] as const) {
        expect(m.ruler.units[u], `${l} ${u}`).toBeTruthy();
        expect(m.ruler.unitNames[u], `${l} ${u}`).toBeTruthy();
      }
    }
  });
});

// Leaf paths of the English catalog whose text carries the cm symbol.
function cmKeys(node: unknown, path: string[] = []): string[] {
  if (typeof node === 'string') return /\(cm\)/.test(node) ? [path.join('.')] : [];
  if (typeof node === 'function') {
    try { return cmKeys((node as (x: string) => string)('x'), path); } catch { return []; }
  }
  if (node && typeof node === 'object') return Object.entries(node).flatMap(([k, v]) => cmKeys(v, [...path, k]));
  return [];
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(svelte|ts)$/.test(f) ? [p] : [];
  });
}

describe('length fields', () => {
  const files = [...sources('src/lib/components'), 'src/App.svelte'];

  it('show no centimetre label of their own', () => {
    const raw = /<em>cm<\/em>|\scm<\/|\}\s*cm[<`'\s]|\(cm\)[<'\"`]|>cm</;
    const bad = files.flatMap((f) => readFileSync(f, 'utf8').split('\n')
      .map((line, i) => (raw.test(line) && !line.trim().startsWith('//') ? `${f}:${i + 1}` : null))
      .filter((x): x is string => !!x));
    expect(bad).toEqual([]);
  });

  it('read every unit-labelled catalog text through withUnit', () => {
    const keys = cmKeys(en);
    expect(keys.length).toBeGreaterThan(5);
    const bad: string[] = [];
    for (const f of files) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        for (const k of keys) {
          const re = new RegExp(`\\b(?:t\\(\\)|m)\\.${k.replace(/\./g, '\\.')}\\b(?!\\w)`, 'g');
          for (const hit of line.matchAll(re)) {
            if (!line.slice(0, hit.index).includes('withUnit(')) bad.push(`${f}:${i + 1} ${k}`);
          }
        }
      });
    }
    expect(bad).toEqual([]);
  });
});
