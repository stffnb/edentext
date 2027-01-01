// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Typing goes on in the text: after a mouse click on the ribbon, the quick access bar or the
// status bar, while the keyboard, a menu, a field and a tap keep the focus where they put it;
// behind a form control just given its value, into a shape just drawn and behind a comment.
// run.mjs calls it; `node tests/dom/typingGoesOn.mjs` runs it alone. The chrome sweep
// (chrome.mjs) holds the same rule for every control of the ribbon.
import { checker, MOD, openApp, previewServer, settle, until } from '../browser.mjs';

const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
const row = (...texts) => ({ type: 'tableRow', content: texts.map((x) => ({ type: 'tableCell', content: [para(x)] })) });

async function load(page, content) {
  await page.evaluate((doc) => {
    document.querySelector('.tiptap').editor.commands.setContent(doc);
  }, { type: 'doc', content });
  await page.waitForTimeout(250);
}
const text = (page) => page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent);
const caret = (page, at) => page.evaluate(async (pos) => {
  const { editor } = document.querySelector('.tiptap');
  editor.view.focus();
  editor.commands.setTextSelection(pos);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}, at);

export async function chromeFocus(page, check) {
  await page.evaluate(() => {
    localStorage.setItem('edentext-quick-access', JSON.stringify({ position: 'above', commands: ['formattingMarks'] }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'edentext-quick-access' }));
  });
  await load(page, [para('Start'), { type: 'table', content: [row('one', 'two'), row('three', 'four')] }, para('end')]);
  const tab = (id) => page.locator(`.ribbon-tab[data-tab="${id}"]`).click();
  const at = () => page.evaluate(() => {
    const a = document.activeElement;
    return a?.closest('.tiptap') ? 'text' : a?.matches('input:not([type="range"])') ? 'field' : a?.closest('.ribbon, .statusbar') ? 'control' : 'nowhere';
  });
  const inText = () => until(async () => await at() === 'text', 2000);
  // Each click types a letter behind it: it must reach the text and press nothing again.
  const typesAfter = async (name, press) => {
    await caret(page, 6);
    const before = await text(page);
    await press();
    await page.waitForTimeout(150);
    await page.keyboard.type('x ');
    check(await until(async () => await text(page) === before.replace('Start', 'Startx '), 2000), `keys after ${name} go to the text (${JSON.stringify((await text(page)).slice(0, 12))}, focus ${await at()})`);
    await load(page, [para('Start'), { type: 'table', content: [row('one', 'two'), row('three', 'four')] }, para('end')]);
  };
  const cmd = (id) => page.locator(`.ribbon-body [data-cmd="${id}"]`).click();
  await typesAfter('a ribbon tab', () => tab('view'));
  for (const id of ['ruler', 'ruler', 'fieldShadings', 'zoomIn', 'zoomReset']) await typesAfter(id, () => cmd(id));
  await tab('home');
  for (const id of ['formattingMarks', 'formattingMarks']) await typesAfter(id, () => cmd(id));
  await typesAfter('a quick access button', () => page.locator('[data-pin="formattingMarks"]').click());
  await page.locator('[data-pin="formattingMarks"]').click();
  await typesAfter('the status bar’s zoom button', () => page.locator('.statusbar .zoom-btn').first().click());
  await typesAfter('the zoom slider let go of beside it', async () => {
    const b = await page.locator('.zoom-slider').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 8, b.y - 40, { steps: 3 });
    await page.mouse.up();
  });
  await page.evaluate(() => { const z = document.querySelector('.zoom-slider'); z.value = '100'; z.dispatchEvent(new Event('input', { bubbles: true })); });
  await typesAfter('the File menu opened and left with Escape', async () => {
    await page.locator('.ribbon-tab-file').click();
    await page.waitForTimeout(100);
    await page.keyboard.press('Escape');
  });
  await typesAfter('a command found by its name and Enter', async () => {
    for (let i = 0; i < 2; i++) {
      await page.locator('.cmd-search input').click();
      await page.keyboard.type('Ruler');
      await page.locator('#cmd-search-ruler').waitFor();
      await page.keyboard.press('Enter');
      await inText();
    }
  });

  // A cell selection outlives the click.
  await page.evaluate(() => {
    const { editor } = document.querySelector('.tiptap');
    const cells = [];
    editor.state.doc.descendants((n, p) => { if (n.type.name === 'tableCell') cells.push(p); });
    editor.view.focus();
    editor.commands.setCellSelection({ anchorCell: cells[0], headCell: cells[2] });
  });
  await tab('view');
  await cmd('ruler');
  check(await inText() && await page.evaluate(() => !!document.querySelector('.tiptap').editor.state.selection.$anchorCell), 'a click on a view switch keeps the cells selected');
  await cmd('ruler');
  await page.waitForTimeout(200);

  // What keeps the focus: a menu and its Escape by keyboard, a button pressed by a key, a field.
  await page.locator('.ribbon-body [data-cmd="ruler"]').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  check(await at() === 'control', 'Space on a ribbon button leaves the focus on it');
  await page.keyboard.press('Space');
  await tab('insert');
  await page.locator('.table-trigger').click();
  await page.waitForTimeout(200);
  check(await at() !== 'text' && await page.locator('.table-trigger[aria-expanded="true"]').count() === 1, 'an open picker does not hand the keys to the text');
  await page.keyboard.press('Escape');
  check(await inText() && await page.locator('.table-trigger[aria-expanded="false"]').count() === 1, 'Escape closes it and does');
  await tab('home');
  await page.locator('.ribbon-body input:visible').first().click();
  await page.waitForTimeout(200);
  check(await at() === 'field', 'a field in the ribbon keeps the focus');
  await page.keyboard.press('Escape');

  // A tap must not bring up the screen keyboard.
  await caret(page, 6);
  await tab('view');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    document.activeElement?.blur();
    const b = document.querySelector('.ribbon-body [data-cmd="ruler"]');
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  });
  await page.waitForTimeout(200);
  check(await at() !== 'text', 'a tap leaves the text without the focus');
  await cmd('ruler');

  // In a header the keys go back to the header.
  await tab('insert');
  await cmd('header');
  if (await page.locator('.ribbon-menu button:visible').count()) await page.locator('.ribbon-menu button:visible').first().click();
  await page.waitForSelector('.hf-active .tiptap');
  await tab('view');
  await cmd('ruler');
  check(await until(() => page.evaluate(() => !!document.activeElement?.closest('.hf-active .tiptap')), 2000), 'with a header open the keys go back to the header');
  await cmd('ruler');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    localStorage.removeItem('edentext-quick-access');
    window.dispatchEvent(new StorageEvent('storage', { key: 'edentext-quick-access' }));
  });
}

