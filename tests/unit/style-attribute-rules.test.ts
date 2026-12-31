// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A rule that matches an element by its inline style and draws one under it has Chromium style
// everything below any element whose inline style is written: the whole document, at each pass.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

/** Whether a combinator follows the last [style…] of a selector, outside the brackets it stands in. */
function readsAncestorStyle(selector: string): boolean {
  let depth = 0, seen = -1;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (seen > depth) seen = depth; }
    else if (c === ',' && depth <= seen) { if (!depth) seen = -1; }
    else if (c === '[') {
      const end = selector.indexOf(']', i);
      if (/^\[style\b/.test(selector.slice(i, end))) seen = seen < 0 ? depth : Math.min(seen, depth);
      i = end;
    } else if (seen === 0 && !depth && /[\s>+~]/.test(c) && /^[\s>+~]+[^\s>+~,]/.test(selector.slice(i))) return true;
  }
  return false;
}

describe('rules on an inline style', () => {
  it('knows them', () => {
    expect(['.a[style*="x"] .b', '.a :is(.b, :where(.c[style*="x"])) :is(p, li)', '.a:not([style]) > .b', '.b, .a[style] .b'].map(readsAncestorStyle)).toEqual([true, true, true, true]);
    expect(['.a .b[style*="x"]', '.a > :is(p, li):is([style*="x y"], [style]):not(p, li)', '.a [style]::before', '.a[style], .a .b'].map(readsAncestorStyle)).toEqual([false, false, false, false]);
  });

  it('draw that element only, never one under it', () => {
    const files = [...readdirSync('src/styles').map((f) => `src/styles/${f}`), 'src/App.svelte',
      ...readdirSync('src/lib/components', { recursive: true }).map((f) => `src/lib/components/${f}`)].filter((f) => /\.(css|svelte)$/.test(f));
    const css = (f: string) => { const s = readFileSync(f, 'utf8'); return (f.endsWith('.css') ? s : s.slice(s.lastIndexOf('<style'))).replace(/\/\*[\s\S]*?\*\//g, ''); };
    // Svelte's :global( ) is no more than its content.
    const selectors = files.flatMap((f) => [...css(f).matchAll(/([^{};]*)\{/g)].map((m) => m[1].replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1').trim()));
    expect(selectors.filter((s) => s.includes('[style')).length).toBeGreaterThan(10);
    expect(selectors.filter(readsAncestorStyle)).toEqual([]);
  });
});
