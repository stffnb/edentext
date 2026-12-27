// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A list style starting at 3: a list without a start of its own shows 3, Set Numbering Value
// offers 3, the context menu's Restart Numbering makes it start at 1 on the page, and that
// explicit 1 outlives a reload. A centred or far-aligned item takes its label along, at the
// distance a left one has it (listLabels). Tabs between text of several sizes (tabLines). The Home tab's sort menu (sortMenu). run.mjs calls it; `node tests/dom/listStartUi.mjs` runs it alone.
import { MOD, checker, openApp, previewServer, settle } from '../browser.mjs';

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const list = (attrs, text) => ({ type: 'orderedList', attrs: { listStyleName: 'From3', ...attrs },
  content: [{ type: 'listItem', content: [para(text)] }, { type: 'listItem', content: [para(`${text} 2`)] }] });

export async function listStartUi(page, check) {
  await page.evaluate(([doc]) => {
    localStorage.clear();
    localStorage.setItem('edentext-styles', JSON.stringify({ paragraph: {}, list: { From3: { name: 'From3', levels: [{ kind: 'number', numType: 'decimal', startAt: 3 }] } } }));
    localStorage.setItem('edentext-doc', JSON.stringify(doc));
    sessionStorage.setItem('dom-staged-doc', JSON.stringify(doc));
  }, [{ type: 'doc', content: [list({}, 'inherits'), para('between'), list({ start: 1 }, 'own')] }]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);
  const starts = () => page.evaluate(() => Array.from(document.querySelectorAll('.tiptap > ol')).map((ol) => ol.getAttribute('start')));
  check(JSON.stringify(await starts()) === '["3","1"]', `list start: the style's 3 where the list has none, its own 1 beside it (${JSON.stringify(await starts())})`);

  // Set Numbering Value offers what the item shows.
  const first = page.locator('.tiptap > ol').first().locator('p').first();
  await first.click();
  await first.click({ button: 'right' });
  await page.locator('[role="menuitem"]', { hasText: 'Set Numbering Value' }).click();
  const prompt = page.locator('dialog[open] input').first();
  await prompt.waitFor({ timeout: 5000 });
  check(await prompt.inputValue() === '3', `list start: Set Numbering Value offers 3 (${await prompt.inputValue()})`);
  await page.keyboard.press('Escape');

  // Restart Numbering starts it at 1, explicitly.
  await first.click({ button: 'right' });
  await page.locator('[role="menuitem"]', { hasText: 'Restart Numbering' }).click();
  await page.waitForTimeout(300);
  check(JSON.stringify(await starts()) === '["1","1"]', `list start: Restart Numbering shows 1 on a style starting at 3 (${JSON.stringify(await starts())})`);
  const attrs = () => page.evaluate(() => {
    const out = [];
    document.querySelector('.tiptap').editor.state.doc.forEach((n) => { if (n.type.name === 'orderedList') out.push(n.attrs.start); });
    return out;
  });
  check(JSON.stringify(await attrs()) === '[1,1]', `list start: both lists hold an explicit 1 (${JSON.stringify(await attrs())})`);

  // Autosave, reload: the explicit 1 stays.
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);
  check(JSON.stringify(await starts()) === '["1","1"]', `list start: the restart outlives a reload (${JSON.stringify(await starts())})`);
  await listLabels(page, check);
  await sortMenu(page, check);
  await tabLines(page, check);
}