export async function controlTyping(page, check) {
  const items = [{ display: 'Aa', value: 'Aa' }];
  const shown = () => page.evaluate(() => {
    let out = '';
    document.querySelector('.tiptap').editor.state.doc.descendants((n) => {
      if (n.isText) out += n.text;
      else if (n.type.name === 'contentControl') out += `[${n.attrs.kind === 'checkbox' ? (n.attrs.checked ? 'x' : '') : n.attrs.text}]`;
    });
    return out;
  });
  const is = async (want, label) => check(await until(async () => await shown() === want, 2000), `${label} (${JSON.stringify(await shown())})`);
  const control = page.locator('.tiptap .pm-content-control');
  const put = async (kind) => {
    await load(page, [para('Go ', { type: 'contentControl', attrs: { kind, items, placeholder: 'choose', dateFormat: 'yyyy-MM-dd' } }, ' tail')]);
    await caret(page, 1);
  };
  const select = () => page.evaluate(() => { const { editor } = document.querySelector('.tiptap'); editor.view.focus(); editor.commands.setNodeSelection(4); });
  const undo = () => page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());

  await put('checkbox');
  await control.click();
  await page.keyboard.type('zz');
  await is('Go [x] zztail', 'typing goes on behind a box just ticked');
  await undo();
  await is('Go [x] tail', 'undo takes back the typing alone');
  await undo();
  await is('Go [] tail', 'and then the tick');
  for (const kind of ['dropdown', 'combobox']) {
    await put(kind);
    await control.click();
    await page.locator('.cc-item').first().click();
    await page.keyboard.type('zz');
    await is('Go [Aa] zztail', `typing goes on behind a ${kind} just chosen from`);
  }
  await put('text');
  await control.click();
  await page.keyboard.type('val');
  await page.keyboard.press('Enter');
  await page.keyboard.type('zz');
  await is('Go [val] zztail', 'and behind a text field just filled in');
  await put('text');
  await control.click();
  await page.keyboard.type('val');
  const b = await page.locator('.tiptap-host .tiptap').boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + 300);
  await is('Go [val] tail', 'a click beside the popover keeps what was typed there');
  await put('date');
  await control.click();
  await page.locator('.cc-popover input').fill('2026-03-04');
  await page.keyboard.type('zz');
  await is('Go [2026-03-04] zztail', 'and behind a date just picked');
  for (const kind of ['checkbox', 'dropdown', 'date', 'text']) {
    await put(kind);
    await select();
    await page.keyboard.type('y');
    await is('Go [] ytail', `a letter at a selected ${kind} control goes behind it`);
    await select();
    await page.keyboard.press('Backspace');
    await is('Go  ytail', 'Backspace removes the selected control');
  }
  await put('checkbox');
  await select();
  await page.keyboard.press('Space');
  await is('Go [x] tail', 'Space ticks a selected box');
  await page.keyboard.press('Space');
  await is('Go [] tail', 'and unticks it again');
  // A list opened by key has the keys: the arrows, Home, End and a letter walk it, Enter takes one.
  const choices = ['Aa', 'Bb', 'Ba', 'Cc'].map((x) => ({ display: x, value: x }));
  const list = async (kind, text = '', of = choices) => {
    await load(page, [para('Go ', { type: 'contentControl', attrs: { kind, items: of, text, placeholder: 'choose' } }, ' tail')]);
    await select();
  };
  const keys = async (...all) => { for (const k of all) { await page.keyboard.press(k); await page.waitForTimeout(30); } };
  const closed = async (label) => check(await until(async () => await page.locator('.cc-popover').count() === 0, 1000), label);
  for (const [kind, text, pressed, want] of [
    ['dropdown', '', ['Enter', 'ArrowDown', 'Enter'], 'Bb'],
    ['dropdown', 'Ba', ['Alt+ArrowDown', 'ArrowUp', 'Enter'], 'Bb'],
    ['dropdown', 'Aa', ['Enter', 'End', 'Space'], 'Cc'],
    ['dropdown', 'Cc', ['Enter', 'Home', 'b', 'b', 'Enter'], 'Ba'],
    ['combobox', 'Bb', ['Alt+ArrowDown', 'ArrowDown', 'Enter'], 'Ba'],
    ['combobox', '', ['Enter', 'ArrowDown', 'Enter'], 'Aa'],
  ]) {
    await list(kind, text);
    await keys(...pressed);
    await closed(`${pressed.join(' ')} closes the ${kind}`);
    await page.keyboard.type('zz');
    await is(`Go [${want}] zztail`, `${pressed.join(' ')} chooses from the ${kind} holding "${text}"`);
  }
  await list('dropdown', 'Bb');
  await keys('Enter', 'ArrowDown', 'Escape');
  await closed('Escape closes a list opened by key');
  await keys('Backspace');
  await is('Go  tail', 'and leaves the control selected');
  await list('dropdown', 'Bb');
  await keys('Enter', 'ArrowDown', 'Tab');
  await closed('Tab closes the list');
  await page.keyboard.type('zz');
  await is('Go [Bb] zztail', 'and chooses nothing');
  await list('dropdown', '', []);
  await keys('Enter', 'Escape');
  await closed('Escape closes a list without items');
  await list('dropdown');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.waitForTimeout(50);
  check(await page.locator('.cc-popover').count() === 1 && await shown() === 'Go [] tail', 'an Enter held down opens the list and chooses nothing');
  await page.keyboard.up('Enter');
  await keys('Escape');
  // One a file leaves with nothing to show can still be pressed where it stands.
  for (const attrs of [{ kind: 'text' }, { kind: 'text', legacy: true }, { kind: 'dropdown', items }]) {
    await load(page, [para('Go ', { type: 'contentControl', attrs }, ' tail')]);
    await caret(page, 1);
    const at = await control.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left + 3, y: (r.top + r.bottom) / 2 }; });
    await page.mouse.click(at.x, at.y);
    const open = await page.locator('.cc-popover').count();
    check(open === 1, `an empty ${attrs.legacy ? 'legacy ' : ''}${attrs.kind} control without a placeholder opens under the mouse`);
    await page.keyboard.press('Escape');
  }
  // The tint that shows an empty one is the screen's: a printed sheet is blank there.
  const inked = () => page.evaluate(async (mod) => {
    const html = await new Promise((done) => {
      window.__edentextPrintSink = done;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', [mod]: true, bubbles: true, cancelable: true }));
      setTimeout(() => done(''), 20_000);
    });
    delete window.__edentextPrintSink;
    const img = new Image();
    img.src = new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.src ?? '';
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height).data.filter((v) => v < 245).length;
  }, MOD === 'Meta' ? 'metaKey' : 'ctrlKey').catch((err) => err.message);
  // Against the same page with an empty line: the suite may have left a header or a border on it.
  await load(page, [para()]);
  const bare = await inked();
  await load(page, [para({ type: 'contentControl', attrs: { kind: 'text', legacy: true } })]);
  const held = await inked();
  check(typeof bare === 'number' && held === bare, `an empty control prints no tint (${held}, an empty line ${bare})`);
  await formTyping(page, is, check);
}

