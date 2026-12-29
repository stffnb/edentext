// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SHORTCUTS, SHORTCUT_IDS, chromeHistoryKey, comboFromEvent, defaultShortcuts, matchesEvent, shortcut, shortcutConflict, shortcutHint, withSwap,
} from '../../src/lib/editor/shortcuts';
import { reloadShortcutOverrides, setShortcutOverrides } from '../../src/lib/storage/shortcuts.svelte';
import { open, select } from '../trackChangesCases';
import { setLocale } from '../../src/lib/i18n/i18n.svelte';
import { LOCALES, isRtlLocale } from '../../src/lib/i18n/config';
import { SHORTCUT_GROUPS, rowCombo } from '../../src/lib/components/shortcutList';
import { stepFontSize } from '../../src/lib/editor/extensions/shortcuts';
import { repeatLast } from '../../src/lib/editor/repeat';

// Two ids on one combo means one of them silently never fires — the table is the only
// place that can catch it, since the bindings are spread over extensions and App.svelte.
describe('shortcut table', () => {
  it('binds every combo exactly once, on a Mac and elsewhere', () => {
    for (const mac of [false, true]) {
      const seen = new Map<string, string>();
      for (const [id, combo] of Object.entries(defaultShortcuts(mac))) {
        expect(seen.get(combo), `${id} collides with ${seen.get(combo)}`).toBeUndefined();
        seen.set(combo, id);
      }
    }
    // The same check the overview's editor makes: no default runs into another on either.
    for (const id of SHORTCUT_IDS) expect(shortcutConflict(id, DEFAULT_SHORTCUTS[id], {}), id).toBe(null);
  });

  it('renders hints in Word/LibreOffice notation', () => {
    expect(shortcutHint('heading1')).toBe('Ctrl+Alt+1');
    expect(shortcutHint('alignCenter')).toBe('Ctrl+E');
    expect(shortcutHint('softHyphen')).toBe('Ctrl+Alt+-');
    expect(shortcutHint('nbHyphen')).toBe('Ctrl+Shift+-');
    expect(shortcutHint('textDirRtl')).toBe('Ctrl+Right Shift');
  });

  // The interface runs the way its language is written, and a key combination keeps
  // its order inside it: bare where the UI reads left to right, isolated where it does not.
  it('keeps a hint left to right in every UI language', async () => {
    for (const l of LOCALES) {
      await setLocale(l, false);
      const rtl = isRtlLocale(l);
      expect(document.documentElement.dir, l).toBe(rtl ? 'rtl' : 'ltr');
      expect(shortcutHint('alignCenter').replace(/^\u2066(.*)\u2069$/, rtl ? '$1' : '$&'), l).toMatch(/^\S+\+E$/);
    }
    await setLocale('en', false);
  });
});

describe('keyboard overview', () => {
  it('lists every bound key once, none on a key another takes', () => {
    const rows = SHORTCUT_GROUPS.flatMap((g) => g.rows);
    const ids = rows.flatMap((r) => (r.id ? [r.id] : []));
    expect(ids.sort()).toEqual(Object.keys(DEFAULT_SHORTCUTS).sort());
    const combos = rows.map(rowCombo);
    expect(new Set(combos).size).toBe(combos.length);
  });
});

