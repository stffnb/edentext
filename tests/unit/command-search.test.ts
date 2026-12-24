// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The command search: ranking, accent folding, the English fallback, and that every
// indexed id has a control to click in the ribbon and in the floating island (a `direct`
// one runs as its key does instead).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import de from '../../src/lib/i18n/locales/de';
import { RIBBON_COMMANDS, searchCommands } from '../../src/lib/components/ribbon/commands';
import { RIBBON_ONLY, islandVia } from '../../src/lib/components/toolbar/island';

const ids = (q: string, recent: string[] = []) => searchCommands(q, RIBBON_COMMANDS, de, recent).map((c) => c.id);

describe('command search', () => {
  it('ranks a label prefix first', () => {
    expect(ids('ta')[0]).toBe('table');
  });

  it('folds umlauts and matches inside a compound', () => {
    expect(ids('rander')).toContain('margins');
  });

  it('matches the English label under another UI language', () => {
    expect(ids('table')[0]).toBe('table');
  });

  it('finds a command by its other names too', () => {
    for (const q of ['schnellbau', 'autotext', 'quick parts', 'snippet', 'textbaustein']) expect(ids(q)).toContain('autoText');
    expect(ids('autotext')).toEqual(expect.arrayContaining(['autoTextSave', 'autoTextManage']));
    expect(ids('zwischenablage')).toContain('clipboardHistory');
  });

  it('lists recent commands for an empty query and prefers them on a tie', () => {
    expect(ids('', ['footnote', 'table'])).toEqual(['footnote', 'table']);
    expect(ids('s', ['superscript'])[0]).toBe('superscript');
  });

  // A loop renders `<prefix>-<key>` from a template literal; the Review show-kind
  // snippet takes its id as an argument; a split names its chevron `caretCmd`. A menu's
  // number fields come from a list in frameCommands.ts (`MenuFields.svelte` renders it).
  const carries = (files: string[]) => {
    const src = [...files, 'src/lib/components/frameCommands.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
    return (id: string) => src.includes(`cmd="${id}"`) || src.includes(`Cmd="${id}"`) || src.includes(`cmd: '${id}'`) || src.includes(`showKind('${id}'`)
      || (id.includes('-') && (src.includes(`md={\`${id.split('-')[0]}-`) || src.includes(`cmd: \`${id.split('-')[0]}-`)));
  };

  it('indexes only ids a control carries', () => {
    const dir = 'src/lib/components/ribbon/';
    const tabs = readdirSync(dir + 'tabs').map((f) => `${dir}tabs/${f}`);
    const controls = readdirSync(dir + 'controls').map((f) => `${dir}controls/${f}`);
    // A panel both chromes share lives in toolbar/ and is imported by the tab.
    const shared = tabs.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/from '\.\.\/\.\.\/toolbar\/(\w+\.svelte)'/g)].map((m) => `src/lib/components/toolbar/${m[1]}`));
    // A dialog or picker a tab mounts may hold a command too (Manage Sources' Import, the borders' horizontal line).
    const dialogs = tabs.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/from '\.\.\/\.\.\/([A-Z]\w+\.svelte)'/g)].map((m) => `src/lib/components/${m[1]}`));
    // File ▸ Export… lists its formats under their command ids, in both chromes.
    const has = carries([dir + 'Ribbon.svelte', ...tabs, ...controls, ...shared, ...dialogs, 'src/lib/components/ExportDialog.svelte']);
    const missing = RIBBON_COMMANDS.filter((c) => !c.direct && (!has(c.id) || (c.via && !has(c.via)))).map((c) => c.id);
    expect(missing).toEqual([]);
    expect(new Set(RIBBON_COMMANDS.map((c) => c.id)).size).toBe(RIBBON_COMMANDS.length);
  });

  it('finds every command a control in the floating island', () => {
    const dir = 'src/lib/components/';
    const has = carries([
      'src/App.svelte',
      'src/lib/components/ExportDialog.svelte',
      ...['Toolbar', 'ToolbarExpanded', 'AlignButton', 'TableToolbar', 'ImageToolbar', 'TextBoxToolbar', 'HeaderFooterLayer']
        .map((f) => `${dir}${f}.svelte`),
      ...readdirSync(dir + 'toolbar').filter((f) => f.endsWith('.svelte')).map((f) => `${dir}toolbar/${f}`),
      ...readdirSync(dir + 'toolbar').filter((f) => f.endsWith('.svelte'))
        .flatMap((f) => [...readFileSync(`${dir}toolbar/${f}`, 'utf8').matchAll(/from '\.\.\/([A-Z]\w+\.svelte)'/g)].map((m) => `${dir}${m[1]}`)),
    ]);
    const shown = RIBBON_COMMANDS.filter((c) => !RIBBON_ONLY.has(c.id) && !c.direct);
    const missing = shown.filter((c) => !has(c.id) || (islandVia(c) && !has(islandVia(c)!))).map((c) => c.id);
    expect(missing).toEqual([]);
  });
});