// A form held to its controls is filled in by the keys alone: Tab, what is typed, Tab.
async function formTyping(page, is, check) {
  const dialog = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('edentext-open-restrict-editing')));
    await page.locator('dialog[open] button[type="submit"]').click();
    await page.waitForTimeout(150);
  };
  const field = (kind) => ({ type: 'contentControl', attrs: { kind, items: [{ display: 'Aa', value: 'Aa' }, { display: 'Bb', value: 'Bb' }], placeholder: 'fill in', dateFormat: 'yyyy-MM-dd' } });
  await load(page, [para('A ', field('text'), ' B ', field('combobox'), ' C ', field('text'))]);
  await caret(page, 1);
  await dialog();
  try {
    await caret(page, 1);
    for (const word of ['Ann Lee', 'two', 'three']) {
      await page.keyboard.press('Tab');
      await page.keyboard.type(word);
    }
    await page.keyboard.press('Shift+Tab');
    await is('A [Ann Lee] B [two] C [three]', 'Tab and typing fill in one form control after the other');
    await page.keyboard.type('new');
    await page.keyboard.press('Tab');
    await is('A [Ann Lee] B [new] C [three]', 'and Shift+Tab goes back to one to type it anew');
    // A key that only starts a text, an accent's or an input method's, opens the field too.
    const cdp = page.context().browser()?.browserType().name() === 'chromium' ? await page.context().newCDPSession(page) : null;
    for (const key of cdp ? ['Dead', 'Process'] : []) {
      await caret(page, 1);
      await page.keyboard.press('Tab');
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, windowsVirtualKeyCode: 229 });
      await cdp.send('Input.imeSetComposition', { text: '´', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.insertText', { text: `é${key}` });
      await page.keyboard.press('Tab');
      await is(`A [é${key}] B [new] C [three]`, `a text begun by the key ${key} goes into the selected control`);
    }
    // The form is locked against new content too.
    await dialog();
    await load(page, [para('A ', field('text'), ' B ', field('dropdown'), ' C ', field('text'))]);
    await dialog();
    await caret(page, 1);
    for (const k of ['Tab', 'x', 'Tab', 'Enter', 'ArrowDown']) await page.keyboard.press(k);
    await page.waitForTimeout(50);
    check(await page.locator('.cc-popover').count() === 1 && await page.locator('.cc-props').count() === 0, 'a form’s list opens without its properties, which are held');
    for (const k of ['Enter', 'Tab', 'y', 'Shift+Tab', 'Enter', 'ArrowUp', 'Tab', 'z', 'Enter']) await page.keyboard.press(k);
    await is('A [x] B [Bb] C [z]', 'a form’s list is chosen from and left by the keys');
  } finally {
    await page.keyboard.press('Escape');
    await dialog();
  }
}

