// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Incremental layout equals a fresh one. Every pass of the page and column layout may keep
// what an earlier one placed (a layout key, a plan per node, decorations mapped through an
// edit, an announcement readers measure on), and each such shortcut is right only while its
// key holds everything the result depends on. So: a fixed, seeded series of edits of blocks
// of one height — typed, pasted, deleted, moved, undone and redone, above, at and below a
// page break — and after each, every text the pages paint (body, repeated header rows,
// fields, headers and footers, notes) and every table-break band must stand where a second
// tab, handed the same document afresh, paints it. Paragraphs with page fields and kept
// lines, a table with a repeated header, a columns section, a landscape section with
// first/even headers, footnotes.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/layoutConsistency.mjs`
// (CONSISTENCY_ONLY=name runs one document, or 'heal' or 'triggers'; CONSISTENCY_STEPS=n changes the steps per document).
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { checker, collectErrors, openApp, previewServer, settle, MOD } from '../browser.mjs';

const ED = '.tiptap-host .tiptap';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z8DAwMAAAAwAAX+7vSkAAAAASUVORK5CYII=';

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const para = (t, attrs = {}, extra = []) => ({ type: 'paragraph', attrs, content: [text(t), ...extra] });
const field = { type: 'pageNumber' };
const cell = (t, type = 'tableCell') => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [para(t)] });
const zone = (...content) => ({ type: 'doc', content: content.map((c) => ({ type: 'paragraph', content: c })) });

// Each document: its body, the stored page setup it opens with, and the blocks the edits
// work on ('top': the body's blocks; 'rows': the table's rows; 'cols': the columns section's).
const DOCS = {
  paragraphs: () => ({
    doc: {
      type: 'doc',
      content: Array.from({ length: 64 }, (_, i) => {
        if (i === 30) return { type: 'heading', attrs: { level: 2 }, content: [text(`Heading ${i}`)] };
        if (i === 41) return para(`Kept lines ${i} `.repeat(14), { keepLines: true });
        return para(`Line ${i} `, i % 6 === 0 ? { keepNext: true } : {}, i % 4 === 0 ? [text(' page '), field] : []);
      }),
    },
    scope: 'top',
  }),
  table: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 6 }, (_, i) => para(`Intro ${i}`)),
        { type: 'table', attrs: { repeatHeader: true }, content: [
          { type: 'tableRow', content: ['Alpha', 'Beta', 'Gamma'].map((t) => cell(t, 'tableHeader')) },
          ...Array.from({ length: 60 }, (_, i) => ({ type: 'tableRow', content: [cell(`a${i}`), cell(`b${i}`), cell(`c${i} `, 'tableCell')] })),
        ] },
        para('After the table'),
      ],
    },
    scope: 'rows',
  }),
  columns: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 30 }, (_, i) => para(`Before ${i}`)),
        { type: 'columns', attrs: { count: 2 }, content: Array.from({ length: 70 }, (_, i) => para(`Col ${i}`, {}, i % 9 === 0 ? [text(' p'), field] : [])) },
        ...Array.from({ length: 6 }, (_, i) => para(`End ${i}`)),
      ],
    },
    scope: 'cols',
  }),
  sections: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 56 }, (_, i) => para(`Portrait ${i}`, {}, i % 5 === 0 ? [text(' p'), field] : [])),
        para('Wide 0', { breakBefore: 'page', sectionBreak: true }),
        ...Array.from({ length: 50 }, (_, i) => para(`Wide ${i + 1}`, {}, i % 5 === 0 ? [text(' p'), field] : [])),
      ],
    },
    store: {
      'edentext-hf-sections': JSON.stringify([{}, { orientation: 'landscape', pageNumberStart: 7 }]),
      'edentext-hf-different-first': 'true',
      'edentext-hf-odd-even': 'true',
      'edentext-header': JSON.stringify(zone([text('Odd head '), field])),
      'edentext-header-first': JSON.stringify(zone([text('First head')])),
      'edentext-header-even': JSON.stringify(zone([text('Even head '), field])),
      'edentext-footer': JSON.stringify(zone([text('Foot '), field])),
    },
    scope: 'top',
  }),
  // Paragraphs of several lines: the break splits one, two lines kept on either side.
  lines: () => ({
    doc: { type: 'doc', content: Array.from({ length: 24 }, (_, i) => para(`Long ${i} words `.repeat(i % 3 ? 22 : 9))) },
    scope: 'top',
  }),
  // Pictures floated beside their text near the break, and line numbers counted per page.
  frames: () => ({
    doc: {
      type: 'doc',
      content: Array.from({ length: 60 }, (_, i) => (i % 7 === 5
        ? { type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 90, height: 60, wrap: 'left' } }, text(`Beside ${i} `.repeat(6))] }
        : para(`Framed ${i}`))),
    },
    store: { 'edentext-line-numbering': JSON.stringify({ on: true, interval: 1, distanceCm: 0.5, restart: 'page', countEmpty: true }) },
    scope: 'top',
  }),
  notes: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 70 }, (_, i) => para(`Noted ${i}`, {}, i % 5 === 3 ? [{ type: 'noteRef', attrs: { id: `n${i}`, kind: 'footnote' } }] : [])),
        { type: 'noteSection', content: Array.from({ length: 70 }, (_, i) => i)
          .filter((i) => i % 5 === 3)
          .map((i) => ({ type: 'note', attrs: { id: `n${i}`, kind: 'footnote' }, content: [text(`Note of ${i}`)] })) },
      ],
    },
    scope: 'top',
  }),
};

