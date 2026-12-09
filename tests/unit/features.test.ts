// Hidden features (src/lib/features.ts): with the defaults neither the command search nor
// the assistant offers them, nor File ▸ Open the text formats; tests/setup.ts turns them
// all on for every other test.
import { afterEach, describe, expect, it } from 'vitest';
import { FEATURES, FEATURE_COMMANDS, FEATURE_CSS, setHostFeatures } from '../../src/lib/features';
import { CONTEXTUAL, RIBBON_COMMANDS, TABS, searchableCommands } from '../../src/lib/components/ribbon/commands';
import { offeredTools } from '../../src/lib/ai/tools';
import { normalizeAiHtml } from '../../src/lib/ai/dialect';
import { iconColors, setIconColors } from '../../src/lib/storage/iconColors.svelte';
import { isDocumentFile, openAccept, textFormatOf, unsupportedType } from '../../src/lib/import/fileType';

const opts = { ai: true, volatile: false, dictation: true, collab: true, templates: { gallery: true, save: true } };
const searchable = () => searchableCommands(RIBBON_COMMANDS, [...TABS, ...CONTEXTUAL], opts).map((c) => c.id);
const ofFeature = (id: string) => (cmd: string) => cmd === id || cmd.startsWith(`${id}-`);
const txt = { name: 'notes.txt', type: 'text/plain' };
const txtBytes = new TextEncoder().encode('Plain text');
const aiHtml = (html: string) => {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  normalizeAiHtml(body);
  return body.innerHTML;
};

describe('hidden features', () => {
  afterEach(() => { setHostFeatures('all'); localStorage.removeItem('edentext-icon-colors'); });

  it('names only commands the index has', () => {
    const ids = RIBBON_COMMANDS.map((c) => c.id);
    for (const id of Object.values(FEATURE_COMMANDS).flat()) expect(ids).toContain(id);
  });

  // A feature hides `<id>-<key>` too: only its control's own entries may be named so.
  it('hides no command of another control by its id prefix', () => {
    for (const id of Object.values(FEATURE_COMMANDS).flat()) {
      expect(RIBBON_COMMANDS.filter((c) => c.id.startsWith(`${id}-`) && c.via !== id).map((c) => c.id), id).toEqual([]);
    }
  });

  it('keeps every hidden feature out of the search and the assistant by default', () => {
    setHostFeatures([]);
    const found = searchable();
    for (const f of FEATURES) for (const id of FEATURE_COMMANDS[f]) expect(found.filter(ofFeature(id)), f).toEqual([]);
    const tools = JSON.stringify(offeredTools());
    for (const prop of Object.values(FEATURE_CSS).flat()) expect(tools).not.toMatch(new RegExp(`\\b${prop}\\b`));
    const out = aiHtml('<p><span style="font-feature-settings: &quot;onum&quot; 1; color: red">x</span></p><aside style="width:2cm;height:2cm;border-radius:50%"><p>y</p></aside><p>z</p>');
    expect(out).not.toMatch(/font-feature-settings|border-radius|data-shape/);
    expect(out).toMatch(/color: red/);
    expect(isDocumentFile(txt)).toBe(false);
    expect(openAccept()).not.toMatch(/\.txt|\.md|\.htm|text\/(?:plain|markdown|html)/);
    expect(textFormatOf(unsupportedType(txtBytes, 'notes.txt'))).toBeNull();
    setIconColors('accent');
    expect(iconColors()).toBe('monochrome');
    expect(document.documentElement.dataset.iconColors).toBe('monochrome');
  });

  it('offers them all with the override', () => {
    setHostFeatures('all');
    const found = searchable();
    for (const id of Object.values(FEATURE_COMMANDS).flat()) expect(found).toContain(id);
    expect(aiHtml('<aside style="width:2cm;height:2cm;border-radius:50%"><p>y</p></aside><p>z</p>')).toMatch(/data-shape/);
    expect(isDocumentFile(txt)).toBe(true);
    expect(textFormatOf(unsupportedType(txtBytes, 'notes.txt'))).toBe('text');
    setIconColors('accent');
    expect(iconColors()).toBe('accent');
    setIconColors('colorful');
    expect(document.documentElement.dataset.iconColors).toBeUndefined();
  });
});