function objects(page, check) {
  const tab = (id) => page.locator(`.ribbon-tab[data-tab="${id}"]`).click();
  // The text, frames in [], pictures as *, cells ending in |; and what is selected.
  const shown = () => page.evaluate(() => {
    const { editor } = document.querySelector('.tiptap');
    const of = (n) => {
      let s = n.text ?? '';
      n.forEach((c) => { s += of(c); });
      return { textBox: `[${s}]`, image: '*', tableCell: `${s}|` }[n.type.name] ?? s;
    };
    return `${of(editor.state.doc)} ${editor.state.selection.node?.type.name ?? 'caret'}`;
  });
  const is = async (want, label) => check(await until(async () => await shown() === want, 3000), `${label} (${JSON.stringify(await shown())})`);
  const undo = () => page.evaluate(() => { document.querySelector('.tiptap').editor.commands.undo(); });
  const select = () => page.evaluate(() => { const { editor } = document.querySelector('.tiptap'); editor.view.focus(); editor.commands.setNodeSelection(6); });
  return { is, undo, select, tab };
}

/** What is typed right after a shape was drawn. */
export async function shapeTyping(page, check) {
  const { is, undo, select, tab } = objects(page, check);
  // A click on the page draws the shape at its default size, a drag at the drag's.
  const draw = async (title, drag) => {
    await load(page, [para('Start'), para('end')]);
    await caret(page, 6);
    await tab('insert');
    await page.locator('.ribbon-body [data-cmd="shapes"] button').first().click();
    await page.locator(`.ribbon [title="${title}"]`).last().click();
    // Beside the first line, wherever a header left by an earlier check puts it.
    const b = await page.locator('.tiptap-host .tiptap > p').first().boundingBox();
    await page.waitForTimeout(100);
    await page.mouse.move(b.x + 75, b.y + b.height / 2);
    await page.mouse.down();
    if (drag) await page.mouse.move(b.x + 255, b.y + 110, { steps: 4 });
    await page.mouse.up();
  };
  for (const [drag, wait] of [[true, 0], [false, 300], [true, 300]]) {
    await draw('Ellipse', drag);
    if (wait) {
      await page.waitForTimeout(wait);
      await is('Start[]end textBox', 'a shape just drawn is selected');
    }
    await page.keyboard.type('In it');
    await is('Start[In it]end caret', `typing goes into a shape just ${drag ? 'dragged' : 'clicked'}${wait ? '' : ', at once'}`);
  }
  await undo();
  await is('Start[]end caret', 'undo takes back the typing alone');
  await select();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await is('Start[]end textBox', 'an arrow and Escape leave an empty shape selected');
  await page.keyboard.press('Delete');
  await is('Startend caret', 'Delete removes it');
  await draw('Ellipse', true);
  await page.keyboard.type('In it');
  await select();
  await page.keyboard.type('zz');
  await is('Start[In it]end textBox', 'a stray key leaves a shape with text as it is');
  // Text no key made, as an emoji picker's.
  await draw('Ellipse', true);
  await page.waitForTimeout(300);
  await page.keyboard.insertText('ok');
  await page.keyboard.type('zz');
  await is('Start[okzz]end caret', 'text without a key goes into it too');
  await draw('Line', true);
  await page.waitForTimeout(300);
  await page.keyboard.type('zz');
  await is('Start[]end textBox', 'a line takes no text');

}

