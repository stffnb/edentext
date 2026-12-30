// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { UndoRedo } from '@tiptap/extensions';
import { AutoCorrect, autoCorrectFix, quoteLang } from '../../src/lib/editor/extensions/autoCorrect';
import { DEFAULT_AUTOCORRECT, type AutoCorrectOptions } from '../../src/lib/storage/autoCorrect';
import { setAutoCorrect } from '../../src/lib/storage/autoCorrect.svelte';
import { setOverwrite, toggleOverwrite } from '../../src/lib/editor/overwrite.svelte';
import { extensions } from '../../src/lib/editor/extensions';
import { plainText } from '../../src/lib/export/textExport';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';

// `before` is the block text up to and including the character just typed; the fix is
// applied to it, so a case reads as "type this, get that".
function typed(before: string, lang = 'en', opts: AutoCorrectOptions = DEFAULT_AUTOCORRECT): string {
  const fix = autoCorrectFix(before, opts, lang);
  if (!fix) return before;
  return before.slice(0, fix.offset) + fix.text + before.slice(fix.offset + fix.length);
}

describe('autoCorrectFix', () => {
  it('replaces LibreOffice\'s default table entries', () => {
    expect(typed('a --> ')).toBe('a --> '); // only on the closing character
    expect(typed('a -->')).toBe('a →');
    expect(typed('a <--')).toBe('a ←');
    expect(typed('a <-->')).toBe('a ↔');
    expect(typed('a ==>')).toBe('a ⇒');
    expect(typed('a <==>')).toBe('a ⇔');
    expect(typed('(C)')).toBe('©');
    expect(typed('x (tm)')).toBe('x ™');
    expect(typed('and...')).toBe('and…');
    expect(typed('+/-')).toBe('±');
    expect(typed('a ->')).toBe('a →');
    expect(typed('1/2 ')).toBe('½ ');
    expect(typed('take 3/4.')).toBe('take ¾.');
    expect(typed('1/25 ')).toBe('1/25 ');
  });

  it('applies the user\'s own entries once the word is finished', () => {
    const own = (before: string) => {
      const fix = autoCorrectFix(before, DEFAULT_AUTOCORRECT, 'en', [{ from: 'mfg', to: 'Mit freundlichen Grüßen' }]);
      return fix ? before.slice(0, fix.offset) + fix.text + before.slice(fix.offset + fix.length) : before;
    };
    expect(own('Bis bald, mfg')).toBe('Bis bald, mfg');
    expect(own('Bis bald, mfg.')).toBe('Bis bald, Mit freundlichen Grüßen.');
    expect(own('mfgx ')).toBe('Mfgx ');
  });

  it('replaces dashes the way LibreOffice does', () => {
    expect(typed('A - B ')).toBe('A – B ');
    expect(typed('A -- B ')).toBe('A – B ');
    expect(typed('A--B ')).toBe('A—B ');
    expect(typed('A-B ')).toBe('A-B ');
    expect(typed('A - B')).toBe('A - B'); // not until the word is finished
  });

  it('leaves a web or mail address and a path as typed, quotes round it aside', () => {
    for (const s of ['see http://x.org/a--b ', 'mail a--b@x.org ', 'go www.x.org/1/2 ', 'at C:\\a--b ', 'see <https://x.org/(c)>'])
      expect(typed(s)).toBe(s);
    expect(typed('visit "www.x.org"')).toBe('visit "www.x.org”');
    expect(typed('a--b ')).toBe('a—b ');
  });

  it('opens and closes quotes per language', () => {
    expect(typed('"')).toBe('“');
    expect(typed('say "')).toBe('say “');
    expect(typed('say “word"')).toBe('say “word”');
    expect(typed('"', 'de')).toBe('„');
    expect(typed('sag „Wort"', 'de')).toBe('sag „Wort“');
    expect(typed('"', 'fr')).toBe('«\u00A0');
    expect(typed('dit «\u00A0mot"', 'fr')).toBe('dit «\u00A0mot\u00A0»');
    expect(typed("l'", 'fr')).toBe('l’');
    expect(typed('"', 'ru')).toBe('«');
    expect(typed('он сказал «слово"', 'ru')).toBe('он сказал «слово»');
    expect(typed('"', 'uk')).toBe('«');
    expect(typed("м'", 'uk')).toBe('м’'); // after a letter, an apostrophe as in LibreOffice
    expect(typed("„слово'", 'uk')).toBe('„слово“'); // unless it closes an open quote
    expect(typed('powiedział „słowo"', 'pl')).toBe('powiedział „słowo”');
    expect(typed("geht'", 'de')).toBe('geht’');
    expect(typed("don'")).toBe('don’'); // an apostrophe mid-word closes, as in LibreOffice
    expect(typed("'")).toBe('‘');
    // LibreOffice's locale data: Arabic keeps the straight double quote, Persian takes guillemets.
    expect(typed('قال "كلمة"', 'ar-SA')).toBe('قال "كلمة"');
    expect(typed("'", 'ar-SA')).toBe('‘');
    expect(typed('"', 'fa-IR')).toBe('«');
  });

  it('leaves an address at the start of a sentence as typed', () => {
    for (const t of ['anna.', 'www.', 'https:', 'See below. anna.', 'anna.berger@example.org ']) expect(typed(t)).toBe(t);
    expect(typed('hello. ')).toBe('Hello. ');
    expect(typed('note: ')).toBe('Note: ');
  });

  it('capitalizes the first letter of a sentence', () => {
    expect(typed('hello ')).toBe('Hello ');
    expect(typed('Done. now ')).toBe('Done. Now ');
    expect(typed('Really? yes ')).toBe('Really? Yes ');
    expect(typed('Hello ')).toBe('Hello ');
  });

  it('leaves an abbreviation and an initial alone', () => {
    expect(typed('z.B. der ', 'de')).toBe('z.B. der ');
    expect(typed('etc. and ')).toBe('etc. and ');
    expect(typed('A. muster ')).toBe('A. muster ');
  });

  it('fixes TWo INitial CApitals', () => {
    expect(typed('WOrd ')).toBe('Word ');
    expect(typed('the WOrd.')).toBe('the Word.');
    expect(typed('ABC ')).toBe('ABC ');
    expect(typed('19 % USt.')).toBe('19 % USt.');
    expect(typed('Word ')).toBe('Word ');
  });

  it('follows the user\'s changes to the table and the exception lists', () => {
    const lists = { removed: ['-->'], abbreviations: ['Abs.', 'z. B.'], twoInitials: ['VMs'] };
    const entries = [{ from: '(C)', to: 'Copyright' }];
    const cases: [string, string][] = [
      ['a -->', 'a -->'], // removed
      ['a <--', 'a ←'], // still there
      ['(C)', 'Copyright'], // changed, fires where the built-in does
      ['(C) ', '(C) '], // not a second time on the space
      ['Abs. drei ', 'Abs. drei '], // own abbreviation
      ['z.B. der ', 'z.B. der '], // matched without spaces
      ['etc. and ', 'etc. And '], // not on this list
      ['VMs ', 'VMs '],
      ['WOrd ', 'Word '],
    ];
    for (const [before, after] of cases) {
      const fix = autoCorrectFix(before, DEFAULT_AUTOCORRECT, 'en', entries, lists);
      expect(fix ? before.slice(0, fix.offset) + fix.text + before.slice(fix.offset + fix.length) : before, before).toBe(after);
    }
    for (const s of ['CDs ', 'MSc ', 'a BSc, ', 'MPhil ', 'DJs ']) expect(typed(s)).toBe(s); // on the default list
  });

  it('honours the switches', () => {
    const off = { ...DEFAULT_AUTOCORRECT, quotes: false, dashes: false, replacements: false, capitalize: false, twoInitials: false };
    expect(typed('"', 'en', off)).toBe('"');
    expect(typed('A - B ', 'en', off)).toBe('A - B ');
    expect(typed('a -->', 'en', off)).toBe('a -->');
    expect(typed('hello ', 'en', off)).toBe('hello ');
    expect(typed('WOrd ', 'en', off)).toBe('WOrd ');
  });
});

