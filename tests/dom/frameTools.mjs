// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The floating toolbars leave what one works on free: a frame's rotate grip can be pressed
// wherever the frame stands, and the header's bar stays off its pictures and the frame's
// toolbar. run.mjs calls it; a probe can call it alone.
import { pathToFileURL } from 'node:url';
import { answerUnsaved, checker, collectErrors, devServer, openApp } from '../browser.mjs';

const SVG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#c33"/></svg>')}`;
const text = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const holding = (node, attrs = {}) => ({ type: 'paragraph', attrs, content: [node] });
const pic = (attrs = {}) => ({ type: 'image', attrs: { src: SVG, width: 120, height: 60, alt: 'logo', ...attrs } });
const box = (attrs = {}) => ({ type: 'textBox', attrs: { width: 160, height: 60, ...attrs }, content: [{ type: 'paragraph' }] });

const HEADERS = {
  'a logo in the line': holding(pic()),
  'a logo on the right': holding(pic(), { textAlign: 'right' }),
  'a logo at the top of the sheet': holding(pic({ wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: -1.2 })),
  'a logo in the sheet\'s corner': holding(pic({ wrap: 'through', inFront: true, wrapOffset: 13.5, wrapOffsetY: -1.2 })),
  'a tall picture': holding(pic({ width: 200, height: 500 })),
  'a text box': holding(box()),
  'a shape': holding(box({ shapeKind: 'ellipse' })),
};

/** What covers the selected frame's grip, and which bars meet, in the page. */
const look = () => {
  const frame = document.querySelector('.image-selected, .textbox-selected, .textbox-active');
  const grip = frame?.querySelector('.image-rotate-handle')?.getBoundingClientRect();
  const bar = document.querySelector('.image-toolbar, .tb-toolbar')?.getBoundingClientRect(), hf = document.querySelector('.hf-bar')?.getBoundingClientRect();
  const pane = document.querySelector('.editor').getBoundingClientRect(), f = frame?.getBoundingClientRect();
  const meet = (a, b) => !!a && !!b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const hit = grip && document.elementFromPoint(grip.left + grip.width / 2, grip.top + grip.height / 2);
  const out = [];
  if (!grip?.height || !bar) out.push('no grip or toolbar');
  else if (hit?.className !== 'image-rotate-handle') out.push(`grip under ${hit?.closest('[class]')?.className}`);
  if (meet(hf, f)) out.push('the header bar over the frame');
  if (meet(hf, bar)) out.push('the two bars over each other');
  if (bar && (bar.top < pane.top - 1 || bar.bottom > Math.min(pane.bottom, innerHeight) + 1)) out.push('the toolbar out of the pane');
  return { out, top: bar && Math.round(bar.top) };
};

