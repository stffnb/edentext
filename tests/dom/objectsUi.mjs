// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Drawing objects through their own UI, held to generic invariants: Insert ▸ Chart and its
// dialog, a shape drawn by dragging (also zoomed), WordArt, Shift+click on two frames,
// Align and Group, Draw Table, and typing into a block selection. Each change is one undo step that gives the document
// back, and redo brings it again. run.mjs calls it; a probe can call it alone.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';

export async function objectsUi(page, check, MOD) {
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const holds = (label, cond) => check(cond, label);
  const quiet = (ms = 200) => page.waitForTimeout(ms);
  const json = () => page.evaluate(() => JSON.stringify(document.querySelector('.tiptap').editor.getJSON()));
  const load = async (doc) => { await page.evaluate((d) => { document.querySelector('.tiptap').editor.chain().setMeta('addToHistory', false).setContent(d).run(); }, doc); await quiet(500); };
  const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const tab = (name) => page.locator('.ribbon-tab', { hasText: name }).first().click();
  const key = async (k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await quiet(150); } await quiet(); };
  const nodes = (type) => page.evaluate((a) => {
    const out = [];
    document.querySelector('.tiptap').editor.state.doc.descendants((n, pos) => { if (n.type.name === a) out.push({ pos, attrs: n.attrs }); });
    return out;
  }, type);
  // One step: `act` changes the document, one undo gives it back, one redo the change again.
  const oneStep = async (label, act, expect) => {
    const before = await json();
    await act();
    await quiet(400);
    const after = await json();
    const ok = after !== before && (await expect());
    holds(`${label}: applied`, ok);
    if (!ok) return;
    await page.locator('.tiptap').first().focus();
    await key(`${MOD}+z`);
    holds(`${label}: one undo restores`, (await json()) === before);
    await key(`${MOD}+Shift+z`);
    holds(`${label}: redo applies it again`, (await json()) === after);
  };
  const text = para('Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(6));

  // Insert ▸ Chart: the dialog's table goes in as an editable chart; a double-click
  // reopens the dialog on it and applies the edit as one step.
  await load({ type: 'doc', content: [text, para('Here')] });
  await ed('ed.commands.focus("end")');
  await oneStep('Insert ▸ Chart', async () => {
    await tab('Insert');
    await page.locator('button[data-cmd="chart"]').click();
    await page.locator('dialog [data-chart-title]').fill('Sales');
    await page.locator('dialog [data-chart-apply]').click();
  }, async () => (await nodes('image')).some((n) => n.attrs.chart?.title === 'Sales'));
  const [chart] = await nodes('image');
  await oneStep('Edit Chart', async () => {
    await page.locator('.tiptap img[alt="Sales"]').first().dblclick();
    await page.locator('dialog [data-chart-kind]').selectOption('line');
    await page.locator('dialog [data-chart-title]').fill('Costs');
    await page.locator('dialog [data-chart-apply]').click();
  }, async () => {
    const c = (await nodes('image'))[0]?.attrs;
    // the alt text the chart was given from its title follows the title
    return c?.chart?.kind === 'line' && c.chart.title === 'Costs' && c.alt === 'Costs' && c.width === chart?.attrs.width;
  });

  // Insert ▸ Shapes: a drag over the page draws the shape at the drag's size, at 100 % and
  // zoomed, in front of the text.
  for (const zoom of [1, 1.5]) {
    await page.evaluate((z) => localStorage.setItem('edentext-zoom', String(z * 100)), zoom);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await load({ type: 'doc', content: [text, text] });
    const box = await page.locator('.tiptap p').first().boundingBox();
    await oneStep(`Insert ▸ Shapes, drawn at ${zoom * 100} %`, async () => {
      await tab('Insert');
      await page.locator('[data-cmd="shapes"] button').first().click();
      await page.locator('.shape-menu .shape-tile').nth(1).click();
      await quiet(100);
      const x = box.x + 40, y = box.y + 10;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 120 * zoom, y + 60 * zoom, { steps: 4 });
      await page.mouse.up();
      await quiet(300);
    }, async () => {
      const [s] = await nodes('textBox');
      return !!s && Math.abs(s.attrs.width - 120) < 2 && Math.abs(s.attrs.height - 60) < 2 && s.attrs.wrap === 'through';
    });
  }

  await page.evaluate(() => localStorage.setItem('edentext-zoom', '100'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });

  // Where a frame out of the line shows, in a left-to-right and a right-to-left paragraph:
  // a shape lands where it was drawn, a picture and a box at their wrapOffset from the
  // column's left edge, and the arrow keys move each the way they point. (In a right-to-left
  // paragraph an absolute frame's static place is its right edge, which margin-left cannot move.)
  const PX = 96 / 2.54;
  const frameLeft = (sel) => page.evaluate((s) => {
    const host = document.querySelector('.tiptap');
    const el = host.querySelector(s);
    return el.getBoundingClientRect().left - host.getBoundingClientRect().left - parseFloat(getComputedStyle(host).paddingLeft);
  }, sel);
  for (const dir of [null, 'rtl']) {
    const rtl = (t) => ({ ...para(t), attrs: dir ? { dir } : {} });
    await load({ type: 'doc', content: [rtl(text.content[0].text), rtl(text.content[0].text)] });
    const p = await page.locator('.tiptap p').first().boundingBox();
    await tab('Insert');
    await page.locator('[data-cmd="shapes"] button').first().click();
    await page.locator('.shape-menu .shape-tile').nth(1).click();
    await quiet(100);
    const x = p.x + 200, y = p.y + 10;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y + 50, { steps: 4 });
    await page.mouse.up();
    await quiet(500);
    const drawn = await page.locator('.tiptap .textbox-node').first().boundingBox();
    holds(`${dir ?? 'ltr'}: a shape lands where it is drawn (${Math.round(drawn?.x ?? -1)} vs ${Math.round(x)})`, !!drawn && Math.abs(drawn.x - x) <= 2);
    for (const [kind, node] of [
      ['picture', { type: 'image', attrs: { src: PNG, width: 80, height: 60, alt: 'n', wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: 0.5 } }],
      ['text box', { type: 'textBox', attrs: { width: 80, height: 60, wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: 0.5 }, content: [para('box')] }],
      ['page-placed picture', { type: 'image', attrs: { src: PNG, width: 80, height: 60, alt: 'n', wrap: 'through', inFront: true, wrapOffset: 5, wrapOffsetY: 3, wrapFromPage: true } }],
    ]) {
      await load({ type: 'doc', content: [{ ...rtl(''), content: [node, { type: 'text', text: text.content[0].text }] }] });
      const sel = node.type === 'image' ? '.image-node' : '.textbox-node';
      const want = node.attrs.wrapOffset * PX;
      const at = await frameLeft(sel);
      holds(`${dir ?? 'ltr'} ${kind}: shows at its wrapOffset (${Math.round(at)} vs ${Math.round(want)})`, Math.abs(at - want) <= 2);
      await ed('ed.commands.setNodeSelection(1)');
      await page.locator('.tiptap').first().focus();
      await key('ArrowRight', 3);
      const moved = await frameLeft(sel);
      holds(`${dir ?? 'ltr'} ${kind}: ArrowRight moves it right (${Math.round(moved - at)}px)`, Math.abs(moved - at - 0.3 * PX) <= 2);
    }
  }

  // In a narrow column what is put in is no wider than the column, as a picture is.
  for (const [what, insert] of [
    ['a text box', async () => { await tab('Insert'); await page.click('.ribbon [data-cmd="textBox"]'); }],
    ['WordArt', async () => { await tab('Insert'); await page.click('.ribbon [data-cmd="wordArt"] button'); await page.waitForSelector('.wordart-tile'); await page.locator('.wordart-tile').first().click(); }],
    ['a chart', async () => { await tab('Insert'); await page.click('.ribbon [data-cmd="chart"]'); await page.waitForSelector('dialog[open]'); await page.locator('dialog[open] button', { hasText: /^Insert$/ }).click(); }],
  ]) {
    await load({ type: 'doc', content: [{ type: 'columns', attrs: { count: 3 }, content: [para('Narrow')] }] });
    await insert();
    await page.waitForTimeout(300);
    const [w, col] = await page.evaluate(() => {
      const dom = document.querySelector('.tiptap-host .tiptap'); let w = 0;
      dom.editor.state.doc.descendants((n) => { if (['image', 'textBox'].includes(n.type.name)) w = n.attrs.width; });
      return [w, dom.querySelector('.columns-node p').clientWidth];
    });
    check(w > 50 && w <= col + 1, `${what} fits its column (${w} of ${col})`);
  }

  // Insert ▸ WordArt: a box of large styled text at the caret.
  await load({ type: 'doc', content: [para('WordArt here')] });
  await ed('ed.commands.focus("end")');
  await oneStep('Insert ▸ WordArt', async () => {
    await tab('Insert');
    await page.locator('[data-cmd="wordArt"] button').first().click();
    await page.locator('[data-cmd="wordArt-2"]').click();
  }, async () => (await nodes('textBox')).length === 1);

  // Shift+click adds a frame to the selection; Align and Group act on both, and Ungroup
  // takes the group apart. One frame has a mark, whose element stands between it and the group.
  const pic = (alt, x, y) => ({ type: 'image', attrs: { src: PNG, width: 80, height: 60, alt, wrap: 'through', inFront: true, wrapOffset: x, wrapOffsetY: y } });
  await load({ type: 'doc', content: [{ type: 'paragraph', content: [pic('a', 1, 0.5), { ...pic('b', 6, 2), marks: [{ type: 'underline' }] }, { type: 'text', text: 'Frames '.repeat(20) }] }, text] });
  const frames = page.locator('.tiptap img[alt="a"], .tiptap img[alt="b"]');
  await frames.nth(0).click();
  await frames.nth(1).click({ modifiers: ['Shift'] });
  await quiet();
  holds('Shift+click selects both frames', (await ed('return ed.state.selection.positions?.length ?? 0')) === 2);
  await oneStep('Layout ▸ Align ▸ Left', async () => {
    await tab('Layout');
    await page.locator('button[data-cmd="alignObjects"]').click();
    await page.locator('button[data-cmd="alignObjects-left"]').click();
  }, async () => {
    const xs = (await frames.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left))));
    return xs.length === 2 && Math.abs(xs[0] - xs[1]) <= 1;
  });
  await frames.nth(0).click();
  await frames.nth(1).click({ modifiers: ['Shift'] });
  const places = () => frames.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y].map(Math.round).join(); }).join(' '));
  const apart = await places();
  await oneStep('Layout ▸ Group', async () => {
    await page.locator('button[data-cmd="groupObjects"]').click();
    await page.locator('button[data-cmd="groupObjects-group"]').click();
  }, async () => (await nodes('frameGroup')).length === 1 && (await places()) === apart);
  const [group] = await nodes('frameGroup');
  if (group) {
    await ed('ed.commands.setNodeSelection(a)', group.pos);
    await oneStep('Layout ▸ Ungroup', async () => {
      await page.locator('button[data-cmd="groupObjects"]').click();
      await page.locator('button[data-cmd="groupObjects-ungroup"]').click();
    }, async () => (await nodes('frameGroup')).length === 0 && (await nodes('image')).length === 2);
  }

  // The group's box follows a member dragged past its edge or a box whose text grows, nothing
  // else moving; members and box agree on the page.
  const small = (alt, x, y) => ({ type: 'image', attrs: { src: PNG, width: 80, height: 60, alt, wrap: 'through', wrapOffset: x, wrapOffsetY: y, inFront: true } });
  const grows = { type: 'textBox', attrs: { width: 100, height: 40, wrap: 'through', wrapOffset: 4, wrapOffsetY: 2, inFront: true }, content: [para('Box')] };
  const seen = () => page.evaluate(() => {
    const of = (el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.right, r.bottom]; };
    const g = document.querySelector('.tiptap .frame-group'), all = [...g.querySelectorAll('.frame-members .image-node, .frame-members .textbox-rotor')].map(of);
    const union = [0, 1, 2, 3].map((i) => Math[i < 2 ? 'min' : 'max'](...all.map((b) => b[i])));
    return { all, off: Math.max(...of(g.querySelector(':scope > .image-rotor')).map((v, i) => Math.abs(v - union[i]))) };
  });
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 1);
  const said1 = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? Math.round(x * 10) / 10 : x));
  const at = { width: 251, height: 116, wrapOffset: 3, wrapOffsetY: 2 };
  for (const [where, attrs, dir] of [['free', { ...at, wrap: 'through', inFront: true }, null], ['on the page', { ...at, wrap: 'through', inFront: true, wrapFromPage: true, wrapOffset: 6, wrapOffsetY: 8 }, 'rtl'], ['wrapped', { ...at, wrap: 'left' }, null], ['between the lines', { ...at, wrap: 'topBottom' }, null]]) {
    await load({ type: 'doc', content: [text, { type: 'paragraph', attrs: { dir }, content: [{ type: 'frameGroup', attrs, content: [small('m', 0, 0), grows] }, ...text.content] }, text] });
    const was = await seen();
    const pic = page.locator('.tiptap img[alt="m"]');
    await pic.click();
    await pic.click();
    const b = await pic.boundingBox();
    await oneStep(`a member of a group ${where} dragged past its corner`, async () => {
      await page.mouse.move(b.x + 40, b.y + 30);
      await page.mouse.down();
      await page.mouse.move(b.x + 20, b.y + 20, { steps: 3 });
      await page.mouse.move(b.x - 10, b.y + 5, { steps: 3 });
      await page.mouse.up();
    }, async () => {
      const now = await seen();
      const ok = now.off <= 1 && same(now.all[0], was.all[0].map((v, i) => v - (i % 2 ? 25 : 50))) && same(now.all[1], was.all[1]);
      if (!ok) console.log(said1({ was, now }));
      return ok;
    });
    const [boxAt] = await nodes('textBox');
    const stood = await seen();
    await page.evaluate((p) => { document.querySelector('.tiptap').editor.commands.focus(p); }, boxAt.pos + 5);
    await oneStep(`the text of a box in a group ${where} growing past its edge`, async () => { await page.keyboard.insertText(' grows and grows'.repeat(4)); }, async () => {
      const now = await seen();
      const ok = now.off <= 1 && now.all[1][3] > stood.all[1][3] + 20 && same(now.all[0], stood.all[0]) && same(now.all[1].slice(0, 3), stood.all[1]);
      if (!ok) console.log(said1({ stood, now }));
      return ok;
    });
  }

  // A chart, and a frame the text wraps round, are not grouped: Group is unavailable and says why,
  // in the tab and in the context menu.
  const pie = { kind: 'pie', stacked: false, title: 'c', legend: true, categories: ['a'], series: [{ name: 's', color: '#4472C4', values: [1] }] };
  const said = [];
  for (const [what, attrs] of [['a chart', { chart: pie }], ['a wrapped picture', { wrap: 'left', inFront: false }]]) {
    const other = pic('c', 6, 2);
    await load({ type: 'doc', content: [{ type: 'paragraph', content: [pic('a', 1, 0.5), { ...other, attrs: { ...other.attrs, ...attrs } }, { type: 'text', text: 'Frames '.repeat(20) }] }, text] });
    const two = page.locator('.tiptap img[alt="a"], .tiptap img[alt="c"]');
    await two.nth(0).click();
    await two.nth(1).click({ modifiers: ['Shift'] });
    await quiet();
    await tab('Layout');
    holds(`Shift+click selects a frame and ${what}`, (await ed('return ed.state.selection.positions?.length ?? 0')) === 2);
    const open = page.locator('button[data-cmd="groupObjects"]');
    if (!(await open.isEnabled())) { holds(`Group opens beside ${what}`, false); continue; }
    await open.click();
    const groupBtn = page.locator('button[data-cmd="groupObjects-group"]');
    const [title, refused] = [await groupBtn.getAttribute('title'), (await groupBtn.getAttribute('aria-disabled')) === 'true'];
    await groupBtn.click({ force: true });
    await page.keyboard.press('Escape');
    holds(`Group refuses ${what}, with a tooltip of its own (${title})`, !!title && !said.includes(title) && refused && (await nodes('frameGroup')).length === 0);
    said.push(title);
    await two.nth(1).click({ button: 'right' });
    const cmGroup = page.getByRole('menuitem', { name: 'Group', exact: true });
    holds(`the context menu's Group refuses ${what}, with the tooltip`,
      (await cmGroup.count()) === 1 && (await cmGroup.getAttribute('aria-disabled')) === 'true' && (await cmGroup.getAttribute('title')) === title);
    await page.keyboard.press('Escape');
  }

  // Draw Table: a drag over the page draws a table, as one step.
  await load({ type: 'doc', content: [para('Before'), { type: 'paragraph' }, para('After')] });
  const blank = await page.locator('.tiptap p', { hasText: 'Before' }).first().boundingBox();
  await oneStep('Draw Table', async () => {
    await tab('Insert');
    await page.locator('[data-cmd="table"] button').first().click();
    await page.locator('button[data-cmd="drawTable"]').click();
    await quiet(100);
    await page.mouse.move(blank.x + 20, blank.y + blank.height + 4);
    await page.mouse.down();
    await page.mouse.move(blank.x + 300, blank.y + 90, { steps: 5 });
    await page.mouse.up();
    await quiet(300);
    await page.keyboard.press('Escape');
  }, async () => (await nodes('table')).length === 1);

  // The pencil's line down a drawn cell splits it in two, and the eraser on that line
  // merges them again; each one step.
  await load({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [para('cell')] }] }] }, para('After')] });
  const cellBox = async () => page.locator('.tiptap td').first().boundingBox();
  const cells = async () => page.locator('.tiptap td').count();
  const pointer = async (cmd) => {
    await tab('Insert');
    await page.locator('[data-cmd="table"] button').first().click();
    await page.locator(`button[data-cmd="${cmd}"]`).click();
    await quiet(100);
  };
  let cell = await cellBox();
  await oneStep('Draw Table: a line down a cell', async () => {
    await pointer('drawTable');
    await page.mouse.move(cell.x + cell.width / 2, cell.y + 3);
    await page.mouse.down();
    await page.mouse.move(cell.x + cell.width / 2, cell.y + cell.height - 3, { steps: 4 });
    await page.mouse.up();
    await quiet(300);
    await page.keyboard.press('Escape');
  }, async () => (await cells()) === 2);
  if ((await cells()) === 2) {
    const right = await page.locator('.tiptap td').nth(1).boundingBox();
    await oneStep('Eraser on the line between two cells', async () => {
      await pointer('tableEraser');
      await page.mouse.click(right.x + 1, right.y + right.height / 2);
      await quiet(300);
      await page.keyboard.press('Escape');
    }, async () => (await cells()) === 1);
  }

  // Zoomed out, where a row is lower than the eraser's reach, it still takes the one line.
  const zoom = (z) => page.evaluate((z) => {
    const range = document.querySelector('.statusbar input[type=range]');
    range.value = z;
    for (const type of ['input', 'change']) range.dispatchEvent(new Event(type, { bubbles: true }));
  }, z);
  await load({ type: 'doc', content: [{ type: 'table', content: ['a', 'b', 'c'].map((t) => ({ type: 'tableRow', content: [{ type: 'tableCell', content: [para(t)] }] })) }, para('After')] });
  await zoom('30');
  await quiet(400);
  cell = await cellBox();
  await oneStep('Eraser on a line of one-line rows at 30 %', async () => {
    await pointer('tableEraser');
    await page.mouse.click(cell.x + cell.width / 2, Math.round(cell.y + cell.height) - 1);
    await quiet(300);
    await page.keyboard.press('Escape');
  }, async () => (await page.locator('.tiptap td').allInnerTexts()).map((t) => t.replace(/\s/g, '')).join() === 'ab,c');
  await zoom('100');

  // With the flags off the entry points are gone, and a document holding the objects
  // still opens and saves them as they are.
  await page.evaluate(() => localStorage.setItem('edentext-features', ''));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });
  const chartJson = { kind: 'pie', stacked: false, title: 'P', legend: true, categories: ['a'], series: [{ name: 's', color: '#4472C4', values: [1] }] };
  const held = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'image', attrs: { src: PNG, width: 120, height: 80, alt: 'P', chart: chartJson } },
    { type: 'textBox', attrs: { width: 200, height: 60, textWarp: 'textArchUp' }, content: [para('Arch')] },
    { type: 'frameGroup', attrs: { width: 200, height: 100 }, content: [
      { type: 'image', attrs: { src: PNG, width: 80, height: 60, wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0 } },
      { type: 'image', attrs: { src: PNG, width: 80, height: 60, wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: 1 } }] }] }] };
  await load(held);
  const hidden = [];
  for (const t of ['Insert', 'Layout']) {
    await tab(t);
    for (const cmd of ['chart', 'shapes', 'wordArt', 'alignObjects', 'groupObjects']) if (await page.locator(`[data-cmd="${cmd}"]`).count()) hidden.push(cmd);
  }
  await tab('Insert');
  await page.locator('[data-cmd="table"] button').first().click();
  for (const cmd of ['drawTable', 'tableEraser']) if (await page.locator(`button[data-cmd="${cmd}"]`).count()) hidden.push(cmd);
  await page.keyboard.press('Escape');
  holds(`flags off: no object entry point is shown${hidden.length ? ` (${hidden.join(', ')})` : ''}`, hidden.length === 0);
  const kept = await ed('const j = JSON.stringify(ed.getJSON()); return j.includes(\'"textWarp":"textArchUp"\') && j.includes(\'"kind":"pie"\') && j.includes(\'frameGroup\');');
  holds('flags off: the chart, WordArt and group stay in the document', kept);
  await page.evaluate(() => localStorage.setItem('edentext-features', 'all'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });
}