// F4 (and Ctrl+Y with nothing to redo) applies the last formatting again where the
// selection now is, whatever control set it.
describe('repeat last action', () => {
  it.each([
    ['bold', (e: ReturnType<typeof open>) => e.chain().toggleBold().run(), (e: ReturnType<typeof open>) => e.isActive('bold')],
    ['all caps', (e: ReturnType<typeof open>) => e.commands.keyboardShortcut(DEFAULT_SHORTCUTS.allCaps), (e: ReturnType<typeof open>) => e.getAttributes('textStyle').caps === 'uppercase'],
    ['double underline', (e: ReturnType<typeof open>) => e.commands.keyboardShortcut(DEFAULT_SHORTCUTS.doubleUnderline), (e: ReturnType<typeof open>) => e.isActive('underline', { lineStyle: 'double' })],
    ['alignment', (e: ReturnType<typeof open>) => e.chain().setTextAlign('center').run(), (e: ReturnType<typeof open>) => e.state.selection.$from.parent.attrs.textAlign === 'center'],
  ] as const)('%s', (_name, act, holds) => {
    const editor = open('<p><span style="font-size: 14pt">abc</span></p><p>def</p>');
    select(editor, 1, 4);
    act(editor);
    select(editor, 6, 9);
    expect(holds(editor)).toBe(false);
    expect(editor.commands.keyboardShortcut('F4')).toBe(true);
    expect(holds(editor)).toBe(true);
    // The first run's size is not part of the action.
    expect(editor.getAttributes('textStyle').fontSize ?? null).toBe(null);
    editor.commands.undo();
    select(editor, 6, 9);
    expect(holds(editor)).toBe(false);
    editor.destroy();
  });

  it('repeats an inserted table row', () => {
    const editor = open('<table><tr><td><p>a</p></td></tr></table>');
    select(editor, 3);
    editor.chain().addRowAfter().run();
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true }));
    editor.commands.insertContent('x');
    expect(editor.state.doc.child(0).childCount).toBe(3);
    expect(editor.state.doc.child(0).lastChild!.textContent).toBe('x');
    editor.destroy();
  });

  it('runs from Ctrl+Y only where there is nothing to redo', () => {
    const editor = open('<p>abc</p><p>def</p>');
    select(editor, 1, 4);
    editor.chain().toggleItalic().run();
    select(editor, 6, 9);
    editor.commands.keyboardShortcut('Mod-y');
    expect(editor.isActive('italic')).toBe(true);
    expect(repeatLast(open('<p>x</p>'))).toBe(false);
    editor.destroy();
  });
});

// Ctrl+M clears both, Ctrl+Space the runs' formatting, Ctrl+Q the paragraph's; a selection
// clears its own text, a bare caret the whole block.
describe('clearing direct formatting', () => {
  const html = '<p style="text-align: center"><strong>abc</strong> <strong>def</strong></p>';
  const bold = (editor: ReturnType<typeof open>, from: number, to: number) => editor.state.doc.rangeHasMark(from, to, editor.schema.marks.bold);
  it.each([
    ['clearFormatting', 1, 4, false, null],
    ['clearCharFormatting', 1, 4, false, 'center'],
    ['clearCharFormatting', 1, undefined, false, 'center'],
    ['resetParagraph', 1, 4, true, null],
  ] as const)('%s from %i to %s', (id, from, to, keepsFirst, align) => {
    const editor = open(html);
    select(editor, from, to);
    editor.commands.keyboardShortcut(DEFAULT_SHORTCUTS[id]);
    expect(bold(editor, 1, 4)).toBe(keepsFirst);
    expect(bold(editor, 5, 8)).toBe(keepsFirst || to !== undefined);
    expect(editor.state.doc.child(0).attrs.textAlign ?? null).toBe(align);
    editor.destroy();
  });
});

// Ctrl+click selects the sentence under the pointer, its trailing space included.
describe('sentence selection', () => {
  it.each([
    [3, 'One two. '],
    [12, 'Three four? '],
    [24, 'Five'],
  ])('at %i', (pos, sentence) => {
    const editor = open('<p>One two. Three four? Five</p>');
    const click = (init: MouseEventInit) => editor.view.someProp('handleClick', (f) => f(editor.view, pos, new MouseEvent('click', init)));
    expect(click({})).toBeFalsy();
    expect(click({ ctrlKey: true })).toBe(true);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe(sentence);
    editor.destroy();
  });
});

describe('Delete', () => {
  it.each([
    ['in a cell', '<table><tr><td><p style="text-align: center"></p></td></tr></table>', 3],
    ['in the document', '<p style="text-align: center"></p>', 1],
  ])('keeps an empty block alone %s', (_name, html, at) => {
    const editor = open(html);
    select(editor, at);
    editor.commands.keyboardShortcut('Delete');
    expect(JSON.stringify(editor.getJSON())).toContain('"textAlign":"center"');
    editor.destroy();
  });
});