// Text of two sizes on one line has its boxes at two heights, which is no new line: each tab
// still ends at its stop, in the body and in a header. A line that wrapped goes back to one.
async function tabLines(page, check) {
  const run = (text, fontSize) => ({ type: 'text', text, ...(fontSize ? { marks: [{ type: 'textStyle', attrs: { fontSize } }] } : {}) });
  const lined = (tabStops, ...content) => ({ type: 'paragraph', attrs: { tabStops }, content });
  const right = lined('14r', run('\taa '), run('Bbbb', '24pt'), run(' cc'));
  const doc = { type: 'doc', content: [lined('9.8l;12.44l', run('Chamber', '16pt'), run('\tOur reference\tEnd', '9.5pt')), right, para('after')] };
  await page.evaluate((header) => localStorage.setItem('edentext-header', JSON.stringify(header)), { type: 'doc', content: [right] });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), doc);
  await settle(page, true);
  // In cm from the text margin: where the first line's "End" starts, where the right-aligned
  // texts end; and the first paragraph's height in lines of its larger text.
  const read = () => page.evaluate(() => {
    const body = document.querySelector('.tiptap-host .tiptap'), margin = body.getBoundingClientRect().left + parseFloat(getComputedStyle(body).paddingLeft);
    const cm = (x) => Math.round((x - margin) / 96 * 2.54 * 100) / 100;
    const edge = (p, side, from = 0) => {
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), range = document.createRange();
      let last = null;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.data.trim()) last = n;
      range.selectNodeContents(last);
      if (from) range.setStart(last, last.length - from);
      return cm(range.getBoundingClientRect()[side]);
    };
    const [first, second] = body.querySelectorAll('p'), zone = document.querySelector('.hf-zone.hf-header p[data-tab-stops]');
    return { end: edge(first, 'left', 3), high: first.offsetHeight < 35, body: edge(second, 'right'), header: zone && edge(zone, 'right') };
  });
  const near = (a, b) => a !== null && Math.abs(a - b) < 0.12;
  const at = await read();
  check(near(at.end, 12.44) && at.high, `tabs between text of two sizes end at their stops, on one line (${JSON.stringify(at)})`);
  check(near(at.body, 14) && near(at.header, 14), `a right tab stop takes text of two sizes whole, in the body and a header (${JSON.stringify(at)})`);
  const pos = 1 + 'Chamber\tOur '.length, long = 'some longer words '.repeat(3);
  await page.evaluate(([pos, text]) => { const { view } = document.querySelector('.tiptap').editor; view.dispatch(view.state.tr.insertText(text, pos)); }, [pos, long]);
  await settle(page, true);
  const wrapped = await read();
  await page.evaluate(([from, to]) => { const { view } = document.querySelector('.tiptap').editor; view.dispatch(view.state.tr.delete(from, to)); }, [pos, pos + long.length]);
  await settle(page, true);
  const back = await read();
  check(!wrapped.high && back.high && near(back.end, 12.44), `a line with tabs that wrapped is one line again once it fits (${JSON.stringify([wrapped, back])})`);

  // A value growing behind a stop near the line end stays on the line: it ends at its stop, or at
  // the line end where centred or decimal digits would pass it; a manual break ends the segment.
  const field = { type: 'contentControl', attrs: { kind: 'text', text: 'Ada' } }, grown = '27. December 2026 at noon';
  const cases = [['17r', field], ['17r', run('Ada')], ['15.8c', field], ['15.8c', run('Ada')], ['16d', run('1.5')], ['17r', run('Ada'), { type: 'hardBreak' }, run('below')]];
  await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: [
    ...cases.map(([stop, ...content]) => lined(stop, run('Our reference\t'), ...content)),
    { type: 'paragraph', attrs: { textAlign: 'justify' }, content: [run('A spread line'), { type: 'hardBreak' }, run('the last')] }] });
  await settle(page, true);
  await page.evaluate((grown) => {
    const { view } = document.querySelector('.tiptap').editor;
    for (let i = 0; i < 6; i++) {
      let at = 1 + 'Our reference\t'.length;
      for (let k = 0; k < i; k++) at += view.state.doc.child(k).nodeSize;
      const node = view.state.doc.nodeAt(at);
      view.dispatch(node.isText ? view.state.tr.insertText(grown, at, at + 3) : view.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, text: grown }));
    }
  }, grown);
  await settle(page, true);
  const ends = () => page.evaluate(() => {
    const body = document.querySelector('.tiptap-host .tiptap'), cs = getComputedStyle(body), box = body.getBoundingClientRect(), right = box.right - parseFloat(cs.paddingRight);
    const rows = [...body.querySelectorAll('p[data-tab-stops]')].map((p) => {
      const tab = p.querySelector('.tab-set'), br = p.querySelector('br:not(.ProseMirror-trailingBreak)'), range = document.createRange();
      if (!tab) return 'no advance';
      range.setStartAfter(tab);
      if (br) range.setEndBefore(br); else range.setEnd(p, p.childNodes.length);
      const rects = [...range.getClientRects()].filter((r) => r.width);
      return Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top)) > 25 ? 'wrapped' : Math.round(right - Math.max(...rects.map((r) => r.right)));
    });
    return { rows, spread: body.querySelectorAll('[style*="word-spacing"]').length };
  });
  const held = (e) => e.spread === 1 && e.rows.length === 6 && e.rows.every((r) => Math.abs(r) <= 2);
  const open = await ends();
  check(held(open), `a value that grew behind a right, centred or decimal stop stays on its line (${JSON.stringify(open)})`);
  // Opened where nothing may be changed, the same document stands the same.
  await page.waitForTimeout(1500);
  await page.evaluate(() => localStorage.setItem('edentext-edit-restriction', JSON.stringify({ mode: 'readOnly' })));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);
  const shut = await ends(), locked = await page.evaluate(() => !document.querySelector('.tiptap-host .tiptap').isContentEditable);
  check(locked && held(shut), `a document opened read-only has its tabs and justified lines laid out (${JSON.stringify(shut)})`);
  await page.evaluate(() => localStorage.removeItem('edentext-edit-restriction'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
}

// The sort button orders selected paragraphs, a list or a table's rows, each in one undo step.
async function sortMenu(page, check) {
  const cell = (text) => ({ type: 'tableRow', content: [{ type: 'tableCell', content: [para(text)] }] });
  const item = (text) => ({ type: 'listItem', content: [para(text)] });
  await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: [
    para('Cherry'), para('Names'), para('10'), para('9'), para('between'), { type: 'bulletList', content: ['pear', 'fig'].map(item) }, { type: 'table', content: ['two', 'one'].map(cell) }, para('end')] });
  await settle(page, true);
  // Each block by its lines: `Cherry|Names|10|9|between|pear fig|two one|end`.
  const lines = () => page.evaluate(() => { const out = []; document.querySelector('.tiptap').editor.state.doc.forEach((n) => { const own = []; n.descendants((t) => { if (t.isText) own.push(t.text); }); out.push(own.join(' ')); }); return out.join('|'); });
  const select = (from, to) => page.evaluate(([from, to]) => {
    const { editor } = document.querySelector('.tiptap');
    const at = (text) => { let pos = -1; editor.state.doc.descendants((n, p) => { if (n.isText && n.text === text) pos = p; }); return pos; };
    editor.chain().focus().setTextSelection(to ? { from: at(from), to: at(to) + to.length } : at(from) + 1).run();
  }, [from, to]);
  const button = page.locator('[data-cmd="sortParagraphs"]'), rest = 'between|pear fig|two one|end';
  const pick = async (cmd) => { await button.click(); await page.locator(`[data-cmd="${cmd}"]`).click(); };
  const undone = async (label, want) => {
    const got = await lines();
    await page.keyboard.press(`${MOD}+z`);
    check(got === want && await lines() === `Cherry|Names|10|9|${rest}`, `sort: ${label}, back in one undo (${got})`);
  };
  await select('between');
  await page.waitForTimeout(200);
  const [off, tip] = [await button.isDisabled(), await button.getAttribute('title')];
  await select('Cherry', '9');
  await page.waitForTimeout(200);
  check(off && /select/i.test(tip) && await button.isEnabled(), `sort: greyed at a caret in plain text and says why, live with a selection (${tip})`);
  await pick('sort-asc');
  await undone('A to Z', `9|10|Cherry|Names|${rest}`);
  await select('Cherry', '9');
  await pick('sort-desc');
  await undone('Z to A', `Names|Cherry|10|9|${rest}`);
  await select('Cherry', '9');
  await pick('sort-options');
  const dialog = page.locator('.sort-dialog');
  await dialog.locator('select').first().selectOption('text');
  await dialog.locator('input[type="checkbox"]').check();
  await dialog.locator('.sort-apply').click();
  await undone('the dialog, as text under a header line', `Cherry|10|9|Names|${rest}`);
  await select('Cherry', '9');
  await pick('sort-options');
  await page.keyboard.press('Escape');
  check(!(await dialog.count()) && await lines() === `Cherry|Names|10|9|${rest}`, 'sort: Escape closes the dialog and changes nothing');
  await select('Cherry', '9');
  await pick('sort-options');
  await dialog.locator('.sort-cancel').press('Enter');
  await page.waitForTimeout(200);
  check(!(await dialog.count()) && await lines() === `Cherry|Names|10|9|${rest}` && await page.evaluate(() => !!document.activeElement?.closest('.tiptap')),
    'sort: Enter on Cancel changes nothing, the text has the keys back');
  await select('pear');
  await pick('sort-asc');
  await undone('a list at the caret', `Cherry|Names|10|9|${rest}`.replace('pear fig', 'fig pear'));
  await select('two');
  await button.click();
  await page.locator('[data-cmd="sort-options"]').click();
  const columns = await dialog.locator('select').count();
  // In a narrow window the dialog keeps its width and stays inside.
  const size = page.viewportSize(), box = () => dialog.evaluate((el) => { const r = el.getBoundingClientRect(); return [r.left, r.right, r.width].map(Math.round); });
  const wide = await box();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 900, height: size.height });
  await pick('sort-options');
  const narrow = await box();
  check(narrow[0] >= 0 && narrow[1] <= 900 && narrow[2] === wide[2], `sort: the dialog stays whole in a narrow window (${narrow} for ${wide})`);
  await page.keyboard.press('Escape');
  await page.setViewportSize(size);
  await pick('sort-options');
  await dialog.locator('.sort-apply').click();
  await undone(`the rows at a caret in a table, whose dialog asks for columns (${columns} fields)`, `Cherry|Names|10|9|${rest}`.replace('two one', 'one two'));
}