// Traditional Chinese takes the corner brackets; Simplified keeps the English pair, which
// is the convention there.
describe('Chinese quotes', () => {
  it('opens and closes with corner brackets in Traditional Chinese', () => {
    expect(typed('他說："', 'zh-TW')).toBe('他說：「');
    expect(typed('他說：「中文"', 'zh-TW')).toBe('他說：「中文」');
    expect(typed('答え："', 'ja-JP')).toBe('答え：「');
    expect(typed('彼は「日本"', 'ja-JP')).toBe('彼は「日本」');
    expect(typed("他說：'", 'zh-TW')).toBe('他說：『');
  });

  it('keeps the English pair in Simplified Chinese', () => {
    expect(typed('他说："', 'zh-CN')).toBe('他说：“');
    expect(typed('他说：“中文"', 'zh-CN')).toBe('他说：“中文”');
  });

  // A quote after a Han character with no space before it still opens where the
  // punctuation says so — and a western sentence is unaffected.
  it('leaves the western rule alone', () => {
    expect(typed('he said "')).toBe('he said “');
    expect(typed('he said “word"')).toBe('he said “word”');
  });
});

// A quote takes the language at the caret, not the document's.
describe('quote language', () => {
  const de = { main: 'de-DE', west: 'de-DE', asian: null };
  const block = { langAsian: 'zh-TW' };
  it('follows the script before it, then the block, then the document', () => {
    expect(quoteLang('他說："', '', undefined, block, de)).toBe('zh-TW');
    expect(quoteLang('Er sagt "', '', undefined, block, de)).toBe('de-DE');
    expect(quoteLang('"', '', undefined, block, de)).toBe('zh-TW');
    expect(quoteLang('"', '中文', undefined, { lang: 'de-DE', langAsian: 'zh-TW' }, de)).toBe('zh-TW');
    expect(quoteLang('"', '', undefined, undefined, de)).toBe('de-DE');
    expect(quoteLang('中"', '', { langAsian: 'ja-JP' }, block, de)).toBe('ja-JP');
    expect(quoteLang('中"', '', undefined, undefined, de)).toBe('en');
  });
});