// A document of one's own (a debug dump's or a JSON file), its letters and digits masked in
// memory: CONSISTENCY_DOC=path. The edits work on its first table's rows, else its blocks.
if (process.env.CONSISTENCY_DOC) {
  const raw = JSON.parse(readFileSync(process.env.CONSISTENCY_DOC, 'utf8'));
  const mask = (n) => (Array.isArray(n) ? n.map(mask) : n && typeof n === 'object'
    ? Object.fromEntries(Object.entries(n).map(([k, v]) => [k, k === 'text' && typeof v === 'string' ? v.replace(/\p{L}/gu, 'x').replace(/\p{N}/gu, '0') : mask(v)]))
    : n);
  const doc = mask(raw.doc ?? raw);
  for (const k of Object.keys(DOCS)) delete DOCS[k];
  DOCS.own = () => ({ doc, scope: doc.content.some((n) => n.type === 'table') ? 'rows' : 'top' });
}

// mulberry32: the same series on every run and engine.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Runs in the page: every painted text's line box and every table-break band, by sheet,
// in document px from the sheet's corner.
function painted() {
  const sheets = [...document.querySelectorAll('.page-sheet')];
  const rects = sheets.map((s) => s.getBoundingClientRect());
  const scale = rects[0].width / sheets[0].offsetWidth;
  const place = (r) => {
    const cy = r.top + r.height / 2;
    let p = rects.findIndex((s) => cy >= s.top - 1 && cy <= s.bottom + 1);
    const s = rects[p] ?? rects[0];
    return { p, x: Math.round((r.left - s.left) / scale), y: Math.round((r.top - s.top) / scale) };
  };
  const seen = (el) => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : !!el.getClientRects().length);
  const out = [];
  const paper = document.querySelector('.paper');
  const walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.nodeValue.trim();
    if (!t || !seen(n.parentElement)) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      out.push({ t: t.slice(0, 24), ...place(r) });
    }
  }
  for (const b of document.querySelectorAll('.table-break-band')) {
    const r = b.getBoundingClientRect();
    if (r.height > 0) out.push({ t: '<band>', ...place(r), h: Math.round(r.height / scale) });
  }
  out.sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  return { sheets: sheets.length, items: out };
}