// A frame out of the text has no caret position to arrow to: Shift+F4 selects the next one
// and, with one selected, Tab and Shift+Tab go round them all.
describe('selecting a frame by keyboard', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
  it('reaches every picture in turn', () => {
    // jsdom lays nothing out; the selection's scroll asks for rectangles.
    const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
    Range.prototype.getClientRects ??= () => [rect] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect ??= () => rect as DOMRect;
    const editor = open(`<p>a <img src="${PNG}" alt="one"> b</p><p>c</p><p><img src="${PNG}" alt="two"></p>`);
    select(editor, 1);
    const picked = () => (editor.state.selection as unknown as { node?: { attrs: { alt: string } } }).node?.attrs.alt;
    // Real key events: the keyboardShortcut command keeps a handler's steps, not its selection.
    const key = (k: string, shiftKey = false) => editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }));
    key('F4', true);
    expect(picked()).toBe('one');
    key('Tab');
    expect(picked()).toBe('two');
    key('Tab');
    expect(picked()).toBe('one');
    key('Tab', true);
    expect(picked()).toBe('two');
    editor.destroy();
  });
});

// Ctrl with one Shift key, pressed and released alone, sets the paragraph's direction;
// any other key in between makes it that key's shortcut instead.
describe('text direction chord', () => {
  const key = (editor: ReturnType<typeof open>, type: 'keydown' | 'keyup', init: KeyboardEventInit) =>
    editor.view.dom.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));
  const chord = (editor: ReturnType<typeof open>, code: 'ShiftLeft' | 'ShiftRight', extra?: string) => {
    key(editor, 'keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true });
    key(editor, 'keydown', { key: 'Shift', code, ctrlKey: true, shiftKey: true });
    if (extra) key(editor, 'keydown', { key: extra, code: `Key${extra.toUpperCase()}`, ctrlKey: true, shiftKey: true });
    key(editor, 'keyup', { key: 'Shift', code, ctrlKey: true });
    key(editor, 'keyup', { key: 'Control', code: 'ControlLeft' });
  };

  it.each([
    ['Ctrl+Right Shift', 'ShiftRight', undefined, null, 'rtl'],
    ['Ctrl+Left Shift', 'ShiftLeft', undefined, 'rtl', 'ltr'],
    ['Ctrl+Shift+S', 'ShiftRight', 's', null, null],
  ] as const)('%s', (_name, code, extra, before, after) => {
    const editor = open(`<p${before ? ` dir="${before}"` : ''}>abc</p><p>def</p>`);
    select(editor, 2);
    chord(editor, code, extra);
    expect(editor.state.doc.child(0).attrs.dir).toBe(after);
    expect(editor.state.doc.child(1).attrs.dir).toBe(null);
    editor.destroy();
  });
});

function press(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent('keydown', init);
}

describe('undo and redo from the chrome', () => {
  it('reaches the editor from a button, never from a text field or an editor', () => {
    const div = document.createElement('div');
    div.className = 'ProseMirror';
    div.setAttribute('contenteditable', 'true');
    const inEditor = div.appendChild(document.createElement('span'));
    const targets: [Element, boolean][] = [
      [document.createElement('button'), true], [document.createElement('input'), false],
      [document.createElement('textarea'), false], [document.createElement('select'), false], [inEditor, false],
    ];
    for (const [el, routed] of targets) {
      const t = el as HTMLElement;
      expect(chromeHistoryKey(press({ key: 'z', ctrlKey: true }), t)).toBe(routed ? 'undo' : null);
      expect(chromeHistoryKey(press({ key: 'Z', ctrlKey: true, shiftKey: true }), t)).toBe(routed ? 'redo' : null);
      expect(chromeHistoryKey(press({ key: 'y', ctrlKey: true }), t)).toBe(routed ? 'redo' : null);
      expect(chromeHistoryKey(press({ key: 'z' }), t)).toBe(null);
    }
  });
});