describe('typed lists and emphasis', () => {
  const make = (html: string) => {
    const ed = new Editor({ element: document.createElement('div'), extensions, content: html });
    ed.commands.setTextSelection(ed.state.doc.content.size - 1);
    return ed;
  };
  const type = (ed: Editor, text: string) => {
    for (const ch of text) {
      const at = ed.state.selection.from;
      if (!ed.view.someProp('handleTextInput', (f) => f(ed.view, at, at, ch, () => ed.state.tr.insertText(ch, at, at)))) ed.commands.insertContent(ch);
    }
  };
  const enter = (ed: Editor) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter' });
    if (!ed.view.someProp('handleKeyDown', (f) => f(ed.view, event))) ed.commands.splitBlock();
  };
  const shape = (ed: Editor) => ed.state.doc.content.content.map((n) => `${n.type.name}:${n.textContent}`);

  it('takes a paragraph the column flow cut at a page as one: a word typed at the cut is no sentence start', () => {
    const p = (text: string, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
    const ed = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [
      { type: 'columns', attrs: { count: 2 }, content: [p('First'), p('Col 42 grow')] },
      { type: 'columns', attrs: { count: 2 }, content: [p('tail', { joinPrev: true }), p('Next')] },
    ] } });
    let at = -1;
    ed.state.doc.descendants((n, pos) => { if (at < 0 && n.textContent === 'tail') at = pos + 1; });
    ed.commands.setTextSelection(at);
    type(ed, 'grow ');
    expect(ed.state.doc.textContent).toContain('grow tail');
    // A part that is a paragraph of its own still starts a sentence.
    const own = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [p('Col 42.'), p('tail')] } });
    own.commands.setTextSelection(own.state.doc.content.size - 5);
    type(own, 'grow ');
    expect(own.state.doc.textContent).toContain('Grow tail');
    ed.destroy();
    own.destroy();
  });

  it('writes on small after a German salutation, and starts a sentence everywhere else', () => {
    const typedAfter = (lang: string, ...lines: string[]) => {
      const content = [...lines, ''].map((text) => ({ type: 'paragraph', attrs: { lang }, content: text ? [{ type: 'text', text }] : [] }));
      const ed = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content } });
      ed.commands.setTextSelection(ed.state.doc.content.size - 1);
      type(ed, 'vielen Dank. gern ');
      const text = ed.state.doc.lastChild!.textContent;
      ed.destroy();
      return text;
    };
    expect(typedAfter('de-DE', 'Guten Tag,')).toBe('vielen Dank. Gern ');
    expect(typedAfter('de-AT', 'Guten Tag,', '')).toBe('vielen Dank. Gern ');
    expect(typedAfter('de-DE', 'Guten Tag')).toBe('Vielen Dank. Gern ');
    expect(typedAfter('en-US', 'Dear all,')).toBe('Vielen Dank. Gern ');
  });

  it('makes a list of a typed marker on Enter only, and goes on with the list before', () => {
    const ed = make('<p>1. Januar</p>');
    expect(shape(ed)).toEqual(['paragraph:1. Januar']);
    enter(ed);
    expect(shape(ed)).toEqual(['orderedList:Januar']);
    type(ed, 'Februar');
    expect(ed.state.doc.firstChild!.childCount).toBe(2);
    ed.destroy();
    const bullets = make('<ul><li><p>a</p></li></ul><p>- b</p>');
    enter(bullets);
    expect(bullets.state.doc.firstChild!.type.name).toBe('bulletList');
    expect(bullets.state.doc.firstChild!.childCount).toBe(3);
    bullets.destroy();
  });

  // Each case is typed as whole paragraphs, Enter after each; the labels are what the page shows.
  const typedAs = (lines: string[], html = '<p></p>') => {
    const ed = make(html);
    for (const line of lines) {
      type(ed, line);
      ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
    }
    return ed;
  };
  const shown = (ed: Editor) => plainText(ed.state.doc.content, builtinStyleSheet()).split('\n').map((l) => l.replace('\t', ' ')).filter((l) => / \S/.test(l)).join('|');
  const LEAVE = ''; // Enter in the empty item ends the list

  it.each<[string, string[], string]>([
    ['1.', ['1. Ab', 'Cd'], '1. Ab|2. Cd'],
    ['1)', ['1) Ab', 'Cd'], '1) Ab|2) Cd'],
    ['(1)', ['(1) Ab', 'Cd'], '(1) Ab|(2) Cd'],
    ['a)', ['a) Ab', 'Cd'], 'a) Ab|b) Cd'],
    ['(a)', ['(a) Ab', 'Cd'], '(a) Ab|(b) Cd'],
    ['a full stop at any number', ['7. Ab', 'Cd'], '7. Ab|8. Cd'],
    ['a bracket at any number', ['3) Ab', 'Cd'], '3) Ab|4) Cd'],
    ['a year in brackets', ['(2024) Ab'], '(2024) Ab'],
    ['a pair of brackets past 1', ['(3) Ab', 'Cd'], '(3) Ab'],
    ['a letter past a', ['(i) Ab', 'b) Cd'], '(i) Ab|b) Cd'],
    ['a letter with a full stop', ['a. Ab'], 'A. Ab'],
    ['brackets that do not pair', ['(1. Ab', '(a Cd'], '(1. Ab|(a Cd'],
    ['the next number after a list', ['(1) Ab', 'Cd', LEAVE, '(3) Ef', 'Gh'], '(1) Ab|(2) Cd|(3) Ef|(4) Gh'],
    ['the next letter after a list', ['a) Ab', LEAVE, 'b) Cd'], 'a) Ab|b) Cd'],
    ['a number after a list that is not the next', ['(1) Ab', LEAVE, '(3) Cd'], '(1) Ab|(3) Cd'],
    ['a list with another label', ['(1) Ab', LEAVE, '2) Cd'], '(1) Ab|2) Cd'],
    ['a full stop after a letter list', ['a) Ab', LEAVE, '2. Cd'], 'a) Ab|2. Cd'],
    ['the first number again', ['(1) Ab', LEAVE, '(1) Cd'], '(1) Ab|(1) Cd'],
  ])('makes a list with the label typed: %s', (_name, lines, want) => {
    const ed = typedAs(lines);
    expect(shown(ed)).toBe(want);
    ed.destroy();
  });

  it('counts on from the list above a picture or text between them, a step added there too', () => {
    for (const [marker, next, want] of [['1.', '3.', '1. A|2. new|3. B|4. C|5. D'], ['(1)', '(3)', '(1) A|(2) new|(3) B|(4) C|(5) D']]) {
      const ed = typedAs([`${marker} A`, 'B', LEAVE, 'between', `${next} C`, 'D']);
      let at = 0;
      ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'A') at = pos + 1; });
      ed.commands.setTextSelection(at);
      ed.commands.splitListItem('listItem');
      type(ed, 'new');
      expect(shown(ed).replace('|between', '')).toBe(want);
      ed.destroy();
    }
    const other = typedAs(['1. A', LEAVE, 'between', '5. C']);
    expect(other.state.doc.lastChild!.attrs).toMatchObject({ start: 5, continueNumbering: false });
    other.destroy();
  });

  it('gives the typed marker back with one undo, whatever its form', () => {
    for (const marker of ['1.', '1)', '(1)', 'a)', '(a)', '-']) {
      const ed = typedAs([`${marker} Ab`]);
      expect(ed.state.doc.firstChild!.type.name).toMatch(/List$/);
      ed.commands.undo();
      expect(shape(ed)).toEqual([`paragraph:${marker} Ab`]);
      ed.commands.redo();
      expect(ed.state.doc.firstChild!.childCount).toBe(2);
      ed.destroy();
    }
  });

  it('overwrites the text after the caret in overwrite mode, never past its paragraph', () => {
    const ed = make('<p>abcd</p><p>next</p>');
    ed.commands.setTextSelection(2);
    toggleOverwrite();
    try {
      type(ed, 'XYZW');
      expect(shape(ed)).toEqual(['paragraph:aXYZW', 'paragraph:next']);
    } finally { setOverwrite(false); }
    type(ed, '1');
    expect(shape(ed)[0]).toBe('paragraph:aXYZW1');
    ed.destroy();
  });

  it('draws the same horizontal line from --- and from the insert command', () => {
    const rules = (ed: Editor) => ed.state.doc.content.content.map((n) => `${n.textContent}|${n.attrs.borderBottom ?? ''}`);
    const typedLine = make('<p></p>');
    type(typedLine, '---');
    enter(typedLine);
    typedLine.commands.undo();
    expect(rules(typedLine)).toEqual(['---|']);
    enter(typedLine);
    type(typedLine, 'after');
    const inserted = make('<p>text</p>');
    inserted.commands.insertHorizontalLine();
    type(inserted, 'after');
    expect(rules(typedLine)).toEqual(['|0.5pt solid #000000', 'after|']);
    expect(rules(inserted)).toEqual(['text|', '|0.5pt solid #000000', 'after|']);
    typedLine.destroy();
    inserted.destroy();
  });

  it('leaves the paragraph after a drawn line the box it was typed in', () => {
    const ed = make('<p data-bg="#FFFF00" data-pborder-left="1pt solid #FF0000"></p>');
    type(ed, '---');
    enter(ed);
    const [line, after] = ed.state.doc.content.content.map((n) => n.attrs);
    expect([line.borderBottom, after.borderBottom, after.borderLeft, after.backgroundColor]).toEqual(['0.5pt solid #000000', null, '1pt solid #FF0000', '#FFFF00']);
    ed.destroy();
  });

  it('keeps every character of a line to sign on', () => {
    for (const row of ['__________', '----------', '___ Name', '__________\t__________']) {
      const ed = make('<p></p>');
      type(ed, row);
      enter(ed);
      expect(ed.state.doc.content.content.map((n) => `${n.textContent}|${n.attrs.borderBottom ?? ''}`)).toEqual([`${row}|`, '|']);
      ed.destroy();
    }
  });

  it('sets *x* bold and _x_ italic, and leaves both and the lists alone when switched off', () => {
    const ed = make('<p></p>');
    type(ed, 'a *b* _c_ ');
    const marks = (name: string) => { let t = ''; ed.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === name)) t += n.text; }); return t; };
    expect([marks('bold'), marks('italic')]).toEqual(['b', 'c']);
    ed.destroy();
    setAutoCorrect({ ...DEFAULT_AUTOCORRECT, emphasis: false, lists: false });
    try {
      const off = make('<p>1. X</p>');
      type(off, ' *b*');
      enter(off);
      expect(shape(off)).toEqual(['paragraph:1. X *b*', 'paragraph:']);
      off.destroy();
    } finally { setAutoCorrect({ ...DEFAULT_AUTOCORRECT }); }
  });
});