// What the two tabs paint differently, a few entries of it; '' when nothing.
function differences(a, b) {
  const out = [];
  if (a.sheets !== b.sheets) out.push(`${a.sheets} sheets, afresh ${b.sheets}`);
  const key = (i) => `${i.t}@${i.p}`;
  const unmatched = [...b.items];
  for (const i of a.items) {
    const k = unmatched.findIndex((j) => key(j) === key(i) && Math.abs(j.x - i.x) <= 2 && Math.abs(j.y - i.y) <= 2 && Math.abs((j.h ?? 0) - (i.h ?? 0)) <= 2);
    if (k >= 0) unmatched.splice(k, 1);
    else out.push(`"${i.t}" p${i.p + 1} ${i.x},${i.y}${i.h ? ` h${i.h}` : ''} drawn`);
    if (out.length > 4) break;
  }
  for (const j of unmatched.slice(0, Math.max(0, 6 - out.length))) out.push(`"${j.t}" p${j.p + 1} ${j.x},${j.y}${j.h ? ` h${j.h}` : ''} afresh`);
  return out.join('; ');
}

// The edited tab's blocks of a scope, each with its start position, and the index of the
// first one on the second sheet (the page break the edits gather around).
function blocksOf(scope) {
  const e = document.querySelector('.tiptap-host .tiptap').editor;
  const doc = e.state.doc;
  const list = [];
  if (scope === 'top') doc.forEach((n, off) => { if (n.type.name !== 'noteSection') list.push({ pos: off, size: n.nodeSize }); });
  else {
    doc.descendants((n, pos) => {
      if (list.length) return false;
      if ((scope === 'rows' && n.type.name === 'table') || (scope === 'cols' && n.type.name === 'columns')) {
        n.forEach((c, off) => list.push({ pos: pos + 1 + off, size: c.nodeSize }));
        return false;
      }
      return true;
    });
  }
  const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  let at = list.findIndex((b) => {
    const el = e.view.nodeDOM(b.pos);
    if (!(el instanceof HTMLElement)) return false;
    const r = el.getBoundingClientRect();
    return sheets.length > 1 && r.top >= sheets[1].top - 1;
  });
  if (at < 0) at = Math.floor(list.length / 2);
  const section = scope === 'top' ? list.findIndex((b) => doc.nodeAt(b.pos)?.attrs.sectionBreak === true) : -1;
  return { blocks: list.map((b) => b.pos), at, section };
}