describe('matchesEvent', () => {
  it('requires every modifier to agree', () => {
    expect(matchesEvent(press({ key: 'o', ctrlKey: true }), DEFAULT_SHORTCUTS.open)).toBe(true);
    expect(matchesEvent(press({ key: 'o', metaKey: true }), DEFAULT_SHORTCUTS.open)).toBe(true);
    expect(matchesEvent(press({ key: 'o' }), DEFAULT_SHORTCUTS.open)).toBe(false);
    // Ctrl+Shift+S must stay free for strikethrough.
    expect(matchesEvent(press({ key: 'S', ctrlKey: true, shiftKey: true }), DEFAULT_SHORTCUTS.save)).toBe(false);
  });

  it('distinguishes F3 from Shift+F3', () => {
    expect(matchesEvent(press({ key: 'F3' }), DEFAULT_SHORTCUTS.findNext)).toBe(true);
    expect(matchesEvent(press({ key: 'F3', shiftKey: true }), DEFAULT_SHORTCUTS.findNext)).toBe(false);
    expect(matchesEvent(press({ key: 'F3', shiftKey: true }), DEFAULT_SHORTCUTS.changeCase)).toBe(true);
    expect(matchesEvent(press({ key: 'G', metaKey: true, shiftKey: true }), DEFAULT_SHORTCUTS.findPrevious)).toBe(true);
  });

  it('matches digits by code, so keyboard layouts cannot break zoom reset', () => {
    expect(matchesEvent(press({ key: '0', code: 'Digit0', ctrlKey: true }), DEFAULT_SHORTCUTS.zoomReset)).toBe(true);
    expect(matchesEvent(press({ key: ')', code: 'Numpad0', ctrlKey: true }), DEFAULT_SHORTCUTS.zoomReset)).toBe(true);
  });

  it('takes Ctrl+Alt+letter by its key, unless the layout types a character there', () => {
    expect(matchesEvent(press({ key: 'm', code: 'KeyM', ctrlKey: true, altKey: true }), DEFAULT_SHORTCUTS.newComment)).toBe(true);
    // macOS: Cmd+Option+M reads as µ, which Cmd rules out as typing.
    expect(matchesEvent(press({ key: 'µ', code: 'KeyM', metaKey: true, altKey: true }), DEFAULT_SHORTCUTS.newComment)).toBe(true);
    // Windows AltGr (Ctrl+Alt) types µ on a German layout and ś on a Polish one.
    expect(matchesEvent(press({ key: 'µ', code: 'KeyM', ctrlKey: true, altKey: true }), DEFAULT_SHORTCUTS.newComment)).toBe(false);
    expect(matchesEvent(press({ key: 'ś', code: 'KeyS', ctrlKey: true, altKey: true }), DEFAULT_SHORTCUTS.splitView)).toBe(false);
  });

  it('accepts every spelling of the zoom keys', () => {
    for (const init of [{ key: '+' }, { key: '=' }, { key: 'Unidentified', code: 'NumpadAdd' }]) {
      expect(matchesEvent(press({ ...init, ctrlKey: true }), DEFAULT_SHORTCUTS.zoomIn)).toBe(true);
    }
    expect(matchesEvent(press({ key: '-', ctrlKey: true }), DEFAULT_SHORTCUTS.zoomOut)).toBe(true);
    expect(matchesEvent(press({ key: '+', ctrlKey: true }), DEFAULT_SHORTCUTS.zoomOut)).toBe(false);
  });
});