describe('AutoCorrect', () => {
  it('takes back only the correction on the first undo', () => {
    const ed = new Editor({ extensions: [Document, Paragraph, Text, UndoRedo, AutoCorrect], content: '<p>a --</p>' });
    const at = ed.state.doc.content.size - 1;
    ed.view.someProp('handleTextInput', (f) => f(ed.view, at, at, '>', () => ed.state.tr));
    expect(ed.getText()).toBe('a →');
    ed.commands.undo();
    expect(ed.getText()).toBe('a -->');
    ed.commands.undo();
    expect(ed.getText()).toBe('a --');
    ed.destroy();
  });
});

// Enter and Tab end a word too, but arrive as keys and never as text.
describe('a word ended by a key', () => {
  const press = (ed: Editor, key: string, init: KeyboardEventInit = {}) =>
    ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: key === 'Tab' ? 9 : 13, bubbles: true, cancelable: true, ...init }));
  const type = (ed: Editor, text: string) => {
    for (const c of text) {
      const { from, to } = ed.state.selection;
      if (!ed.view.someProp('handleTextInput', (f) => f(ed.view, from, to, c, () => ed.state.tr.insertText(c)))) ed.view.dispatch(ed.state.tr.insertText(c));
    }
  };
  const open = (html: string, at = 1) => {
    const ed = new Editor({ extensions, content: html });
    ed.commands.setTextSelection(at);
    return ed;
  };
  const blocks = (ed: Editor) => {
    const out: string[] = [];
    ed.state.doc.descendants((n) => { if (n.isTextblock) out.push(n.textBetween(0, n.content.size, undefined, '|')); return !n.isTextblock; });
    return out;
  };

  it.each([
    ['a dash', 'A - b', 'A – b'],
    ['a fraction', 'Take 1/2', 'Take ½'],
    ['a sentence start', 'hello', 'Hello'],
    ['two capitals', 'My HOuse', 'My House'],
    ['an address', 'At http://x.org/a--b', 'At http://x.org/a--b'],
    ['a quote, corrected as it was typed', 'A "b"', 'A “b”'],
  ])('%s, by Enter, a line break and in a cell', (_name, text, want) => {
    const ed = open('<p></p>');
    type(ed, text);
    press(ed, 'Enter');
    expect(blocks(ed).slice(0, 2)).toEqual([want, '']);
    expect(ed.state.selection.$from.parent.content.size).toBe(0);
    type(ed, text);
    press(ed, 'Enter', { shiftKey: true });
    expect(blocks(ed)[1]).toBe(`${want}|`);
    ed.destroy();

    const table = open('<table><tr><td><p></p></td><td><p></p></td></tr></table>', 4);
    type(table, text);
    press(table, 'Tab');
    expect(blocks(table).slice(0, 2)).toEqual([want, '']);
    expect(table.state.selection.$from.index(-2)).toBe(1);
    table.destroy();
  });

  it('is taken back alone by the first undo, and comes back with a redo', () => {
    const ed = open('<p></p>');
    type(ed, 'A - b');
    press(ed, 'Enter');
    ed.commands.undo();
    expect(blocks(ed).slice(0, 2)).toEqual(['A - b', '']);
    ed.commands.redo();
    expect(blocks(ed).slice(0, 2)).toEqual(['A – b', '']);
    ed.destroy();
  });

  it('goes with a list made on Enter and leaves a list item moved in by Tab alone', () => {
    const ed = open('<p></p>');
    type(ed, '1. A - b');
    press(ed, 'Enter');
    expect(ed.state.doc.firstChild!.type.name).toBe('orderedList');
    expect(blocks(ed).slice(0, 2)).toEqual(['A – b', '']);
    type(ed, 'hello');
    press(ed, 'Tab');
    expect(blocks(ed)[1]).toBe('hello');
    ed.destroy();
  });

  it('keeps the format waiting at the new caret', () => {
    const ed = open('<p></p>');
    ed.commands.setBold();
    type(ed, 'A - b');
    press(ed, 'Enter');
    type(ed, 'c');
    const [first, second] = [ed.state.doc.child(0), ed.state.doc.child(1)];
    expect(first.childCount).toBe(1);
    for (const p of [first, second]) expect(p.firstChild!.marks.map((m) => m.type.name)).toContain('bold');
    ed.destroy();
  });

  it('leaves text that was there, a composition and a switched-off rule alone', () => {
    const ed = open('<p>A - b</p>', 6);
    press(ed, 'Enter');
    expect(blocks(ed)[0]).toBe('A - b');
    type(ed, 'A - b');
    press(ed, 'Enter', { isComposing: true });
    expect(blocks(ed)[1]).toBe('A - b');
    setAutoCorrect({ ...DEFAULT_AUTOCORRECT, dashes: false });
    type(ed, ' - c');
    press(ed, 'Enter');
    setAutoCorrect(DEFAULT_AUTOCORRECT);
    expect(blocks(ed).some((b) => b.includes('–'))).toBe(false);
    ed.destroy();
  });
});