export async function layoutConsistency(browser, port, check, pageErrors) {
  const only = process.env.CONSISTENCY_ONLY;
  const stepsPer = +(process.env.CONSISTENCY_STEPS ?? 16);
  const zooms = process.env.CONSISTENCY_ZOOM ? [[+process.env.CONSISTENCY_ZOOM, 1]] : [[111, 2]];
  for (const [zoom, dpr] of zooms) {
    const ctxA = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: dpr, locale: 'en-US', serviceWorkers: 'block' });
    const ctxB = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: dpr, locale: 'en-US', serviceWorkers: 'block' });
    const [tab, fresh] = [await ctxA.newPage(), await ctxB.newPage()];
    collectErrors(tab, pageErrors, `layout consistency ${zoom}%: `);
    collectErrors(fresh, pageErrors, `layout consistency (fresh) ${zoom}%: `);
    // A document and its page setup into a tab, from a clean store.
    const open = async (page, doc, store) => {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await page.evaluate(([doc, store, zoom]) => {
        localStorage.clear();
        localStorage.setItem('edentext-length-unit', 'cm');
        localStorage.setItem('edentext-features', 'all');
        localStorage.setItem('edentext-zoom', String(zoom));
        localStorage.setItem('edentext-doc', JSON.stringify(doc));
        for (const [k, v] of Object.entries(store ?? {})) localStorage.setItem(k, v);
      }, [doc, store, zoom]);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction((sel) => !!document.querySelector(sel)?.editor, ED, { timeout: 60_000 });
      await settle(page, true, 60_000, 800);
    };
    // The edited tab's document, set afresh in the other tab, both painted.
    // The page setup the edited tab keeps beside its document (a section merged away drops its own).
    const setup = () => tab.evaluate(() => Object.fromEntries(Object.keys(localStorage)
      .filter((k) => k.startsWith('edentext-') && k !== 'edentext-doc').sort().map((k) => [k, localStorage.getItem(k)])));
    let synced = '';
    const compare = async () => {
      const json = await tab.evaluate((sel) => document.querySelector(sel).editor.getJSON(), ED);
      const store = await setup();
      if (JSON.stringify(store) !== synced) {
        synced = JSON.stringify(store);
        await open(fresh, json, store);
      } else {
        await fresh.evaluate(([sel, json]) => document.querySelector(sel).editor.commands.setContent(json), [ED, json]);
        await settle(fresh, true, 30_000, 800);
      }
      const drawn = await tab.evaluate(painted);
      const diff = differences(drawn, await fresh.evaluate(painted));
      if (!diff) return '';
      // Which side is off: the document reloaded from the store is the layout from scratch.
      await open(fresh, json, store);
      const reloaded = differences(drawn, await fresh.evaluate(painted));
      return reloaded ? `the edited tab: ${reloaded}` : `the tab the document was set into: ${diff}`;
    };
    const focusAt = (pos) => tab.evaluate(([sel, pos]) => {
      const e = document.querySelector(sel).editor;
      e.commands.focus();
      e.commands.setTextSelection(pos);
    }, [ED, pos]);
    try {
      for (const [name, make] of Object.entries(DOCS)) {
        if (only && only !== name) continue;
        const { doc, store, scope } = make();
        await open(tab, doc, store);
        await open(fresh, doc, store);
        synced = JSON.stringify(await setup());
        const opened = await compare();
        check(!opened, `${name} at ${zoom}%: the document opens as it paints afresh (${opened})`);
        const rnd = random(+(process.env.CONSISTENCY_SEED ?? 156) + name.length);
        const steps = [];
        let n = 0;
        for (let s = 0; s < stepsPer; s++) {
          const found = await tab.evaluate(blocksOf, scope);
          const { blocks } = found;
          // A section's opening block is the other place a page starts.
          const at = found.section > 0 && rnd() < 0.5 ? found.section : found.at;
          // Above, at or below the break: from three blocks before it to two after.
          const i = Math.max(0, Math.min(blocks.length - 2, at - 3 + Math.floor(rnd() * 6)));
          const pos = blocks[i];
          const kinds = scope === 'rows'
            ? ['addRow', 'addRow', 'deleteRow', 'moveRow', 'type', 'grow', 'replace', 'bold', 'undo', 'redo']
            : ['enter', 'enter', 'paste', 'delete', 'move', 'type', 'grow', 'replace', 'bold', 'undo', 'redo'];
          const kind = kinds[Math.floor(rnd() * kinds.length)];
          const label = `${kind} at ${i - at >= 0 ? '+' : ''}${i - at}`;
          n++;
          if (kind === 'undo' || kind === 'redo') {
            await tab.evaluate((sel) => document.querySelector(sel).editor.commands.focus(), ED);
            await tab.keyboard.press(kind === 'undo' ? `${MOD}+z` : `${MOD}+Shift+z`);
          } else if (kind === 'enter') {
            // A copy of a one-line block: its end, Enter, a text of the same length.
            const end = await tab.evaluate(([sel, pos]) => pos + document.querySelector(sel).editor.state.doc.nodeAt(pos).nodeSize - 1, [ED, pos]);
            await focusAt(end);
            await tab.keyboard.press('Enter');
            await tab.keyboard.type(`New ${n}`);
          } else if (kind === 'paste') {
            const end = await tab.evaluate(([sel, pos]) => pos + document.querySelector(sel).editor.state.doc.nodeAt(pos).nodeSize - 1, [ED, pos]);
            await focusAt(end);
            await tab.evaluate(([sel, n]) => document.querySelector(sel).editor.view.pasteHTML(`<p>P${n}</p><p>Pasted ${n}</p>`), [ED, n]);
          } else if (kind === 'delete') {
            await tab.evaluate(([sel, pos]) => {
              const e = document.querySelector(sel).editor;
              e.view.dispatch(e.state.tr.delete(pos, pos + e.state.doc.nodeAt(pos).nodeSize));
            }, [ED, pos]);
          } else if (kind === 'move' || kind === 'moveRow') {
            await focusAt(pos + (scope === 'rows' ? 3 : 1));
            await tab.evaluate(([sel, dir]) => document.querySelector(sel).editor.commands.moveBlock(dir), [ED, rnd() < 0.5 ? -1 : 1]);
          } else if (kind === 'addRow' || kind === 'deleteRow') {
            await focusAt(pos + 3);
            await tab.evaluate(([sel, c]) => document.querySelector(sel).editor.commands[c === 'addRow' ? 'addRowAfter' : 'deleteRow'](), [ED, kind]);
          } else if (kind === 'type') {
            // One letter into the block's text: the same height, the pass's quickest way out.
            await focusAt(pos + (scope === 'rows' ? 3 : 1) + 2);
            await tab.keyboard.type('x');
          } else if (kind === 'grow') {
            // Text only, a line longer: the pass may skip a block's edit only while its height holds.
            await focusAt(pos + (scope === 'rows' ? 3 : 1) + 1);
            await tab.keyboard.type(' grow'.repeat(scope === 'rows' ? 6 : 18));
          } else if (kind === 'replace' || kind === 'bold') {
            // In place, no position moves: the block's first two letters.
            await tab.evaluate(([sel, pos, kind, rows]) => {
              const e = document.querySelector(sel).editor;
              let from = pos + 1;
              if (rows) {
                // The table's header row, which every page after the first repeats.
                let t = pos;
                const $p = e.state.doc.resolve(pos);
                t = $p.before($p.depth);
                from = t + 1 + 1 + 1 + 1;
              }
              const to = from + 2;
              const was = e.state.doc.textBetween(from, to);
              if (kind === 'replace') e.view.dispatch(e.state.tr.insertText(was === 'Zq' ? 'Yq' : 'Zq', from, to));
              else e.chain().setTextSelection({ from, to }).toggleBold().run();
            }, [ED, pos, kind, scope === 'rows']);
          }
          await settle(tab, true, 30_000, 800);
          const diff = await compare();
          if (diff) steps.push(`step ${s + 1} ${label}: ${diff}`);
          // A difference stays once made; the next steps would only repeat it.
          if (diff) break;
        }
        check(steps.length === 0, `${name} at ${zoom}%: after each of ${stepsPer} edits of even blocks around a page break the pages paint as afresh (${steps.join(' | ')})`);
      }
    // A layout gone wrong with nothing to answer (a rule no pass knows of, drawn here as a
    // block above the break grown by what the first block below it gave up) is set right in
    // the pause after the next edit, even one the pause skips because no block moved.
    if (!only || only === 'heal') {
      const doc = { type: 'doc', content: Array.from({ length: 64 }, (_, i) => para(`Heal ${i}`)) };
      await open(tab, doc);
      // Where page 1's lowest block ends, in document px from the sheet's top: as opened, it
      // is the lowest a block may end there.
      const lowest = () => tab.evaluate(() => {
        const s1 = document.querySelector('.page-sheet').getBoundingClientRect();
        const scale = s1.width / document.querySelector('.page-sheet').offsetWidth;
        let low = 0;
        for (const p of document.querySelectorAll('.tiptap > p')) {
          const r = p.getBoundingClientRect();
          if (r.top >= s1.top && r.top < s1.bottom) low = Math.max(low, r.bottom);
        }
        return (low - s1.top) / scale;
      });
      const opened = await lowest();
      const overhang = async () => (await lowest()) - opened;
      // Page 1's text area ends less than a line below its lowest block as opened.
      const line = await tab.evaluate(() => document.querySelector('.tiptap > p').getBoundingClientRect().height
        / (document.querySelector('.page-sheet').getBoundingClientRect().width / document.querySelector('.page-sheet').offsetWidth));
      await tab.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        const ps = [...document.querySelectorAll('.tiptap > p')];
        const first = ps.findIndex((p) => p.getBoundingClientRect().top >= sheets[1].top - 1);
        const style = document.createElement('style');
        style.textContent = `.tiptap > p:nth-of-type(${first - 2}) { padding-bottom: 40px } .tiptap > p:nth-of-type(${first + 1}) { margin-top: -40px }`;
        document.head.append(style);
      });
      await tab.waitForTimeout(500);
      const broken = await overhang();
      // A letter into the document's first block: as tall as before, far above the break.
      await focusAt(3);
      await tab.keyboard.type('x');
      await tab.waitForTimeout(2500);
      const healed = await overhang();
      check(broken > line && healed < line,
        `a layout gone wrong without an edit to answer heals in the pause after the next one (page 1 reaching ${broken.toFixed(1)} px past its opened end, ${healed.toFixed(1)} after a letter elsewhere and a pause; a line ${line.toFixed(1)} px)`);
    }
    // What changes the layout without a document edit must set a pass going all the same:
    // after each, the pages paint as the document opened afresh with the same setup does.
    if (!only || only === 'triggers') {
      const ribbon = async (tabId, cmd, item) => {
        await tab.click(`#ribbon-tab-${tabId}`);
        await tab.click(`[data-cmd="${cmd}"]`);
        if (item) await tab.click(item);
      };
      const TRIGGERS = [
        ['zoom in', () => ribbon('view', 'zoomIn').then(() => tab.click('[data-cmd="zoomIn"]'))],
        ['zoom back', () => ribbon('view', 'zoomOut').then(() => tab.click('[data-cmd="zoomOut"]'))],
        ['a narrower window', () => tab.setViewportSize({ width: 900, height: 700 })],
        ['the window back', () => tab.setViewportSize({ width: 1400, height: 1000 })],
        ['narrow margins', () => ribbon('layout', 'margins', '[data-cmd="margins-narrow"]')],
        ['landscape', () => ribbon('layout', 'orientation', '[data-cmd="orientation-landscape"]')],
        ['portrait', () => ribbon('layout', 'orientation', '[data-cmd="orientation-portrait"]')],
        ['normal margins', () => ribbon('layout', 'margins', '[data-cmd="margins-normal"]')],
        ['line numbers', () => ribbon('layout', 'lineNumbers', '.ribbon-menu button:nth-child(3)')],
        ['no line numbers', () => ribbon('layout', 'lineNumbers', '.ribbon-menu button:nth-child(1)')],
        ['hyphenation', () => ribbon('layout', 'hyphenation')],
        ['draft view and back', () => ribbon('view', 'view-draft').then(() => ribbon('view', 'view-print'))],
        ['web view and back', () => ribbon('view', 'view-web').then(() => ribbon('view', 'view-print'))],
        ['formatting marks', () => tab.keyboard.press('Control+F10')],
        ['a header of three lines', async () => {
          await ribbon('insert', 'header');
          await tab.waitForSelector('.hf-zone .tiptap[contenteditable="true"]', { timeout: 5000 });
          await tab.keyboard.type('Head');
          for (let i = 0; i < 3; i++) await tab.keyboard.press('Enter');
          await tab.keyboard.press('Escape');
        }],
        ['a face still to load', () => tab.evaluate((sel) => document.querySelector(sel).editor.chain().selectAll().setFontFamily('Carlito').run(), ED)],
      ];
      // Long words, so hyphenation moves line breaks; paragraphs of several lines, so a page splits one.
      const doc = { type: 'doc', content: Array.from({ length: 30 }, (_, i) => para(`Trigger ${i} extraordinarily comprehensive internationalization `.repeat(i % 3 ? 7 : 3))) };
      await open(tab, doc);
      await open(fresh, doc);
      synced = JSON.stringify(await setup());
      const off = [];
      for (const [label, fire] of TRIGGERS) {
        try { await fire(); } catch (err) { off.push(`${label}: could not fire (${String(err.message ?? err).split('\n')[0]})`); continue; }
        await settle(tab, true, 30_000, 800);
        const diff = await compare();
        if (diff) off.push(`${label}: ${diff}`);
      }
      check(off.length === 0, `after each change of layout without an edit the pages paint as afresh (${TRIGGERS.length} triggers${off.length ? `: ${off.join(' | ')}` : ''})`);
    }
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await layoutConsistency(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