// What was commented stays: the keys after a comment, a reply or an edit go in behind it.
export async function commentTyping(page, check) {
  const box = page.locator('textarea[aria-label="Comment on the selected text:"]').first();
  const select = (from, to) => page.evaluate(async (r) => {
    const { editor } = document.querySelector('.tiptap');
    editor.view.focus();
    editor.commands.setTextSelection(r);
    await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
  }, { from, to });
  const typed = async (name, want) => {
    await until(() => page.evaluate(() => !!document.activeElement?.closest('.tiptap')), 3000);
    await page.keyboard.type('zz');
    check(await until(async () => await text(page) === want, 2000), `keys after ${name} (${JSON.stringify(await text(page))})`);
  };
  const opens = {
    'the ribbon': async () => {
      await page.locator('.ribbon-tab[data-tab="review"]').click();
      await page.locator('.ribbon-body [data-cmd="newComment"]').click();
    },
    'the shortcut': () => page.keyboard.press(`${MOD}+Alt+m`),
    'the context menu': async () => {
      const at = await page.evaluate(() => {
        const { view } = document.querySelector('.tiptap').editor;
        const c = view.coordsAtPos(view.state.selection.from + 1);
        return { x: c.left, y: (c.top + c.bottom) / 2 };
      });
      await page.mouse.click(at.x, at.y, { button: 'right' });
      await page.getByRole('menuitem', { name: 'Comment…' }).click();
    },
  };
  const sends = {
    'the Add button': () => page.locator('.actions button.primary').filter({ hasText: 'Add', visible: true }).first().click(),
    [`${MOD}+Enter`]: () => page.keyboard.press(`${MOD}+Enter`),
  };
  const write = async (open, send) => {
    await open();
    // The first comment asks who writes it.
    const name = page.locator('dialog[open] input');
    await box.or(name).first().waitFor();
    if (await name.isVisible()) { await name.fill('Tester'); await page.keyboard.press('Enter'); }
    await box.waitFor();
    await until(() => box.evaluate((el) => el === document.activeElement), 3000);
    await page.keyboard.type('note');
    await send();
  };
  const routes = Object.entries(opens).flatMap(([how, open]) => Object.entries(sends).map(([by, send]) => [`${how} and ${by}`, open, send]));
  for (const [name, open, send] of routes) {
    await load(page, [para('one two three')]);
    await select(5, 8);
    await write(open, send);
    await typed(`a comment by ${name}`, 'one twozz three');
  }
  await load(page, [para('one two three')]);
  await select(6, 6);
  await write(opens['the shortcut'], sends['the Add button']);
  await typed('a comment on the caret’s word', 'one twozz three');
  await load(page, [para('one two three')]);
  await select(6, 6);
  await write(opens['the shortcut'], () => page.keyboard.press('Escape'));
  await typed('one given up on the caret’s word', 'one tzzwo three');
  // Its card chooses the text; an answer or an edit there gives the keys back behind it.
  await load(page, [para('one two three')]);
  await select(5, 8);
  await write(opens['the shortcut'], sends['the Add button']);
  const card = page.locator('button.card').first();
  await card.click();
  await page.getByRole('button', { name: 'Reply', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('answer');
  await page.keyboard.press(`${MOD}+Enter`);
  await typed('a reply', 'one twozz three');
  await card.click();
  await page.locator('button.tool.edit').first().click();
  await page.getByRole('textbox', { name: 'Edit', exact: true }).fill('other');
  await page.keyboard.press(`${MOD}+Enter`);
  await typed('an edited comment', 'one twozzzz three');
  await card.click();
  await page.getByRole('button', { name: 'Edit reply' }).first().click();
  await page.getByRole('textbox', { name: 'Edit reply' }).fill('other answer');
  await page.keyboard.press('Escape');
  await typed('an edited reply given up', 'one twozzzzzz three');
  await load(page, [para('Start')]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page, pageErrors } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await settle(page, true);
    await controlTyping(page, check);
    for (const part of [shapeTyping, commentTyping]) await part(page, check).catch((err) => check(false, `${part.name} threw: ${err.message ?? err}`));
    await chromeFocus(page, check);
  } catch (err) {
    check(false, `typing goes on threw: ${err.message ?? err}`);
  } finally {
    check(pageErrors.length === 0, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