// The label is generated content, so its place is read off the ink: red in a screenshot of its
// line, the text itself unpainted, as Linux smooths black letters with red and blue edges.
// The text is a word the spelling check draws no red line under.
async function listLabels(page, check) {
  const LTR = [['left'], ['center'], ['right'], ['justify'], [null, 'Subtitle'], ['left', 'Subtitle']];
  const RTL = [['right'], ['center'], ['left']];
  const item = (dir) => ([textAlign, styleName]) => ({ type: 'listItem', content: [{ type: 'paragraph', attrs: { textAlign, styleName, dir }, content: [{ type: 'text', text: 'text' }] }] });
  const shapes = [['orderedList', {}], ['bulletList', {}], ['orderedList', { markerAlign: 'right', listStyleType: 'upper-roman' }]];
  await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: shapes.flatMap(([type, attrs]) =>
    [LTR.map(item(null)), RTL.map(item('rtl'))].map((content) => ({ type, attrs, content }))) });
  const red = await page.addStyleTag({ content: '.paper .tiptap li > p, .paper .tiptap li > p * { color: transparent !important; } .paper .tiptap li > p::before { color: #f00 !important; }' });
  await settle(page, true);
  const rows = page.locator('.tiptap-host .tiptap li > p');
  const gaps = [];
  for (let i = 0; i < shapes.length * (LTR.length + RTL.length); i++) {
    await rows.nth(i).scrollIntoViewIfNeeded();
    const box = await rows.nth(i).evaluate((p) => {
      const b = p.getBoundingClientRect(), r = document.createRange();
      r.selectNodeContents(p);
      const t = r.getBoundingClientRect();
      return { left: b.left, top: b.top, width: b.width, height: b.height, text: [t.left, t.right] };
    });
    const clip = { x: box.left - 60, y: box.top, width: box.width + 120, height: box.height };
    const shot = (await page.screenshot({ clip })).toString('base64');
    gaps.push(await page.evaluate(async ([shot, text, x0]) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
      const cv = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, img.width, img.height).data;
      let a = Infinity, b = -1;
      for (let k = 0; k < px.length; k += 4) if (px[k] > 180 && px[k + 1] < 130 && px[k + 2] < 130) { const x = (k / 4) % img.width; a = Math.min(a, x); b = Math.max(b, x + 1); }
      return b < 0 ? null : Math.round(b + x0 <= text[0] + 1 ? text[0] - b - x0 : a + x0 - text[1]);
    }, [shot, box.text, clip.x]));
  }
  await red.evaluate((el) => el.remove());
  // Each beside the start-aligned item of its list, the last of six beside the left one in its style.
  const off = gaps.map((gap, i) => { const k = i % 9, own = k < 4 ? 0 : k < 6 ? 5 : 6; return Math.abs(gap - gaps[i - k + own]); });
  check(gaps.every((g) => g !== null && g > 0) && off.every((d) => d <= 2),
    `list label: centred and far-aligned items keep it before their text, as a start-aligned one has it (${JSON.stringify(gaps)})`);
  // Behind a space or nothing the text follows at once, left of the indent too.
  const para = { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'text' }] }] };
  const lists = [{}, { markerSuffix: 'space' }, { markerSuffix: 'nothing' }, { listStyleType: 'none', markerSuffix: 'nothing' }, { markerAlign: 'right', markerSuffix: 'space' }];
  await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc),
    { type: 'doc', content: lists.flatMap((attrs) => [{ type: 'orderedList', attrs, content: [para] }, { type: 'paragraph' }]) });
  await settle(page, true);
  const left = await rows.evaluateAll((ps) => ps.map((p) => { const r = document.createRange(); r.selectNodeContents(p); return r.getBoundingClientRect().left; }));
  const [tab, ...rest] = left.map((x) => Math.round(left[0] - x));
  check(tab === 0 && rest.every((d, i) => Math.abs(d - [8, 12, 24, 24][i]) <= 1), `text right behind a label without a tab (${rest})`);

  // The tab behind a label reaches the next stop: the indent, the grid past a label wider than
  // its room or standing at the indent, a stop of the paragraph's or of the level's own.
  const stop = '<w:tabs><w:tab w:val="num" w:pos="600"/></w:tabs>'; // 40px
  const wide = { numPrefix: 'Section ', numSuffix: ':' };
  const at = (attrs, own = {}) => ({ type: 'orderedList', attrs, content: [{ type: 'listItem', content: [{ ...para.content[0], attrs: own }] }] });
  const cases = [at({}), at(wide), at({ hanging: 0 }), at({ hanging: 0, markerAlign: 'right' }), at(wide, { tabStops: '5l' }), at({ hanging: 1.2, docxLevel: stop }), at({ hanging: 1.2 }, { tabStops: '0.8l' })];
  const grid = await rows.first().evaluate((p) => parseFloat(getComputedStyle(p).tabSize));
  const places = () => rows.evaluateAll((ps) => ps.map((p) => {
    const r = document.createRange(), page = p.closest('.tiptap'); r.selectNodeContents(p);
    return Math.round(r.getBoundingClientRect().left - page.getBoundingClientRect().left - parseFloat(getComputedStyle(page).paddingLeft));
  }));
  await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: cases.flatMap((c) => [c, { type: 'paragraph' }]) });
  await settle(page, true);
  const want = [48, 48 + grid, 48 + grid, 48 + grid, 189, 40, 30.2];
  const got = await places();
  check(got.every((x, i) => Math.abs(x - want[i]) <= 1), `the tab behind a label runs to the next stop (${got} for ${want.map(Math.round)})`);
  // Centred the way is the same: the line's half beyond the middle tells the label's advance.
  const advances = (centred) => rows.evaluateAll((ps, centred) => ps.map((p) => {
    const r = document.createRange(), b = p.getBoundingClientRect(); r.selectNodeContents(p);
    const t = r.getBoundingClientRect();
    return Math.round((centred ? 2 * t.right - b.left - b.right - t.width : t.left - b.left) * 10) / 10;
  }), centred);
  const both = [...cases, at({}, { styleName: 'Subtitle' }), at(wide, { styleName: 'Subtitle' })];
  const aligned = async (textAlign) => {
    const doc = both.flatMap((c) => { const d = structuredClone(c); d.content[0].content[0].attrs.textAlign = textAlign; return [d, { type: 'paragraph' }]; });
    await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: doc });
    await settle(page, true);
    return advances(textAlign === 'center');
  };
  const [near, mid] = [await aligned('left'), await aligned('center')];
  check(mid.every((x, i) => Math.abs(x - near[i]) <= 1), `the tab behind a centred label runs as far as a left one's (${mid} for ${near})`);
  await page.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: cases.flatMap((c) => [c, { type: 'paragraph' }]) });
  await settle(page, true);
  // A label back within its room gives the gap up.
  await page.evaluate(() => { const { view } = document.querySelector('.tiptap').editor; view.dispatch(view.state.tr.setNodeMarkup(12, undefined, {})); });
  await settle(page, true);
  check(Math.abs((await places())[1] - 48) <= 1, `a shorter label stands at the indent again (${(await places())[1]})`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await listStartUi(page, check);
  } catch (err) {
    check(false, `list start threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