// A block selection (Alt+drag over columns 6–9 of three lines) takes what goes into it slice
// by slice: an IME's committed text and typed keys (Backspace too) in every slice, a pasted
// column row by row, Enter clears the slices and breaks the last line. Undo gives the
// document back, the typing in one step. It runs with the default features, as it needs no flag.
export async function blockSelectUi(page, check) {
  await page.evaluate(() => localStorage.setItem('edentext-features', ''));
  // The document's own editor: a header or footer an earlier document left is a `.tiptap` too.
  const BODY = '.tiptap-host .tiptap';
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap-host .tiptap').editor, a), [fn, arg]);
  // One width for every letter, so the columns stand under each other in whatever sheet a module before left.
  const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t, marks: [{ type: 'textStyle', attrs: { fontFamily: 'Courier New' } }] }] });
  const texts = () => ed('const o = []; ed.state.doc.forEach((n) => o.push(n.textContent)); return o.join("|")');
  const three = { type: 'doc', content: [para('aaaa XXXX bbbb'), para('cccc YYYY dddd'), para('eeee HHHH ffff')] };
  // Alt+drag from the first paragraph under `under` to the last one's columns 6–9, upward with `up`.
  const select = async (doc = three, under = BODY, up = false) => {
    await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`, doc);
    await page.waitForTimeout(300);
    if (under.endsWith('.textbox-content')) {
      await page.locator(`${under} p`).first().click();
      await page.waitForTimeout(200);
    }
    const r = await page.evaluate(([under, up]) => {
      // The lines holding a column word, each by its text node.
      const ts = [...document.querySelectorAll(`${under} p`)].map((p) => document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()).filter((t) => t?.data.length >= 9);
      const p0 = ts[0], p2 = ts[ts.length - 1], rg = document.createRange();
      const box = (t) => { rg.setStart(t, 5); rg.setEnd(t, 9); return rg.getBoundingClientRect(); };
      const a = box(p0), b = box(p2);
      // Edges inside the column's outer letters: a kerned line (a loaded sheet's) shifts the
      // middle row by a pixel, and an edge past the column could take half the space after it.
      const rect = { x0: a.left + 2, y0: a.top + 3, x1: b.right - 2, y1: b.bottom - 3 };
      return up ? { x0: rect.x1, y0: rect.y1, x1: rect.x0, y1: rect.y0 } : rect;
    }, [under, up]);
    await page.keyboard.down('Alt');
    await page.mouse.move(r.x0, r.y0);
    await page.mouse.down();
    await page.mouse.move(r.x1, r.y1, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await page.waitForTimeout(150);
    return ed('return ed.state.selection.ranges?.map((r) => ed.state.doc.textBetween(r.$from.pos, r.$to.pos)).join("|")');
  };
  const copied = () => page.evaluate(() => {
    let got = null;
    const grab = (e) => { got = e.clipboardData.getData('text/plain'); };
    window.addEventListener('copy', grab);
    document.execCommand('copy');
    window.removeEventListener('copy', grab);
    return got;
  });
  // The IME step drives Chromium's DevTools protocol; the other engines take the rest.
  const cdp = page.context().browser()?.browserType().name() === 'chromium' ? await page.context().newCDPSession(page) : null;
  const cases = [
    ...(cdp ? [['an IME composition', 'aaaa 日本 bbbb|cccc 日本 dddd|eeee 日本 ffff', async () => {
      await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
      await cdp.send('Input.insertText', { text: '日本' });
    }]] : []),
    ['typed keys', 'aaaa -+ bbbb|cccc -+ dddd|eeee -+ ffff', async () => { await page.keyboard.type('-+x'); await page.keyboard.press('Backspace'); }],
    ['a pasted column', 'aaaa 1 bbbb|cccc 2 dddd|eeee 3 ffff', () => page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', '1\n2\n3\n');
      // Firefox hands the ClipboardEvent constructor's clipboardData over empty; set it on the event.
      const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: dt });
      document.querySelector('.tiptap-host .tiptap').dispatchEvent(e);
    })],
    ['Enter', 'aaaa  bbbb|cccc  dddd|eeee | ffff', () => page.keyboard.press('Enter')],
  ];
  for (const [label, want, act] of cases) {
    const sel = await select();
    check(sel === 'XXXX|YYYY|HHHH', `block selection: Alt+drag takes a column (${sel})`);
    const before = await texts();
    await act();
    await page.waitForTimeout(300);
    const got = await texts();
    check(got === want, `block selection: ${label} fills every slice (${got})`);
    for (let i = 0; i < (label === 'typed keys' ? 1 : 3) && (await texts()) !== before; i++) { await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(150); }
    check((await texts()) === before, `block selection: undo after ${label} gives the text back`);
  }
  await cdp?.detach();
  // Upward from the line just above a table, whose strip there would select a table column.
  const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
  const aboveTable = { type: 'doc', content: [para('aaaa XXXX bbbb'), para('cccc YYYY dddd'), { type: 'table', content: [{ type: 'tableRow', content: [cell('a'), cell('b')] }] }, { type: 'paragraph' }] };
  let sel = await select(aboveTable, `${BODY} >`, true);
  check(sel === 'XXXX|YYYY', `block selection: Alt+drag up from the line above a table takes the column (${sel})`);
  // Inside a text box being edited, whose paragraphs sit in an inline node; copied without separators.
  const inBox = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 260, height: 80 }, content: [para('aaaa XXXX bbbb'), para('cccc YYYY dddd')] }] }] };
  sel = await select(inBox, `${BODY} .textbox-content`);
  const text = await copied();
  check(sel === 'XXXX|YYYY' && text === 'XXXX\nYYYY', `block selection: a column inside a text box, copied line by line (${sel}, ${JSON.stringify(text)})`);

  // After a key every other line shows a caret; Escape ends that, or a block, the text untouched.
  const carets = () => page.evaluate(() => document.querySelectorAll('.tiptap-host .tiptap .block-caret').length);
  await select();
  await page.keyboard.type('x');
  const shown = await carets();
  await page.keyboard.press('Escape');
  await page.keyboard.type('y');
  let got = await texts();
  check(shown === 2 && (await carets()) === 0 && got === 'aaaa x bbbb|cccc x dddd|eeee xy ffff', `block selection: a caret on each other line, Escape ends them (${shown}, ${got})`);
  await select();
  await page.keyboard.press('Escape');
  got = await ed('return ed.state.selection.toJSON().type + " " + ed.state.selection.empty');
  check(got === 'text true' && (await texts()) === 'aaaa XXXX bbbb|cccc YYYY dddd|eeee HHHH ffff', `block selection: Escape ends a block untouched (${got})`);
  // Alt's keyup after a drag is cancelled (Firefox's menu bar), a held Alt's repeats arm nothing.
  await page.evaluate(() => { window.__altUp = []; window.addEventListener('keyup', (e) => { if (e.key === 'Alt') window.__altUp.push(e.defaultPrevented); }); });
  await page.evaluate(() => window.addEventListener('mousedown', () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true, repeat: true, bubbles: true })), { once: true }));
  await select();
  const ups = await page.evaluate(() => window.__altUp);
  const inText = await page.evaluate(() => !!document.activeElement?.closest('.tiptap-host .tiptap'));
  check(ups[0] === true && inText, `block selection: Alt's keyup after a drag is cancelled, the focus stays in the text (${JSON.stringify(ups)}, ${inText})`);
  // An IME after a typed key composes on every line, and typing goes on after it.
  if (cdp) {
    const ime = await page.context().newCDPSession(page);
    await select();
    await page.keyboard.type('x');
    await ime.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await ime.send('Input.insertText', { text: '日' });
    await page.waitForTimeout(200);
    await page.keyboard.type('z');
    got = await texts();
    check(got === 'aaaa x日z bbbb|cccc x日z dddd|eeee x日z ffff', `block selection: an IME after a key composes on every line (${got})`);
    await ime.detach();
  }
  // Read only: Alt+drag selects a block to copy; keys change nothing, Escape ends it.
  await ed('ed.setEditable(false)');
  sel = await select();
  const ro = await copied();
  for (const k of ['x', 'Delete', 'Backspace', 'Enter']) await page.keyboard.press(k);
  got = await texts();
  await page.keyboard.press('Escape');
  const ended = await ed('return ed.state.selection.toJSON().type');
  await ed('ed.setEditable(true)');
  check(sel === 'XXXX|YYYY|HHHH' && ro === 'XXXX\nYYYY\nHHHH' && got === 'aaaa XXXX bbbb|cccc YYYY dddd|eeee HHHH ffff' && ended === 'text',
    `block selection: read only selects and copies a block, keys change nothing (${sel}, ${JSON.stringify(ro)}, ${got}, ${ended})`);

  // A long document: held at the scroller's bottom edge the page scrolls and the column goes
  // on past the first screen; scrolling during the drag (a wheel) leaves its start on its line.
  const long = { type: 'doc', content: Array.from({ length: 150 }, (_, i) => para(`aaaa ${1000 + i} bbbb`)) };
  await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`, long);
  await page.waitForTimeout(800);
  const drag = async (from, hold) => {
    await page.evaluate((i) => document.querySelectorAll('.tiptap-host .tiptap > p')[i].scrollIntoView({ block: 'center' }), from);
    await page.waitForTimeout(300);
    const r = await page.evaluate((i) => {
      const p = document.querySelectorAll('.tiptap-host .tiptap > p')[i], rg = document.createRange();
      rg.setStart(p.firstChild.firstChild, 5); rg.setEnd(p.firstChild.firstChild, 9);
      const b = rg.getBoundingClientRect(), sc = document.querySelector('.editor');
      return { x0: b.left + 2, y0: b.top + 3, x1: b.right - 2, y1: b.bottom - 3, bottom: sc.getBoundingClientRect().top + sc.clientHeight, top: sc.scrollTop };
    }, from);
    await page.keyboard.down('Alt');
    await page.mouse.move(r.x0, r.y0);
    await page.mouse.down();
    const y = await hold(r);
    await page.mouse.up();
    // The column ends on the last line whose letters the pointer reaches, however tall the lines are.
    const to = await page.evaluate((y) => [...document.querySelectorAll('.tiptap-host .tiptap > p')].filter((p) => {
      const rg = document.createRange();
      rg.selectNodeContents(p);
      return rg.getBoundingClientRect().top < y;
    }).at(-1)?.textContent.split(' ')[1], y);
    await page.keyboard.up('Alt');
    await page.waitForTimeout(150);
    const lines = (await ed('return ed.state.selection.ranges?.map((r) => ed.state.doc.textBetween(r.$from.pos, r.$to.pos)).join("|")')).split('|');
    return { lines, scrolled: (await page.evaluate(() => document.querySelector('.editor').scrollTop)) - r.top, from: String(1000 + from), to };
  };
  const run = (d) => d.lines[0] === d.from && d.lines.every((t, i) => t === String(+d.from + i)) && d.lines.at(-1) === d.to;
  // Whole pixels: an engine hands the page a mouse event's coordinates rounded.
  let d = await drag(5, async (r) => { const y = Math.round(r.bottom - 4); await page.mouse.move(r.x1, y, { steps: 6 }); await page.waitForTimeout(1500); return y; });
  check(d.scrolled > 300 && run(d), `block selection: held at the bottom edge the page scrolls, the column runs on (${d.scrolled}px, ${d.lines[0]}…${d.lines.at(-1)}, to ${d.to})`);
  d = await drag(5, async (r) => {
    await page.mouse.move(r.x1, r.y1 + 80, { steps: 4 });
    await page.evaluate(() => document.querySelector('.editor').scrollBy(0, 400));
    await page.waitForTimeout(400);
    const y = Math.round(r.y1 + 81);
    await page.mouse.move(r.x1, y);
    await page.waitForTimeout(150);
    return y;
  });
  check(d.scrolled > 100 && run(d), `block selection: a wheel while dragging keeps the start (${d.scrolled}px, ${d.lines[0]}…${d.lines.at(-1)}, to ${d.to})`);
  await page.evaluate(() => localStorage.setItem('edentext-features', 'all'));
}