export async function frameTools(browser, port, check, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  collectErrors(page, pageErrors, 'frame tools: ');
  await answerUnsaved(page);
  const OPEN = '.hf-active .tiptap';
  const select = (sel) => page.evaluate((s) => {
    const ed = document.querySelector(s).editor;
    let at = -1;
    ed.state.doc.descendants((n, pos) => { if (at < 0 && (n.type.name === 'image' || n.type.name === 'textBox')) at = pos; });
    ed.chain().focus(undefined, { scrollIntoView: false }).setNodeSelection(at).run();
  }, sel);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.evaluate((content) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content }), Array.from({ length: 60 }, (_, i) => text(`Line ${i}`)));
    const bad = [], jumps = [];
    for (const [name, node] of Object.entries(HEADERS)) {
      await page.locator('.hf-layer .hf-zone.hf-header').first().dblclick({ position: { x: 300, y: 8 } });
      await page.waitForSelector(OPEN);
      await page.evaluate(([s, n]) => document.querySelector(s).editor.commands.setContent({ type: 'doc', content: [n, { type: 'paragraph' }] }), [OPEN, node]);
      await select(OPEN);
      await page.waitForTimeout(900);
      const first = await page.evaluate(look);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(/\W+/g, '-')}.png` });
      bad.push(...first.out.map((o) => `${name}: ${o}`));
      // Selecting it anew, once the new frame has settled, leaves the toolbar where it was.
      let kept = null;
      for (let n = 0; n < 2; n++) {
        await page.evaluate((s) => document.querySelector(s).editor.commands.setTextSelection(document.querySelector(s).editor.state.doc.content.size - 1), OPEN);
        await select(OPEN);
        await page.waitForTimeout(300);
        const again = await page.evaluate(look);
        if (kept !== null && again.top !== kept) jumps.push(`${name}: ${kept} → ${again.top}`);
        kept = again.top;
        bad.push(...again.out.map((o) => `${name}, again: ${o}`));
      }
      await page.evaluate(() => document.querySelector('.hf-bar-done').click());
      await page.waitForTimeout(200);
    }
    check(!bad.length, `in a header the rotate grip is free and the bars stay off the frame (${bad.join('; ') || 'all'})`);
    check(!jumps.length, `a frame's toolbar stays put when the frame is selected again (${jumps.join('; ') || 'all'})`);

    // In the text, scrolled so that the frame stands under the ribbon.
    const cut = [];
    for (const [name, node] of [['picture', holding(pic())], ['tall picture', holding(pic({ width: 200, height: 640 }))], ['text box', holding(box())]]) {
      await page.evaluate((n) => { const ed = document.querySelector('.tiptap-host .tiptap').editor;
        ed.commands.setContent({ type: 'doc', content: [...Array.from({ length: 12 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `Line ${i}` }] })), n, ...Array.from({ length: 60 }, () => ({ type: 'paragraph' }))] }); }, node);
      await page.waitForTimeout(400);
      await page.evaluate(() => { const pane = document.querySelector('.editor'), f = document.querySelector('.tiptap-host :is(.image-node, .textbox-node)'), ruler = document.querySelector('.ruler')?.getBoundingClientRect();
        pane.scrollTop += f.getBoundingClientRect().top - (ruler?.bottom || pane.getBoundingClientRect().top) - 34; });
      await select('.tiptap-host .tiptap');
      await page.waitForTimeout(400);
      cut.push(...(await page.evaluate(look)).out.map((o) => `${name}: ${o}`));
    }
    check(!cut.length, `in the text a frame under the ribbon keeps its grip free (${cut.join('; ') || 'all'})`);

    // A file's offset counts from the block's top with its space above, in both spacing models.
    const off = [];
    for (const [model, cm, make] of [['add', 0.5, pic], ['max', 0.5, pic], ['add', 0, pic], ['max', 0, pic], ['add', 0, box]]) {
      const title = { type: 'paragraph', attrs: { styleName: 'Title' }, content: [make({ wrap: 'right', wrapOffsetY: cm }), { type: 'text', text: 'Name' }] };
      const fresh = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
      await fresh.addInitScript(([doc, m]) => {
        localStorage.setItem('edentext-doc', doc);
        localStorage.setItem('edentext-spacing-model', m);
      }, [JSON.stringify({ type: 'doc', content: [text('Above'), title, text('Below')] }), model]);
      const opened = await fresh.newPage();
      collectErrors(opened, pageErrors, 'frame tools: ');
      await opened.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await opened.waitForSelector('.tiptap-host .tiptap :is(.image-node, .textbox-node)', { timeout: 10_000 });
      await opened.waitForTimeout(600);
      const y = await opened.evaluate(() => {
        const frame = document.querySelector('.tiptap-host .tiptap :is(.image-node, .textbox-node)');
        return frame.getBoundingClientRect().top - frame.closest('p').previousElementSibling.getBoundingClientRect().bottom;
      });
      await fresh.close();
      if (Math.abs(y - cm * 37.8) > 1.5) off.push(`${model} ${cm}cm: ${y.toFixed(1)}px`);
    }
    check(!off.length, `a side frame at its block's top or 0.5cm down stands there from the space above (${off.join('; ') || 'both spacing models'})`);
  } catch (err) {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/threw.png` });
    check(false, `frame tools threw: ${err.message ?? err}`);
  } finally {
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 2;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await frameTools(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}

/** The assistant's tool gives a frame another wrap where it shows, as the menu does, in one undo
 *  step and with the caret left where it is. `port`: a dev server's, for the app's modules. */
export async function toolWrap(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' });
  collectErrors(page, pageErrors, 'tool wrap: ');
  await answerUnsaved(page);
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap');
  await page.waitForTimeout(1000);
  const off = [];
  for (const frame of [pic, box]) {
    for (const [attrs, wrap] of [[{ wrap: 'right', wrapOffsetY: 1 }, 'in_front'], [{ wrap: 'topBottom', wrapOffset: 4, wrapOffsetY: 1 }, 'behind'],
      [{ wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: 7 }, 'left'], [{ wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: 7 }, 'top_bottom']]) {
      const seen = await page.evaluate(async ([doc, wrap]) => {
        const [{ runTool }, { blockTexts }] = await Promise.all([import('/src/lib/ai/tools.ts'), import('/src/lib/ai/doc.ts')]);
        const ed = document.querySelector('.tiptap-host .tiptap').editor, wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
        ed.chain().setMeta('addToHistory', false).setContent(doc).setTextSelection(3).run();
        await wait(500);
        const at = () => { const h = ed.view.dom.getBoundingClientRect(), r = ed.view.dom.querySelector('.image-rotor, .textbox-rotor').getBoundingClientRect(); return [r.left - h.left, r.top - h.top]; };
        const was = at(), before = JSON.stringify(ed.getJSON());
        const { mapping } = ed.state.tr, track = ({ transaction: t, appendedTransactions: more = [] }) => [t, ...more].forEach((x) => mapping.appendMapping(x.mapping));
        ed.on('transaction', track);
        const { result } = runTool({ editor: ed, blocks: blockTexts(ed.state.doc), mapping, author: 'AI' }, { id: '1', name: 'frame', args: JSON.stringify({ paragraph: 2, wrap }) });
        ed.off('transaction', track);
        const caret = ed.state.selection.from;
        await wait(400);
        const now = at();
        ed.commands.undo();
        return { result, caret, dx: Math.round(now[0] - was[0]), dy: Math.round(now[1] - was[1]), undone: JSON.stringify(ed.getJSON()) === before };
      }, [{ type: 'doc', content: [text('Lorem ipsum dolor sit amet '.repeat(16)), { type: 'paragraph', content: [frame(attrs), { type: 'text', text: 'Beside the frame '.repeat(20) }] }, ...Array(3).fill(text('Lorem ipsum dolor sit amet '.repeat(16)))] }, wrap]);
      if (!seen.result.startsWith('ok') || seen.caret !== 3 || Math.abs(seen.dx) > 3 || Math.abs(seen.dy) > 3 || !seen.undone) off.push(`${frame().type} ${attrs.wrap} to ${wrap}: ${JSON.stringify(seen)}`);
    }
  }
  check(!off.length, `the assistant's tool wraps a frame where it shows, one undo back (${off.join('; ') || 'all'})`);
  await page.close();
}