// The user's own keys override the table alone: every binding site, the hints and the
// overview read through it, and they last across a reload.
describe('own keys', () => {
  const reset = () => setShortcutOverrides({});

  it('moves a key live, in the editor and the hint, and keeps it', () => {
    const editor = open('<p>abc</p>');
    select(editor, 1, 4);
    setShortcutOverrides({ allCaps: 'Mod-Alt-u', heading2: 'Mod-Shift-F2' });
    editor.commands.keyboardShortcut('Mod-Shift-a');
    expect(editor.getAttributes('textStyle').caps ?? null).toBe(null);
    editor.commands.keyboardShortcut('Mod-Alt-u');
    expect(editor.getAttributes('textStyle').caps).toBe('uppercase');
    editor.commands.keyboardShortcut('Mod-Shift-F2');
    expect(editor.state.doc.child(0).attrs.styleName).toMatch(/2/);
    expect(shortcutHint('allCaps')).toBe('Ctrl+Alt+U');
    expect(JSON.parse(localStorage.getItem('edentext-shortcuts')!)).toEqual({ allCaps: 'Mod-Alt-u', heading2: 'Mod-Shift-F2' });
    reloadShortcutOverrides();
    expect(shortcutHint('heading2')).toBe('Ctrl+Shift+F2');
    reset();
    expect(localStorage.getItem('edentext-shortcuts')).toBe(null);
    expect(shortcutHint('allCaps')).toBe('Ctrl+Shift+A');
    editor.destroy();
  });

  it('runs a window key on its new combo', () => {
    setShortcutOverrides({ save: 'Mod-Alt-F5' });
    expect(matchesEvent(press({ key: 'F5', ctrlKey: true, altKey: true }), shortcut('save'))).toBe(true);
    expect(matchesEvent(press({ key: 's', ctrlKey: true }), shortcut('save'))).toBe(false);
    reset();
  });

  it('finds what a key already runs, on any platform', () => {
    expect(shortcutConflict('allCaps', 'Mod-Shift-k', {})).toEqual({ id: 'smallCaps' });
    expect(shortcutConflict('allCaps', 'Mod-b', {})).toEqual({ reserved: 'Mod-b' });
    // Control+Space on a Mac is Ctrl+Space elsewhere, where Mod-Space clears the runs.
    expect(shortcutConflict('allCaps', 'Ctrl-Space', {})).toEqual({ id: 'clearCharFormatting' });
    // A key someone moved away is free, the one it moved to is taken.
    expect(shortcutConflict('allCaps', 'Mod-Shift-k', { smallCaps: 'Mod-Alt-k' })).toBe(null);
    expect(shortcutConflict('allCaps', 'Mod-Alt-k', { smallCaps: 'Mod-Alt-k' })).toEqual({ id: 'smallCaps' });
    expect(withSwap({}, 'allCaps', 'Mod-Shift-k', 'smallCaps')).toEqual({ allCaps: 'Mod-Shift-k', smallCaps: 'Mod-Shift-a' });
    expect(withSwap({ allCaps: 'Mod-Shift-k', smallCaps: 'Mod-Shift-a' }, 'allCaps', 'Mod-Shift-a', 'smallCaps')).toEqual({});
  });

  it.each([
    [{ key: 'n', code: 'KeyN', ctrlKey: true }, false, { refused: 'browser' }],
    [{ key: 'a', code: 'KeyA' }, false, { refused: 'needsModifier' }],
    [{ key: 'Control', code: 'ControlLeft', ctrlKey: true }, false, { refused: 'modifierOnly' }],
    [{ key: 'µ', code: 'KeyM', ctrlKey: true, altKey: true }, false, { refused: 'altGr' }],
    [{ key: 'm', code: 'KeyM', ctrlKey: true, altKey: true }, false, { combo: 'Mod-Alt-m' }],
    [{ key: '>', code: 'Period', ctrlKey: true, shiftKey: true }, false, { combo: 'Mod-Shift-.' }],
    [{ key: '²', code: 'Digit2', ctrlKey: true, altKey: true }, false, { combo: 'Mod-Alt-2' }],
    [{ key: 'F7', code: 'F7', shiftKey: true }, false, { combo: 'Shift-F7' }],
    [{ key: 'K', code: 'KeyK', metaKey: true, ctrlKey: true, shiftKey: true }, true, { combo: 'Mod-Ctrl-Shift-k' }],
    [{ key: 'q', code: 'KeyQ', metaKey: true }, true, { refused: 'browser' }],
  ] as const)('reads %o as a combo', (init, mac, result) => {
    expect(comboFromEvent(press(init), mac)).toEqual(result);
  });
});

describe('growing and shrinking the font', () => {
  it('steps each run from its own size, over a selection in several', () => {
    const editor = open({ type: 'doc', content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Head' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'small ' }, { type: 'text', text: 'big', marks: [{ type: 'textStyle', attrs: { fontSize: '24pt', color: '#0070C0' } }] }] },
    ] });
    const runs = () => {
      const out: [string, string, string | null][] = [];
      editor.state.doc.descendants((n) => { if (n.isText) { const a = n.marks[0]?.attrs ?? {}; out.push([n.text!, a.fontSize, a.color ?? null]); } });
      return out;
    };
    const before = editor.getJSON();
    editor.commands.selectAll();
    expect(stepFontSize(editor, -1)).toBe(true);
    expect(runs()).toEqual([['Head', '16pt', null], ['small ', '11pt', null], ['big', '20pt', '#0070C0']]);
    expect(stepFontSize(editor, 1)).toBe(true);
    expect(runs()).toEqual([['Head', '18pt', null], ['small ', '12pt', null], ['big', '24pt', '#0070C0']]);
    editor.commands.undo();
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.destroy();
  });
});
