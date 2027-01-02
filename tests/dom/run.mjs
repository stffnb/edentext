// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Browser DOM run: the layout the vitest suite cannot see. A corpus document is
// opened and its pagination watched through a settle, a reload, a zoom and an edit —
// the page count is what every layer on the page is measured against. Fails on any
// uncaught page error.
import { join } from 'node:path';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { ROOT, MOD, checker, collectErrors, devServer, previewServer, openApp, settle, answerUnsaved } from '../browser.mjs';
import { lowContrast as lowContrastIn, sweepChrome } from './chrome.mjs';
import { checkViews, checkDraftBreaks, checkFloatingBars, checkZoomedTable } from './views.mjs';
import { frameAndTableUi } from './frameUi.mjs';
import { objectsUi, blockSelectUi } from './objectsUi.mjs';
import { touchUi } from './touch.mjs';
import { clipboardUi } from './clipboardUi.mjs';
import { ownTemplatesUi } from './ownTemplatesUi.mjs';
import { backupUi } from './backupUi.mjs';
import { fullStorageUi, versionHistoryUi } from './versionHistoryUi.mjs';
import { quickPartsUi } from './quickPartsUi.mjs';
import { libraryFoldersUi } from './libraryFoldersUi.mjs';
import { textLibraryUi } from './textLibraryUi.mjs';
import { sweepValues } from './values.mjs';
import { checkLineEnds, checkRasterPdf, checkRasterSelection, checkRasterTurned, checkRtfFormulaPicture, checkTextBothSides, checkTurnedAcrossPages, checkTurnedCells, checkVectorBreaks, checkVectorDecor, checkVectorFill, checkVectorFrames, checkVectorIndex, checkVectorNotes, checkVectorNumbers, checkVectorPage, checkVectorRows, checkVectorSpans, checkVectorWidth, checkVectorZones } from './rasterPdf.mjs';
import { checkColumnBalance, checkColumnHyphens, checkColumnBands, checkColumnFill, checkColumnLists, checkColumnNotes, checkColumnPageBreak, checkColumnPictures, checkColumnPrint, checkCellWidths, checkColumnTables, checkNotesBelowRows, checkRowLook, checkSpanAcrossPages, checkSpanLines, checkTallRow, checkSpanKept, checkTallSpan, checkTallSpanPdf } from './columnFill.mjs';
import { checkCaretReveal, checkScrollAnchor } from './caretReveal.mjs';
import { fontFeaturesUi } from './fontFeaturesUi.mjs';
import { boxHeadings } from './boxHeadings.mjs';
import { listStartUi } from './listStartUi.mjs';
import { mailMergeUi } from './mailMergeUi.mjs';
import { labelsUi } from './labelsUi.mjs';
import { bandClick, tableCaret, tableDialogs, tableSteps } from './tableCaret.mjs';
import { chromeFocus, commentTyping, controlTyping, shapeTyping } from './typingGoesOn.mjs';
import { quickAccess, styleMenu } from './quickAccess.mjs';
import { favorites } from './favorites.mjs';
import { floatingContrast } from './floatingContrast.mjs';
import { bandScroll } from './bandScroll.mjs';
import { classicScrollbar } from './classicScrollbar.mjs';
import { readGate, restrictedRoutes } from './readGate.mjs';
import { docxPlaces } from './docxPlaces.mjs';
import { framesInARow, paragraphFrames } from './paragraphFrames.mjs';
import { paragraphMark } from './paragraphMark.mjs';
import { zoneHoles } from './zoneHoles.mjs';
import { zoneTabs } from './zoneTabs.mjs';
import { frameTools, toolWrap } from './frameTools.mjs';
import { fontPair } from './fontPair.mjs';
import { paragraphFields } from './paragraphFields.mjs';
import { languageMenu } from './languageMenu.mjs';
import { spellingButton } from './spellingButton.mjs';
import { wordKeys } from './wordKeys.mjs';
import { spokenLanguages } from './spokenLanguages.mjs';
import { variableNotes } from './variableNotes.mjs';
import { draftDialogs } from './draftDialogs.mjs';
import { indexUpdate } from './indexUpdate.mjs';
import { printedPages } from './printedPages.mjs';
import { endnotes } from './endnotes.mjs';
import { checkLongNotes } from './longNotes.mjs';
import { pageCopies } from './pageCopies.mjs';
import { emptyMark } from './emptyMark.mjs';
import { hostilePaste } from './hostilePaste.mjs';
import { linkedPicture } from './linkedPicture.mjs';
import { phoneApp } from './phoneApp.mjs';
import { phoneInput } from './phoneInput.mjs';
import { phoneSafety } from './phoneSafety.mjs';
import { phoneView } from './phoneView.mjs';
import { viewNumbers } from './viewNumbers.mjs';
import { webSizes } from './webSizes.mjs';
import { phoneOffline } from './phoneOffline.mjs';
import { phoneScreens } from './phoneScreens.mjs';
import { recordedGestures } from './recordedGestures.mjs';
import { navigatorViews, revisionCards } from './recordedNames.mjs';
import { pageFill, tallLines, longBlocks, belowFrames, bandsBeside, spacedAnchors, framesSharingParagraph, bandsBelowHangingFrame, leadingFrames, runningTitles, titleAtPageFoot, chapterNames, mixedZoneLooks, hiddenBoxText, emptyPaper, continuedSection, tallRowInColumns, tallRowAtPageEnd, tallRows, keptWithNotes, emptyLinesAtPageEnd, setLinesAtPageEnd, picturesAtTextFoot, draggedEdges, framesHeldInTextArea, cellLinesAtPageEnd, ownZoneHeights, switchedZones, hyphenAtPageEnd, insertedPictures, captionedPictures, spacedBlocksAtPageEnd, recordedViews } from './pageFill.mjs';
import { cutTable, tableBreak } from './tableBreak.mjs';
import { layoutConsistency } from './layoutConsistency.mjs';

const PORT = +(process.env.DOM_PORT ?? 4185);
// DOM_PART=1..5 runs one part, each from a fresh app on its own (CI runs them side by side), and
// a list such as 4,5 those parts one after the other; unset, all.
const PARTS = 5;
const PART = (process.env.DOM_PART ?? '').split(',').filter((n) => n.trim()).map(Number);
if (!PART.every((n) => Number.isInteger(n) && n >= 1 && n <= PARTS)) throw new Error(`DOM_PART must be parts 1..${PARTS}, such as 2 or 4,5, not "${process.env.DOM_PART}"`);
const inPart = (n) => !PART.length || PART.includes(n);
const { check, failures } = checker();
const server = await previewServer(PORT);
const { browser, page, pageErrors } = await openApp(PORT);

// "Page 1 of 4" in the status bar is the editor's own count, after its settle loop.
const pageCount = () => page.evaluate(() => {
  const m = /of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '');
  return m ? +m[1] : 0;
});
const settled = async (want) => {
  await page.waitForFunction((n) => {
    const m = /of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '');
    return m && (n ? +m[1] === n : +m[1] > 1);
  }, want, { timeout: 30_000 }).catch(() => {});
  return pageCount();
};
// The status bar's spell-check language: 'sel' is the paragraph or selection (its submenu), 'doc' all text.
// A document for the next load. The reload's pagehide writes an edit still waiting for the
// autosave over it, so it is staged in sessionStorage too and put back before the app reads.
await page.addInitScript(() => {
  const d = sessionStorage.getItem('dom-staged-doc');
  if (d !== null) { localStorage.setItem('edentext-doc', d); sessionStorage.removeItem('dom-staged-doc'); }
});
const storeDoc = (d) => page.evaluate((d) => {
  localStorage.setItem('edentext-doc', JSON.stringify(d));
  sessionStorage.setItem('dom-staged-doc', JSON.stringify(d));
}, d);
const pickSpellLanguage = async (scope, label) => {
  await page.click('.statusbar .lang-picker');
  const layer = page.locator('.statusbar .menu-layer');
  if (scope === 'sel') await layer.locator('.cm-subwrap > button').click();
  const list = scope === 'sel' ? layer.locator('.cm-sub') : layer;
  await list.getByRole('menuitemcheckbox', { name: label, exact: true }).click();
};

try {
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });

  if (inPart(1)) {
    // What the browser asks before closing the tab: a beforeunload nobody cancels lets it go.
    const holdsOn = () => page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    check(!(await holdsOn()), 'an empty document lets the tab close');

    // Save on a document with no file behind it settles the format first: the download
    // route cannot read one back from the browser's own dialog.
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await page.fill('.doc-name-input', 'Export Probe');
    await page.click('.tiptap');
    await page.keyboard.type('Format first');
    check(await holdsOn(), 'a document that was never saved warns before the tab closes');
    await page.keyboard.press(`${MOD}+s`);
    const [firstSave] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('dialog[open] [data-format="docx"]').click().then(() => page.locator('dialog[open] [data-save]').click()),
    ]);
    check(firstSave.suggestedFilename() === 'Export Probe.docx',
      `Ctrl+S on an unsaved document asks for the format (${firstSave.suggestedFilename()})`);
    check(!(await holdsOn()), 'the saved document lets the tab close again');

    // File ▸ Export…: one dialog, the name first (a download never reports it), then the format;
    // PDF goes on to its options and takes the name along.
    const openExport = async () => { await page.click('.ribbon-tab-file'); await page.click('[data-cmd="export"]'); await page.waitForSelector('dialog.export-format[open]'); };
    await openExport();
    const exportForm = await page.evaluate(() => ({
      name: document.querySelector('dialog[open] .name-input')?.value,
      formats: [...document.querySelectorAll('dialog[open] [data-format]')].map((e) => e.dataset.format),
    }));
    await page.click('dialog[open] [data-format="md"]');
    await page.fill('dialog[open] .name-input', 'Notes R84');
    const [mdFile] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('dialog[open] [data-export]')]);
    const mdText = await readFile(await mdFile.path(), 'utf8');
    check(exportForm.name === 'Export Probe' && exportForm.formats.join() === 'pdf,txt,md,html,rtf,epub'
      && mdFile.suggestedFilename() === 'Notes R84.md' && mdText.includes('Format first'),
      `File ▸ Export… names the file first and exports the picked format (${JSON.stringify(exportForm)}, ${mdFile.suggestedFilename()}, ${JSON.stringify(mdText.slice(0, 30))})`);
    await openExport();
    await page.click('dialog[open] [data-format="pdf"]');
    await page.fill('dialog[open] .name-input', 'Paper R84');
    await page.click('dialog[open] [data-export]');
    const toPdfOptions = await page.waitForSelector('dialog[open] [data-pdf-export-go]', { timeout: 5_000 }).then(() => true, () => false);
    await page.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = Array.from(new Uint8Array(buf)); }; });
    await page.check('dialog[open] input[name="pdf-kind"][value="raster"]');
    await page.click('dialog[open] [data-pdf-export-go]');
    await page.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
    const pdfLatin = Buffer.from(await page.evaluate(() => { const b = window.__pdfBytes; delete window.__edentextPdfSink; return b; })).toString('latin1');
    const titleHex = `FEFF${[...'Paper R84'].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()).join('')}`;
    check(toPdfOptions && pdfLatin.includes(`/Title <${titleHex}>`), `Export as PDF goes on to the PDF options and the PDF takes the name (${toPdfOptions})`);

    // Every text format downloads whole under its name and, but EPUB, opens again with its text.
    const exported = {};
    for (const format of ['txt', 'md', 'html', 'rtf', 'epub']) {
      await openExport();
      await page.click(`dialog[open] [data-format="${format}"]`);
      await page.fill('dialog[open] .name-input', 'Round');
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('dialog[open] [data-export]')]);
      const bytes = await readFile(await file.path());
      const text = bytes.toString('utf8');
      let whole;
      if (format === 'epub') {
        const files = (() => { try { return unzipSync(new Uint8Array(bytes)); } catch { return {}; } })();
        whole = Object.keys(files)[0] === 'mimetype' && !!files['OEBPS/toc.ncx'] && Object.entries(files).some(([n, b]) => n.endsWith('.xhtml') && strFromU8(b).includes('Format first'));
      } else {
        whole = text.includes('Format first') && (format === 'html' ? /<\/html>\s*$/.test(text) : format === 'rtf' ? /^\{\\rtf1[\s\S]*\\sectd[\s\S]*\}\s*$/.test(text) : true);
        await page.setInputFiles('input.file-input[accept*=".odt"]', { name: `Round.${format}`, mimeType: 'application/octet-stream', buffer: bytes });
        whole &&= await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor?.state.doc.textContent.includes('Format first'),
          null, { timeout: 10_000 }).then(() => true, () => false);
      }
      exported[format] = `${file.suggestedFilename()}${whole ? '' : ' (incomplete or unreadable)'}`;
    }
    check(Object.entries(exported).every(([f, v]) => v === `Round.${f}`), `each text format downloads whole and opens again (${JSON.stringify(exported)})`);

    // A multi-page corpus document, through the file input (no picker in headless).
    await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/05-breaks.odt'));
    await page.waitForFunction(() => (document.querySelector('.tiptap')?.textContent ?? '').length > 200,
      null, { timeout: 30_000 });
    const opened = await settled();
    check(opened > 1, `corpus document opens and paginates (${opened} pages)`);

    // The settle loop re-measures for a while after the last change; the count it lands
    // on has to be the one it keeps.
    await page.waitForTimeout(2000);
    const still = await pageCount();
    check(still === opened, `the page count holds still after the settle (${opened} → ${still})`);

    // The same document out of the autosave paginates the same way.
    await page.waitForFunction(() => (localStorage.getItem('edentext-doc') ?? '').length > 1000,
      null, { timeout: 15_000 });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    const restored = await settled(opened);
    check(restored === opened, `the restored document keeps its page count (${restored})`);

    // Zoom is a transform over the same layout, so it must not move a page break.
    await page.evaluate(() => localStorage.setItem('edentext-zoom', '50'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    const zoomed = await settled(opened);
    check(zoomed === opened, `zooming out keeps the page count (${zoomed} at 50%)`);
    // A page that fits leaves no sideways scrolling: the page numbers beside it and both
    // rulers stay inside the scroller, whose side paddings differ under the vertical ruler.
    const sideOverflow = () => page.evaluate(() => {
      const e = document.querySelector('.editor');
      return { over: e.scrollWidth - e.clientWidth, labels: !!e.querySelector('.page-label'), vruler: !!e.querySelector('.vruler') };
    });
    const side = await sideOverflow();
    check(side.over === 0 && side.labels && side.vruler, `a page that fits does not scroll sideways at 50% (${JSON.stringify(side)})`);

    // The ruler's marks between the cm and its numbers thin out with the zoom: whatever
    // is drawn keeps clear of its neighbours, and at 100% the quarter marks are there.
    const ruler = () => page.evaluate(() => {
      const marks = Array.from(document.querySelectorAll('.ruler .sub'), (m) => m.getBoundingClientRect().left).sort((a, b) => a - b);
      const labels = Array.from(document.querySelectorAll('.ruler .tick span'), (s) => s.getBoundingClientRect()).sort((a, b) => a.left - b.left);
      const gaps = marks.slice(1).map((x, i) => x - marks[i]);
      const crowded = labels.slice(1).some((r, i) => r.left < labels[i].right + 2)
        || marks.some((x) => labels.some((r) => x > r.left - 2 && x < r.right + 2));
      return { count: marks.length, minGap: gaps.length ? Math.min(...gaps) : Infinity, crowded };
    });
    const rulerClear = async (zoom) => {
      const r = await ruler();
      check(r.minGap >= 6 && !r.crowded, `the ruler's marks and numbers keep clear at ${zoom}% (${r.count} marks)`);
      return r;
    };
    await rulerClear(50);
    await page.evaluate(() => localStorage.setItem('edentext-zoom', '20'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.ruler .strip', { timeout: 15_000 });
    await rulerClear(20);

    await page.evaluate(() => localStorage.setItem('edentext-zoom', '100'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settled(opened);
    const full = await rulerClear(100);
    check(full.count >= 3 * 15, `the ruler shows quarter-cm marks at 100% (${full.count})`);

    // A stop dragged past the text edge stays on it, on top of the right indent's handle,
    // and is still the marker a grab there takes off; a double-click opens the Tabs dialog
    // without moving its stop, and Clear All empties the paragraph.
    {
      const stopsAt = () => page.evaluate(() => document.querySelector('.tiptap').editor.state.selection.$from.parent.attrs.tabStops);
      const own = await page.evaluate(() => {
        const ed = document.querySelector('.tiptap').editor;
        ed.commands.setTextSelection(1);
        return ed.state.selection.$from.parent.attrs.tabStops;
      });
      const strip = await page.locator('.ruler .strip').boundingBox();
      const y = strip.y + strip.height - 4;
      const edge = await page.locator('.ruler .strip [title="Right indent"]').boundingBox();
      const edgeX = edge.x + edge.width / 2;
      const drag = async (from, x, dy = 0) => {
        await page.mouse.move(from.x, from.y); await page.mouse.down();
        await page.mouse.move(x, from.y + dy, { steps: 6 }); await page.mouse.up();
        await page.waitForTimeout(300);
      };
      await page.mouse.click(edgeX - 60, y);
      await page.waitForTimeout(300);
      const added = await stopsAt();
      const marker = await page.locator('.ruler .stop').last().boundingBox();
      await drag({ x: marker.x + marker.width / 2, y }, edgeX + 40);
      const atEdge = await stopsAt();
      const textCm = await page.evaluate(() => {
        const tip = document.querySelector('.tiptap');
        const cs = getComputedStyle(tip);
        return (tip.offsetWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / (96 / 2.54);
      });
      const edgeCm = Math.max(...(atEdge ?? '').split(';').map((s) => parseFloat(s)));
      check(added && Math.abs(edgeCm - textCm) < 0.1, `a stop dragged past the text edge stays on it (${atEdge}, column ${textCm.toFixed(2)} cm)`);
      await drag({ x: edgeX, y }, edgeX, 80);
      check((await stopsAt()) === own, `a stop on the right indent's handle pulls off the ruler (${await stopsAt()})`);

      // A click right at the text's end, on the right indent's handle or on the margin's edge
      // above it, sets a stop there; a drag from either moves the handle and sets none.
      const direct = async (dir) => {
        await page.evaluate((dir) => document.querySelector('.tiptap').editor.chain().setTextSelection(1).updateAttributes('paragraph', { dir, tabStops: null }).run(), dir);
        await page.waitForTimeout(200);
        const handle = await page.locator('.ruler .strip [title="Right indent"]').boundingBox();
        const x = handle.x + handle.width / 2;
        const got = [];
        for (const at of [y, strip.y + 8]) {
          await page.mouse.click(x, at);
          await page.waitForTimeout(200);
          got.push(parseFloat(await stopsAt()));
          await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setTabStops([]));
        }
        await drag({ x, y }, x + (dir ? 60 : -60));
        const dragged = await page.evaluate(() => { const a = document.querySelector('.tiptap').editor.state.selection.$from.parent.attrs; return { indent: parseFloat(a.indentRight), stops: a.tabStops }; });
        await page.evaluate(() => document.querySelector('.tiptap').editor.chain().setIndentRight(0).updateAttributes('paragraph', { dir: null, tabStops: null }).run());
        check(got.every((cm) => Math.abs(cm - textCm) < 0.02) && dragged.indent > 1 && !parseFloat(dragged.stops),
          `${dir ?? 'ltr'}: a click at the text's end sets a stop there, a drag moves the right indent (${got} of ${textCm.toFixed(2)} cm, ${JSON.stringify(dragged)})`);
      };
      await direct(null);
      await direct('rtl');

      await page.mouse.click(edgeX - 60, y);
      await page.waitForTimeout(300);
      const placed = await stopsAt();
      const m2 = await page.locator('.ruler .stop').last().boundingBox();
      await page.mouse.dblclick(m2.x + m2.width / 2 + 2, m2.y + m2.height / 2);
      const dialog = page.locator('dialog[open]', { hasText: 'Clear All' });
      const opened = await dialog.waitFor({ timeout: 3000 }).then(() => true).catch(() => false);
      check(opened && (await stopsAt()) === placed, `a double-click on a stop opens the Tabs dialog and leaves the stop (${placed} → ${await stopsAt()})`);
      if (opened) {
        await dialog.getByRole('button', { name: 'Clear All' }).click();
        await page.waitForTimeout(200);
        check(!(await stopsAt()) && await dialog.locator('.list .stop').count() === 0, 'Clear All removes every stop of the paragraph');
        await dialog.getByRole('button', { name: 'Close' }).click();
      }
      await page.evaluate((s) => {
        const ed = document.querySelector('.tiptap').editor;
        ed.chain().setTextSelection(1).setTabStops([]).run();
        if (s) ed.chain().updateAttributes('paragraph', { tabStops: s }).run();
      }, own);
    }

    // A language for all text rewrites every block's attrs, the blocks on both sides of each
    // page break included; the breaks have to stay where they were, and through the undo.
    // Kept-together paragraphs break between blocks, and a language of their own first
    // gives clearing it something to change. Every step is undone again after.
    const breaks = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-page-break-spacer]'),
      (s) => Math.round(s.getBoundingClientRect().top)).join(','));
    // A slow runner may still be paginating after a fixed pause: read until two reads agree.
    const relabel = async (how) => {
      await page.evaluate(how);
      await page.waitForTimeout(1500);
      let prev, cur = await breaks();
      for (let i = 0; i < 20 && cur !== prev; i++) { await page.waitForTimeout(750); [prev, cur] = [cur, await breaks()]; }
      return cur;
    };
    const undo = () => document.querySelector('.tiptap').editor.commands.undo();
    const breaksKept = await relabel(() => document.querySelector('.tiptap').editor.chain()
      .selectAll().updateAttributes('paragraph', { keepLines: true }).setTextSelection(1).run());
    const breaksLabelled = await relabel(() => document.querySelector('.tiptap').editor.chain()
      .selectAll().setBlockLanguage('fr-FR').setTextSelection(1).run());
    // The caret stays at the top, and the view scrolled away from it stays where it is.
    const scrolled = () => page.evaluate(() => Math.round(document.querySelector('.editor').scrollTop));
    await page.evaluate(() => { const ed = document.querySelector('.editor'); ed.scrollTop = ed.scrollHeight; });
    const scrollBefore = await scrolled();
    await pickSpellLanguage('doc', 'Deutsch');
    await page.waitForTimeout(300);
    const scrollAfter = await scrolled();
    await page.evaluate(() => { document.querySelector('.editor').scrollTop = 0; });
    const breaksCleared = await relabel(() => {});
    const breaksUndone = await relabel(undo);
    check(breaksKept.includes(',') && [breaksLabelled, breaksCleared, breaksUndone].every((b) => b === breaksKept),
      `a language for all text keeps the page breaks (${breaksKept} → ${breaksLabelled} → ${breaksCleared} → ${breaksUndone})`);
    check(scrollBefore > 0 && scrollAfter === scrollBefore,
      `a language for all text leaves the view where it was (scrollTop ${scrollBefore} → ${scrollAfter})`);
    await page.evaluate(undo);
    await page.evaluate(undo);
    await settled(opened);

    // The caret is placed through the editor: a click lands wherever the element's centre
    // happens to be. The focus itself arrives on the next animation frame, so a key sent
    // before it is lost — wait for it.
    const caretTo = async (pos) => {
      await page.evaluate((p) => document.querySelector('.tiptap').editor.commands.focus(p), pos);
      await page.waitForFunction(() => document.activeElement === document.querySelector('.tiptap'), null, { timeout: 5000 });
    };
    const firstParagraphEnd = () => page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.firstChild.nodeSize - 1);

    // A page break after the first paragraph pushes the rest down a page, and undo takes
    // it back. (A break before the empty last paragraph yields no page.)
    await caretTo(await firstParagraphEnd());
    await page.keyboard.press(`${MOD}+Enter`);
    const broken = await settled(opened + 1);
    await caretTo('end');
    await page.keyboard.press(`${MOD}+z`);
    const undone = await settled(opened);
    check(broken === opened + 1 && undone === opened,
      `a page break adds a page and undo takes it back (${opened} → ${broken} → ${undone})`);

    // A plugin view rebuilt while a pass is pending (plugins reconfigured) paginates on.
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      const plugin = ed.state.plugins.find((p) => p.key.startsWith('pageBreaks$'));
      ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false).setMeta('forcePageBreakRecalc', true));
      ed.unregisterPlugin('pageBreaks');
      ed.registerPlugin(plugin);
    });
    await caretTo(await firstParagraphEnd());
    await page.keyboard.press(`${MOD}+Enter`);
    const rebuilt = await settled(opened + 1);
    await caretTo('end');
    await page.keyboard.press(`${MOD}+z`);
    check(rebuilt === opened + 1 && await settled(opened) === opened,
      `pagination survives its plugin view being rebuilt mid-pass (${opened} → ${rebuilt})`);

    // The unsaved dot: an edit raises it, opening a file clears it, and so does an undo back
    // to the opened text (a checksum, not the document's identity; the steps above leave
    // their own edits). It follows on the next idle beat, so wait for the state.
    const dot = async (want) => {
      await page.waitForFunction((w) => !!document.querySelector('.doc-dirty') === w, want, { timeout: 10_000 })
        .catch(() => {});
      return page.evaluate(() => !!document.querySelector('.doc-dirty'));
    };
    await caretTo('end');
    await page.keyboard.type('nachtrag');
    const raised = await dot(true);
    await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/04-table.odt'));
    await page.waitForFunction(() => document.querySelector('.tiptap table td')?.textContent.trim(),
      null, { timeout: 30_000 });
    const opened2 = await dot(false);
    await caretTo('end');
    await page.keyboard.type('nachtrag');
    const marked = await dot(true);
    await page.keyboard.press(`${MOD}+z`);
    const backToSaved = await dot(false);
    check(raised && !opened2 && marked && !backToSaved,
      `the dot follows the text (edit: ${raised}, after open: ${opened2}, edit: ${marked}, undone: ${backToSaved})`);

    // The page setup is in the file too, so a margin preset marks it as much as text does.
    await page.locator('.ribbon-tab', { hasText: 'Layout' }).first().click();
    await page.locator('.rb-label', { hasText: 'Margins' }).first().click();
    await page.locator('.ribbon-menu button', { hasText: 'Narrow' }).first().click();
    const afterMargins = await dot(true);
    check(afterMargins, `a margin preset marks the document unsaved (${afterMargins})`);

    // The page setup is on the one undo stack too: the preset is taken back and redone.
    const margins = () => page.evaluate(() => localStorage.getItem('edentext-page-margins') ?? '');
    const narrow = await margins();
    await page.waitForTimeout(600);
    await caretTo('end');
    await page.keyboard.press(`${MOD}+z`);
    const wideAgain = await page.waitForFunction((n) => (localStorage.getItem('edentext-page-margins') ?? '') !== n, narrow, { timeout: 5000 })
      .then(() => true, () => false);
    await page.keyboard.press(`${MOD}+Shift+z`);
    const narrowAgain = await page.waitForFunction((n) => (localStorage.getItem('edentext-page-margins') ?? '') === n, narrow, { timeout: 5000 })
      .then(() => true, () => false);
    check(wideAgain && narrowAgain, `undo and redo reach a margin preset (undone: ${wideAgain}, redone: ${narrowAgain}, now ${await margins()})`);

    // What an opened file leaves out is the default, not the previous document's: a bare
    // ODT after Narrow margins and German opens at 2cm and in the browser's language.
    await pickSpellLanguage('doc', 'Deutsch');
    const german = await page.evaluate(() => localStorage.getItem('edentext-doc-language'));
    const bareXml = '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.3"><office:body><office:text><text:p>Bare</text:p></office:text></office:body></office:document-content>';
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'bare.odt', mimeType: 'application/vnd.oasis.opendocument.text',
      buffer: Buffer.from(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(bareXml) })) });
    await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent === 'Bare', null, { timeout: 30_000 });
    const bare = await page.evaluate(() => ({ margins: JSON.parse(localStorage.getItem('edentext-page-margins') ?? '{}'), lang: localStorage.getItem('edentext-doc-language') }));
    check(german === 'de' && Object.values(bare.margins).every((v) => v === 2) && bare.lang !== 'de',
      `a file without page setup or language opens at the defaults (${german} → ${JSON.stringify(bare)})`);

    // What is typed while the file is still being written is not in it: the dot stays.
    await page.evaluate(() => {
      const stored = new Promise((r) => { window.__store = r; });
      const createWritable = async () => { window.__writing = true; return { write: () => stored, close: async () => {} }; };
      const handle = { kind: 'file', name: 'slow.odt', createWritable, getFile: async () => new File([], 'slow.odt'), isSameEntry: async () => false };
      window.showSaveFilePicker = async () => handle;
    });
    await caretTo('end');
    await page.keyboard.press(`${MOD}+s`);
    await page.waitForFunction(() => window.__writing, null, { timeout: 15_000 }).catch(() => {});
    await page.keyboard.type('spaeter');
    await page.evaluate(() => window.__store());
    await page.waitForFunction(() => document.querySelector('.doc-name-input').value === 'slow', null, { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(500); // past the beat the way back to clean takes
    const typedLate = await dot(true);
    await page.keyboard.press(`${MOD}+z`);
    const asWritten = await dot(false);
    check(typedLate && !asWritten, `typing during a save stays unsaved, and undone it is the file again (${typedLate}, ${asWritten})`);

    // And so does the name the file is saved under. The file comes back in first, so the
    // rename is the only thing standing between the document and its clean state.
    await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/04-table.odt'));
    await page.waitForFunction(() => document.querySelector('.tiptap table td')?.textContent.trim(),
      null, { timeout: 30_000 });
    const reopened = await dot(false);
    await page.fill('.doc-name-input', 'Umbenannt');
    const afterRename = await dot(true);
    check(!reopened && afterRename, `a rename marks the document unsaved (${afterRename})`);

    // Without the File System Access API (Brave ships with it off) a save is a download, so
    // the format is settled before the bytes are built: Save As (.docx) hands over a DOCX.
    // An engine without the API from the start asks for the name first, a download being
    // unable to report one; its dialog offers the document's name.
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await page.click('.ribbon-tab-file');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('.ribbon-menu [data-cmd="saveAs"]').click()
        .then(() => page.locator('dialog[open] [data-format="docx"]').click({ timeout: 2_000 }).then(() => page.locator('dialog[open] [data-save]').click({ timeout: 2_000 }))),
    ]);
    const saved = await readFile(await download.path());
    const isDocx = saved[0] === 0x50 && saved[1] === 0x4b && saved.includes('word/document.xml');
    check(isDocx, `Save As (.docx) without a picker downloads a DOCX (${download.suggestedFilename()}, ${saved.length} bytes)`);

    // The whole margin band is the zone's double-click target, and an empty zone's
    // placeholder sits where the first typed character lands — not a line below it.
    await page.keyboard.press('Escape');
    await page.locator('.hf-zone.hf-footer').first().scrollIntoViewIfNeeded();
    const fb = await page.locator('.hf-zone.hf-footer').first().boundingBox();
    await page.mouse.dblclick(fb.x - 40, fb.y + fb.height + 20);
    await page.waitForSelector('.hf-active.hf-footer .tiptap', { timeout: 5000 });
    check(true, 'a double-click below and left of the footer zone still opens it');
    const lineTop = () => page.evaluate(() => document.querySelector('.hf-active .tiptap p').getBoundingClientRect().top);
    const emptyTop = await lineTop();
    await page.keyboard.type('x');
    const typedTop = await lineTop();
    check(Math.abs(emptyTop - typedTop) < 1,
      `the footer placeholder sits on the typed line (${emptyTop.toFixed(1)} → ${typedTop.toFixed(1)})`);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');

    // The header/footer switches live in the ribbon's Insert tab. A ticked "different
    // first page" makes page 1 a second zone, so what is typed there lands beside the
    // running one — and the distance travels to the app's own storage.
    await page.keyboard.press('Escape');
    await page.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
    const hfOptions = page.locator('button.rb', { hasText: 'Options' }).first();
    await hfOptions.click();
    await page.locator('.ribbon-menu .check-row input').first().check();
    const dist = page.locator('.ribbon-menu .num-row input').first();
    await dist.fill('1.8');
    await dist.dispatchEvent('change');
    await hfOptions.click();
    const zone = page.locator('.hf-zone.hf-header').first();
    await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
    await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
    await page.waitForFunction(() => document.activeElement?.closest?.('.hf-active'), null, { timeout: 5000 });
    await page.keyboard.type('Titelseite');
    // A zone opened empty starts on the centre/right stops, so name-tab-tab-number is one
    // line with the number on the right margin. Measured: a pass that read its own advance
    // back off the DOM counted it twice and broke the second tab onto a line of its own.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.type('7');
    await page.waitForTimeout(1500);
    const head = await page.evaluate(() => {
      const p = document.querySelector('.hf-active .tiptap p');
      const r = p.getBoundingClientRect();
      const last = document.createRange();
      last.setStart(p, p.childNodes.length - 1);
      last.setEnd(p, p.childNodes.length);
      const num = last.getBoundingClientRect();
      return { height: r.height, gap: r.right - num.right, stops: p.getAttribute('data-tab-stops') };
    });
    check(head.height < 25 && Math.abs(head.gap) < 4,
      `two tabs in a running head stay on its line, the number on the right margin (height ${head.height.toFixed(1)}px, gap ${head.gap.toFixed(1)}px, stops ${head.stops})`);
    // A zone's frame without an x of its own stands where its wrap puts it in the zone, not
    // where its anchor paragraph's alignment puts the anchor, in the open zone and the shown
    // one; a line break ending a zone's paragraph leaves its empty last line.
    const headLines = () => page.evaluate(() => {
      const p = document.querySelector('.hf-active .tiptap p');
      return Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight));
    });
    const linesBefore = await headLines();
    await page.evaluate(() => {
      const ed = document.querySelector('.hf-active .tiptap').editor;
      const src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>');
      const pic = (wrap) => ({ type: 'image', attrs: { src, width: 40, height: 20, wrap } });
      ed.chain().insertContentAt(ed.state.doc.firstChild.nodeSize - 1, [pic('left'), pic('right'), pic('topBottom'), { type: 'hardBreak' }, { type: 'hardBreak' }]).run();
    });
    await page.waitForTimeout(300);
    const grew = await headLines() - linesBefore;
    await page.evaluate(() => document.querySelector('.hf-active .tiptap').editor.commands.setTextAlign('right'));
    const framesIn = (sel) => page.evaluate((sel) => {
      const dom = Array.from(document.querySelectorAll(sel)).find((d) => !d.closest('.hf-measure'));
      const zone = dom.getBoundingClientRect();
      const at = (wrap) => dom.querySelector(`.image-node[data-wrap="${wrap}"]`)?.getBoundingClientRect();
      const mid = at('topBottom');
      return Math.max(Math.abs(at('left')?.left - zone.left), Math.abs(zone.right - at('right')?.right), Math.abs(mid?.left + mid?.right - zone.left - zone.right) / 2);
    }, sel);
    await page.waitForTimeout(600);
    const openOff = await framesIn('.hf-active .tiptap');
    await page.locator('.hf-bar-done').click();
    await page.waitForTimeout(1000);
    const shownOff = await framesIn('.hf-zone.hf-header .tiptap');
    check(openOff < 2 && shownOff < 2 && grew === 2,
      `in a right-aligned running head a left, right and band frame stand at the zone's edges and middle (open ${openOff?.toFixed(1)}px, shown ${shownOff?.toFixed(1)}px off), two closing line breaks add ${grew} lines`);
    await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
    await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
    await page.evaluate(() => {
      const ed = document.querySelector('.hf-active .tiptap').editor;
      const end = ed.state.doc.firstChild.nodeSize - 1;
      ed.chain().deleteRange({ from: end - 5, to: end }).unsetTextAlign().run();
    });
    await page.locator('.hf-bar-done').click();
    const hf = await page.evaluate(() => ({
      first: localStorage.getItem('edentext-hf-different-first'),
      running: localStorage.getItem('edentext-header'),
      firstPage: localStorage.getItem('edentext-header-first') ?? '',
      dist: localStorage.getItem('edentext-hf-distances') ?? '',
    }));
    check(hf.first === 'true' && !hf.running && hf.firstPage.includes('Titelseite') && /"header":1.8/.test(hf.dist),
      `the ribbon's header/footer switches reach the document (first page: ${hf.first}, running zone: ${hf.running}, distances: ${hf.dist})`);

    // One history for body and zones: undo takes back the body's typing, then the header's.
    const firstHead = () => page.evaluate(() => localStorage.getItem('edentext-header-first') ?? '');
    const headDone = await firstHead();
    await caretTo('end');
    await page.keyboard.type('Rumpf');
    await page.waitForTimeout(600);
    await page.keyboard.press(`${MOD}+z`);
    const bodyBack = await page.evaluate(() => !document.querySelector('.tiptap').textContent.includes('Rumpf'));
    await page.keyboard.press(`${MOD}+z`);
    const headUndone = await page.waitForFunction((h) => (localStorage.getItem('edentext-header-first') ?? '') !== h, headDone, { timeout: 5000 })
      .then(() => true, () => false);
    await page.keyboard.press(`${MOD}+Shift+z`);
    const headRedone = await page.waitForFunction((h) => (localStorage.getItem('edentext-header-first') ?? '') === h, headDone, { timeout: 5000 })
      .then(() => true, () => false);
    check(bodyBack && headUndone && headRedone,
      `undo reaches the header after the body's typing (body undone: ${bodyBack}, header undone: ${headUndone}, redone: ${headRedone}, now ${(await firstHead()).slice(0, 60)})`);

    // A style rename retags its paragraphs in the same step, so one undo takes back both.
    const styled = () => page.evaluate(() => {
      const names = new Set();
      document.querySelector('.tiptap').editor.state.doc.descendants((n) => { if (n.attrs.styleName) names.add(n.attrs.styleName); });
      const sheet = localStorage.getItem('edentext-styles') ?? '';
      return { doc: [...names], sheet: sheet.includes('"Umbenannt"') };
    });
    await caretTo('end');
    await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await page.locator('.gallery-more').first().click();
    await page.locator('.rb-menu-foot', { hasText: 'Manage styles' }).click();
    await page.locator('dialog.styles button', { hasText: 'New from selection' }).click();
    const created = await page.evaluate(() => document.querySelector('.tiptap').editor.state.selection.$from.parent.attrs.styleName);
    await page.locator('dialog.styles .entry.active').dblclick();
    await page.locator('dialog.styles input.rename').fill('Umbenannt');
    await page.keyboard.press('Enter');
    const renamed = await styled();
    await page.keyboard.press('Escape');
    await caretTo('end');
    await page.waitForTimeout(600);
    await page.keyboard.press(`${MOD}+z`);
    await page.waitForTimeout(300);
    const unrenamed = await styled();
    await page.keyboard.press(`${MOD}+Shift+z`);
    await page.waitForTimeout(300);
    const rerenamed = await styled();
    check(renamed.doc.includes('Umbenannt') && renamed.sheet
      && unrenamed.doc.includes(created) && !unrenamed.doc.includes('Umbenannt') && !unrenamed.sheet
      && rerenamed.doc.includes('Umbenannt') && rerenamed.sheet,
      `one undo takes back a style rename with its paragraphs (created ${created}, renamed ${JSON.stringify(renamed)}, undone ${JSON.stringify(unrenamed)}, redone ${JSON.stringify(rerenamed)})`);
    // Past the autosave's debounce: a save still pending is flushed on the reload below.
    await page.waitForTimeout(1200);

    // Typing latency in a long document. A keystroke at the top moves every page break
    // below it, so this is where a whole-document pass costs the most: blocked main-thread
    // time per keystroke in a burst, then the pass that follows the burst.
    const LOREM = 'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua'.split(' ');
    const long = { type: 'doc', content: [] };
    for (let i = 0; i < 1600; i++) {
      let s = '';
      for (let k = i; s.length < 300; k++) s += LOREM[k % LOREM.length] + ' ';
      long.content.push({ type: 'paragraph', content: [{ type: 'text', text: s.trim() }] });
    }
    await storeDoc(long);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const longPages = await pageCount();
    // How long the page holds the thread: a zero timeout resolves once it is free again.
    const blocked = async () => {
      const t = performance.now();
      await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
      return performance.now() - t;
    };
    await caretTo(1);
    const keys = [];
    for (const ch of 'The quick brown fox jumps') {
      const t = performance.now();
      await page.keyboard.type(ch);
      await blocked();
      keys.push(performance.now() - t);
    }
    // A split always moves the blocks below, so the pause after it holds a whole-document
    // pass: what a layout costs, recorded for the day it goes incremental.
    await page.keyboard.press('Enter');
    let pass = 0;
    for (const until = Date.now() + 4000; Date.now() < until;) pass = Math.max(pass, await blocked());
    keys.sort((a, b) => a - b);
    const keyMedian = Math.round(keys[keys.length >> 1]);
    const keyP90 = Math.round(keys[Math.floor(keys.length * 0.9)]);
    const keyMax = Math.round(keys[keys.length - 1]);
    // Typing feels fluid under ~100 ms a key, but the three engines are that far apart on this
    // document (Gecko ~20, Blink ~40, WebKit ~55 on a laptop) and a CI runner is about twice a
    // laptop, so each gets double what CI measures — a regression here is a multiple, not a few %.
    const BUDGET = { chromium: 160, firefox: 120, webkit: 240 }[process.env.BROWSER ?? 'chromium'] ?? 240;
    // The budget is the 90th percentile, not the worst key: the first stroke of a burst warms
    // caches and a shared runner stalls once in a while, neither of which the typist feels.
    check(longPages > 100 && keyMedian < BUDGET && keyP90 < BUDGET * 1.5,
      `typing at the top of a ${longPages}-page document: ${keyMedian} ms per keystroke (p90 ${keyP90}, max ${keyMax}, budget ${BUDGET}), ${Math.round(pass)} ms pass after a split`);
    // A letter typed and taken back leaves every block as tall as it was, so no pass moves
    // anything (one that does ends in a pm-pagecount event): the spell checker re-reads the
    // edited paragraph only, and the pass checking the layout a while later finds it as it
    // stands. That one pass is all the pause costs: a key's budget on a laptop, and on a runner
    // what its own pass after the split took (Firefox on CI: 197 ms the pass, 244 ms the pause).
    // A slow runner is still settling the split past the window above; its tail is not the letter's.
    await settle(page, true);
    await page.evaluate(() => {
      window.__passes = 0;
      document.querySelector('.tiptap').addEventListener('pm-pagecount', () => { window.__passes++; });
    });
    await page.keyboard.type('x');
    await blocked();
    await page.keyboard.press('Backspace');
    let idle = 0;
    for (const until = Date.now() + 2500; Date.now() < until;) idle = Math.max(idle, await blocked());
    const passes = await page.evaluate(() => window.__passes);
    check(passes === 0 && idle < Math.max(BUDGET, 2 * pass),
      `a letter typed and taken back moves nothing and its pause is free (${passes} passes, ${Math.round(idle)} ms blocked at most)`);

    // A pass that lands the layout the last one did announces nothing: every reader of the
    // event re-reads the whole document from it — the index its page numbers, the header
    // band its geometry — and a redundant round would set them all going again.
    await page.evaluate(() => {
      window.__passes = 0;
      const editor = document.querySelector('.tiptap').editor;
      editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false).setMeta('forcePageBreakRecalc', true));
    });
    for (const until = Date.now() + 1500; Date.now() < until;) await blocked();
    const quiet = await page.evaluate(() => window.__passes);
    check(quiet === 0, `a recalc that finds the same layout announces no page count (${quiet} events)`);

    // The block after a band that leaves a side open clears it; after full-width bands only
    // ('open') or a page-anchored frame it does not. Keyed on an attribute image.ts writes.
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
    const frame = (attrs) => ({ type: 'image', attrs: { src: PNG, width: 120, height: 60, ...attrs } });
    const block = (...content) => ({ type: 'paragraph', content });
    const words = (t) => ({ type: 'text', text: t });
    // Out of the autosave, as a reload builds it: the anchored frame is placed while the
    // view is still being built.
    await storeDoc({ type: 'doc', content: [
      block(words('above')), block(words('with '), frame({ wrap: 'topBottom' })), block(words('below')),
      block(frame({ wrap: 'topBottom', anchorPage: 1 })), block(words('after anchored')),
      block(frame({ wrap: 'topBottom' })), block(frame({ wrap: 'topBottom' })), block(words('after two')),
      block(frame({ wrap: 'topBottom', wrapAlign: 'left' })), block(words('after a side band')),
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const bands = await page.evaluate(() => Array.from(document.querySelectorAll('.tiptap-host .tiptap > p'),
      (p) => `${p.getAttribute('data-wrap-band') ?? '-'}/${getComputedStyle(p).clear}`).join(' '));
    check(bands === '-/none open/none -/none anchored/none -/none open/none open/none -/none true/none -/both',
      `loaded from the autosave, the block after a side-open band clears it, after a full-width or anchored one it does not (${bands})`);

    // Fitted text (fitText.ts) settles, and each group's text ends at its width, on one line:
    // spaced out, or drawn narrower without growing its line where the text is wider; in a
    // text box, a header and across fonts; a cell too narrow clips it; a recalc keeps it.
    const fit = (t, pt, id, more = {}) => ({ type: 'text', text: t, marks: [{ type: 'textStyle', attrs: { fitTextWidth: pt, fitTextId: id, ...more } }] });
    // An earlier block leaves a first-page header that would hide the running one on page 1.
    await page.evaluate((h) => { localStorage.setItem('edentext-header', JSON.stringify(h)); localStorage.removeItem('edentext-hf-different-first'); localStorage.removeItem('edentext-header-first'); },
      { type: 'doc', content: [block(words('Head '), fit('Header', 90, 7))] });
    await storeDoc({ type: 'doc', content: [
      block(words('Before '), fit('Name', 72.3, 1), words(' after')), block(fit('Squeezed together', 50, 2)),
      block(words('Anchor '), { type: 'textBox', attrs: { width: 210, height: 63, wrap: 'right' }, content: [block(fit('Boxed', 85, 4))] }),
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colwidth: [100] }, content: [block(fit('In a narrow cell', 140, 5)),
        block(fit('Mixed ', 110, 3, { fontFamily: 'Liberation Mono' }), fit('fonts in one', 110, 3, { fontSize: '16pt' }))] },
        { type: 'tableCell', content: [block(words('x'))] }] }] },
      block(words('plain line')),
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true, 60_000);
    const fitted = () => page.evaluate(() => {
      const out = [];
      const tips = [...document.querySelectorAll('.tiptap')].filter((t) => !t.closest('.hf-measure'));
      const seen = new Set();
      for (const tip of tips) {
        const scale = tip.getBoundingClientRect().width / tip.offsetWidth;
        const groups = new Map();
        for (const s of tip.querySelectorAll('[data-fit-id]')) {
          if (seen.has(s.dataset.fitId) && !groups.has(s.dataset.fitId)) continue;
          const g = groups.get(s.dataset.fitId) ?? { want: (+s.dataset.fitWidth * 96) / 72, got: 0, top: -Infinity, bottom: Infinity, how: '', clip: '' };
          const r = document.createRange();
          const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
          for (let t = w.nextNode(); t; t = w.nextNode()) {
            r.selectNodeContents(t);
            for (const b of r.getClientRects()) { g.got += b.width / scale; g.top = Math.max(g.top, b.top); g.bottom = Math.min(g.bottom, b.bottom); }
          }
          const f = s.querySelector('.fit-text');
          // The last letter's spacing is taken back by a margin, so it does not count.
          const last = [...s.querySelectorAll('[style*="margin-right"]')].pop();
          if (last) g.got += parseFloat(last.style.marginRight);
          g.how = f?.classList.contains('fit-scale') ? 'scaled' : f?.style.letterSpacing ? 'spaced' : g.how || 'none';
          g.clip = getComputedStyle(s.closest('td') ?? s).overflowX;
          groups.set(s.dataset.fitId, g);
        }
        for (const [id, g] of groups) {
          seen.add(id);
          // On one line, every piece overlaps every other one vertically.
          out.push(`${id}:${Math.abs(g.got - g.want) < 1.5 ? 'ok' : `${g.got.toFixed(1)}/${g.want.toFixed(1)}`}:${g.how}:${g.top < g.bottom ? 'one line' : 'wraps'}${g.clip === 'clip' ? ':clipped' : ''}`);
        }
      }
      return out.sort();
    });
    const fitOnce = await fitted();
    check(fitOnce.length === 6 && fitOnce.every((g) => /^\d:ok:\w+:one line/.test(g))
      && /^1:ok:spaced/.test(fitOnce[0]) && /^2:ok:scaled/.test(fitOnce[1]) && /^3:ok:scaled:.*:clipped$/.test(fitOnce[2]) && /^5:.*:clipped$/.test(fitOnce[4]) && /^7:ok/.test(fitOnce[5]),
    `fitted text ends at its width on one line, spaced or scaled, a narrow cell clipping it (${fitOnce.join(' ')})`);
    const lineHeights = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > p')]
      .filter((p) => /Squeezed|plain line/.test(p.textContent)).map((p) => Math.round(p.getBoundingClientRect().height)));
    check(lineHeights.length === 2 && lineHeights[0] === lineHeights[1], `text fitted narrower keeps its line's height (${lineHeights.join(' / ')})`);
    await page.evaluate(() => { const v = document.querySelector('.tiptap').editor.view; v.dispatch(v.state.tr.setMeta('forcePageBreakRecalc', true)); });
    await settle(page, true, 60_000);
    const fitAgain = await fitted();
    check(fitAgain.join(' ') === fitOnce.join(' '), `a recalc keeps fitted text as it was (${fitAgain.join(' ')})`);
    await page.evaluate(() => localStorage.removeItem('edentext-header'));

    // Wider than its line, a group starts a line of its own at the margin and runs past it, the
    // text after it starting the next one; a hard break in a group fits each part to the full
    // width (Word for Mac, probed). Per paragraph: each line's first glyph, x from the margin.
    const fitBr = { type: 'hardBreak', marks: [{ type: 'textStyle', attrs: { fitTextWidth: 283.45, fitTextId: 9 } }] };
    await storeDoc({ type: 'doc', content: [block(words('Vor '), fit('Gedehnter Text', 708.65, 8), words(' nach dem Lauf, weiter im Absatz.')),
      block(words('Vor '), fit('Erste', 283.45, 9), fitBr, fit('Zweite', 283.45, 9), words(' nach.'))] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true, 60_000);
    const overLines = await page.evaluate(() => {
      const tip = document.querySelector('.tiptap-host .tiptap');
      const scale = tip.getBoundingClientRect().width / tip.offsetWidth;
      return [...tip.querySelectorAll(':scope > p')].map((p) => {
        const left = p.getBoundingClientRect().left + parseFloat(getComputedStyle(p).paddingLeft) * scale;
        const r = document.createRange();
        const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        const lines = [];
        for (let t = w.nextNode(); t; t = w.nextNode()) {
          // A fitted node's width is measured whole per line: WebKit rounds each glyph's box up.
          const spaced = t.parentElement.closest('[data-fit-id]') && t.parentElement.closest('[style*="margin-right"]');
          const runs = new Map();
          for (let i = 0; i < t.length; i++) {
            r.setStart(t, i); r.setEnd(t, i + 1);
            const b = r.getClientRects()[0];
            if (!b) continue;
            let line = lines.find((l) => Math.abs(l.top - b.top) < 4);
            if (!line) lines.push(line = { top: b.top, text: '', x: Math.round((b.left - left) / scale), fit: 0 });
            line.text += t.data[i];
            if (t.parentElement.closest('[data-fit-id]')) runs.set(line, [runs.get(line)?.[0] ?? i, i + 1]);
          }
          for (const [line, [from, to]] of runs) {
            r.setStart(t, from); r.setEnd(t, to);
            for (const b of r.getClientRects()) line.fit += b.width / scale;
            if (spaced && to === t.length) line.fit += parseFloat(spaced.style.marginRight);
          }
        }
        return lines.map((l) => `${l.text}@${l.x}${l.fit ? `/${Math.round((l.fit * 72) / 96)}pt` : ''}`).join(' | ');
      });
    });
    check(overLines.length === 2 && overLines[0] === 'Vor @0 | Gedehnter Text @0/709pt | nach dem Lauf, weiter im Absatz.@0'
      && /^Vor Erste@0\/28[34]pt \| Zweite nach\.@0\/28[34]pt$/.test(overLines[1]),
    `fitted text wider than its line takes one of its own, a hard break fits each part (${overLines.join(' || ')})`);

    // Character width (textScale) is horizontal only: a scaled run, narrower or wider, mixed
    // with plain text, in another size, under fixed spacing, wrapping over lines or in a cell,
    // keeps the line height the same text has unscaled. Each pair is [unscaled, scaled].
    const scaled = (t, s, more = {}) => ({ type: 'text', text: t, marks: [{ type: 'textStyle', attrs: { ...(s ? { textScale: s } : {}), ...more } }] });
    const longRun = 'wrapping over several lines '.repeat(30);
    const pairs = [
      [block(words('x '), scaled('one', 0)), block(words('x '), scaled('one', 50))],
      [block(words('x '), scaled('one', 0)), block(words('x '), scaled('one', 33), words(' y '), scaled('two', 200))],
      [block(words('x '), scaled('one', 0, { fontSize: '20pt' })), block(words('x '), scaled('one', 50, { fontSize: '20pt' }))],
      [{ type: 'paragraph', attrs: { lineHeight: '10pt' }, content: [words('x '), scaled('one', 0)] }, { type: 'paragraph', attrs: { lineHeight: '10pt' }, content: [words('x '), scaled('one', 60)] }],
      [{ type: 'paragraph', attrs: { lineHeight: '1.5' }, content: [scaled('x', 0)] }, { type: 'paragraph', attrs: { lineHeight: '1.5' }, content: [scaled(longRun, 50)] }],
    ];
    // Two lines in one sets its half-size pieces in the line's height too.
    pairs.push([block(words('x '), scaled('one', 0)), block(words('x '), scaled('one', 0, { textCombine: 'round' }))]);
    const cellOf = (b) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [b] }] }] });
    pairs.push([cellOf(block(words('cell'))), cellOf(block(words('cell '), scaled('scaled', 70)))]);
    await page.evaluate((h) => localStorage.setItem('edentext-header', JSON.stringify(h)), { type: 'doc', content: [block(words('Head')), block(words('Head '), scaled('scaled', 50))] });
    await storeDoc({ type: 'doc', content: [...pairs.flat(), block(words('end'))] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true, 60_000);
    const scaledHeights = await page.evaluate(() => {
      const host = document.querySelector('.tiptap-host .tiptap');
      // Per line, so a scaled run wrapping over several lines compares with one plain line.
      const h = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const bottoms = [...r.getClientRects()].filter((b) => b.height > 1).map((b) => b.bottom).sort((a, b) => a - b);
        const lines = bottoms.filter((b, i) => i === 0 || b - bottoms[i - 1] > 12).length;
        return Math.round((el.getBoundingClientRect().height / Math.max(1, lines)) * 100) / 100;
      };
      const blocks = [...host.children].filter((el) => el.matches('p, .tableWrapper, table')).slice(0, 14).map(h);
      const zone = [...document.querySelectorAll('.hf-layer .hf-zone')].find((z) => z.querySelectorAll('p').length >= 2);
      const head = zone ? [...zone.querySelectorAll('p')].slice(0, 2).map(h) : [];
      return [...blocks, ...head];
    });
    const unequal = [];
    for (let i = 0; i + 1 < scaledHeights.length; i += 2) if (Math.abs(scaledHeights[i] - scaledHeights[i + 1]) > 0.05) unequal.push(`${scaledHeights[i]}/${scaledHeights[i + 1]}`);
    check(scaledHeights.length === 16 && !unequal.length, `a run scaled in width or two lines in one keeps its line's height (${unequal.join(' ') || scaledHeights.join(' ')})`);
    await page.evaluate(() => localStorage.removeItem('edentext-header'));

    // A proportional spacing adds or takes its share of the natural line (12pt Liberation Serif,
    // 276tw) truncated towards zero, so below single a line is never shorter than the product;
    // a fixed spacing stays fixed with a larger run in it. Expected line heights in twips.
    const pitched = (lineHeight, ...content) => ({ type: 'paragraph', attrs: { lineHeight }, content });
    const bigRun = { type: 'text', text: 'big', marks: [{ type: 'textStyle', attrs: { fontSize: '20pt' } }] };
    const pitchCases = [['0.85', 235], ['0.7', 194], ['0.5', 138], ['1.15', 317], ['10pt', 200]];
    await storeDoc({ type: 'doc', content: [...pitchCases.map(([lh]) => pitched(lh, words('line '.repeat(80)))), pitched('10pt', words('x '), bigRun), block(words('end'))] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true, 60_000);
    // px × 15 = twips; the last block is one line, its runs' boxes ending at two heights.
    const pitches = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > p')].slice(0, 6).map((p, i) => {
      const r = document.createRange();
      r.selectNodeContents(p);
      const lines = i === 5 ? 1 : new Set([...r.getClientRects()].filter((b) => b.height > 1).map((b) => Math.round(b.bottom))).size;
      return Math.round((p.getBoundingClientRect().height * 15) / lines * 10) / 10;
    }));
    const offPitch = pitchCases.map(([lh, tw], i) => (Math.abs(pitches[i] - tw) > 0.5 ? `${lh}: ${pitches[i]}tw, not ${tw}` : '')).filter(Boolean);
    if (Math.abs(pitches[5] - 200) > 0.5) offPitch.push(`10pt with a 20pt run: ${pitches[5]}tw`);
    check(!offPitch.length, `a line spacing sets the line in LibreOffice's twips, a fixed one whatever its runs (${offPitch.join('; ') || pitches.join(' ')})`);

    // A rotated run (eastAsianLayout.ts) reads bottom to top. In the Word layout it is centred
    // on its line and a compressed one keeps its length; otherwise it stands on the line and a
    // compressed one is squeezed into one em.
    const rot = (t, more = {}) => ({ type: 'text', text: t, marks: [{ type: 'textStyle', attrs: { textRotation: 90, ...more } }] });
    for (const model of ['max', 'add']) {
      await page.evaluate((m) => { localStorage.setItem('edentext-spacing-model', m); localStorage.removeItem('edentext-rules-outside'); }, model);
      await storeDoc({ type: 'doc', content: [block(words('Mid '), rot('ABCdef'), words(' end')), block(words('Fit '), rot('ABCdef', { textRotationFit: true }), words(' end'))] });
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap', { timeout: 15_000 });
      await settle(page, true);
      const [plain, fitRot] = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap .ea-rot')].map((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const b = r.getBoundingClientRect();
        r.selectNodeContents(el.closest('p').firstChild);
        const t = r.getBoundingClientRect();
        return { mid: (b.top + b.bottom) / 2 - (t.top + t.bottom) / 2, h: b.height, below: b.bottom - t.bottom, em: parseFloat(getComputedStyle(el).fontSize) };
      }));
      const ok = model === 'max'
        ? Math.abs(plain?.mid) < 3 && Math.abs(fitRot?.h - plain?.h) < 1
        : plain?.below < 1 && fitRot?.h < fitRot?.em * 1.2;
      check(ok, `a rotated run ${model === 'max' ? 'is centred and a compressed one keeps its length in the Word layout' : 'stands on its line and a compressed one takes one em'} (${JSON.stringify([plain, fitRot].map((v) => v && Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Math.round(x)]))))})`);
    }
    // Emphasis marks grow a line by their word processor's share of the font size (emphasisMarks.ts),
    // on the marks' side, a proportional spacing scaling it, a fixed line not; the engine's own
    // text-emphasis grew it by up to 6.9pt. The marks are drawn by the spans, in a cell too.
    const emph = (e, lineHeight = null, t = 'Zeile') => ({ type: 'paragraph', attrs: { lineHeight }, content: [1, 2, 3].flatMap((i) => [
      ...(i > 1 ? [{ type: 'hardBreak' }] : []), { type: 'text', text: `${t} ${i}`, marks: e ? [{ type: 'textStyle', attrs: { emphasis: e } }] : [] }]) });
    const emphCell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [emph('dot above')] }] }] };
    const mark = (t, e) => ({ type: 'text', text: t, marks: [{ type: 'textStyle', attrs: { emphasis: e } }] });
    const emphMixed = { type: 'paragraph', content: [1, 2, 3].flatMap((i) => [...(i > 1 ? [{ type: 'hardBreak' }] : []), mark(`Zeile ${i} `, 'dot above'), mark('unten', 'dot below')]) };
    for (const model of ['max', 'add']) {
      await page.evaluate((m) => { localStorage.setItem('edentext-spacing-model', m); localStorage.removeItem('edentext-rules-outside'); }, model);
      await storeDoc({ type: 'doc', content: [emph(null), emph('dot above'), emph('dot below'), emph(null, '1.5'), emph('circle above', '1.5'), emph(null, '10pt'), emph('dot above', '10pt'), emphCell, emphMixed, block(words('end'))] });
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap', { timeout: 15_000 });
      await settle(page, true);
      const em = await page.evaluate(() => {
        const ps = [...document.querySelectorAll('.tiptap-host .tiptap p')].slice(0, 9);
        const tw = ps.map((p) => Math.round((p.getBoundingClientRect().height * 15) / 3 * 10) / 10);
        const span = ps[1].querySelector('.em-ch');
        const marks = ps.map((p) => p.querySelectorAll('.em-ch').length);
        const top = (p) => { const r = document.createRange(); r.selectNodeContents(p.querySelector('.em-ch')?.firstChild ?? p.querySelector('span') ?? p); return Math.round((r.getClientRects()[0].top - p.getBoundingClientRect().top) * 15); };
        return { tw, marks, drawn: span ? getComputedStyle(span).backgroundImage : 'none', native: span ? getComputedStyle(span).textEmphasisStyle : '', above: top(ps[1]) - top(ps[0]), below: top(ps[2]) - top(ps[0]) };
      });
      // Word: 3.24pt above and 0.24pt below marks above, 3.48pt below marks under; LibreOffice 3.3pt on their side.
      const [up, overDown, under] = (model === 'max' ? [0.27, 0.02, 0.29] : [0.275, 0, 0.275]).map((f) => f * 240);
      const grow = up + overDown;
      const [plain, over, below, plain15, over15, fixed, fixedEm, cell, mixed] = em.tw;
      const off = [[over, plain + grow], [below, plain + under], [over15, plain15 + 1.5 * grow], [fixedEm, fixed], [cell, plain + grow], [mixed, plain + up + under]]
        .map(([got, want], i) => (Math.abs(got - want) > 1.5 ? `case ${i}: ${got}tw, not ${Math.round(want * 10) / 10}` : '')).filter(Boolean);
      check(!off.length && Math.abs(em.above - up) < 3 && Math.abs(em.below) < 3,
        `emphasis marks grow a ${model === 'max' ? 'Word' : 'LibreOffice'} line by their share, on their side (${off.join('; ') || em.tw.join(' ')}; text ${em.above}/${em.below}tw down)`);
      check(em.marks.every((n, i) => (i === 0 || i === 3 || i === 5 ? n === 0 : n === (i === 8 ? 33 : 18))) && em.drawn.includes('radial-gradient') && em.native === 'none',
        `emphasis marks are drawn by a span per character, not by the engine (${em.marks.join(' ')}, ${em.drawn}, native ${em.native})`);
      // The vector print draws the same spans, in the same spacing model, so its lines are the editor's.
      await page.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (html) => { window.__printHtml = html; }; });
      await page.click('.ribbon-tab-file'); await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
      await page.check('dialog[open] input[name="pdf-kind"][value="vector"]'); await page.click('dialog[open] [data-pdf-export-go]');
      await page.waitForFunction(() => window.__printHtml, null, { timeout: 60_000 });
      const printPage = await browser.newPage();
      await printPage.goto(`http://localhost:${PORT}/licenses.txt`);
      await printPage.evaluate((h) => { document.open(); document.write(h); document.close(); }, await page.evaluate(() => window.__printHtml));
      await printPage.evaluate(() => document.fonts.ready);
      const printTw = await printPage.evaluate(() => [...document.querySelectorAll('.tiptap p')].slice(0, 9).map((p) => Math.round((p.getBoundingClientRect().height * 15) / 3 * 10) / 10));
      await printPage.close();
      await page.evaluate(() => { delete window.__edentextPrintSink; });
      check(printTw.every((h, i) => Math.abs(h - em.tw[i]) < 1.5), `the vector print gives emphasised lines the editor's height (${printTw.join(' ')})`);
    }
    await page.evaluate(() => localStorage.removeItem('edentext-spacing-model'));

    // Another client's lines (y-sync's meta) added above a flowing break and taken back: the
    // layout of two passes before returns, and is placed again rather than taken for a ping-pong.
    await storeDoc({ type: 'doc', content: Array.from({ length: 70 }, (_, i) => block(words(`line ${i + 1}`))) });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const spacers = () => page.evaluate(() => [...document.querySelectorAll('.tiptap [data-page-break-spacer]')]
      .map((s) => `${Math.round(s.offsetTop)}+${Math.round(s.offsetHeight)}`).join());
    const remote = (add) => page.evaluate(([add, n]) => {
      const ed = document.querySelector('.tiptap').editor;
      const tr = ed.state.tr;
      if (add) tr.insert(0, Array.from({ length: n }, () => ed.schema.nodes.paragraph.create(null, ed.schema.text('added'))));
      else tr.delete(0, tr.doc.child(0).nodeSize * n);
      ed.view.dispatch(tr.setMeta('addToHistory', false).setMeta('y-sync$', { isChangeOrigin: true }));
    }, [add, 10]);
    const remoteBefore = await spacers();
    await remote(true);
    await page.waitForTimeout(1600);
    const moved = await spacers();
    await remote(false);
    await page.waitForTimeout(1600);
    const back = await spacers();
    check(remoteBefore !== '' && back === remoteBefore,
      `another client's lines move a page break and back (${remoteBefore} → ${moved} → ${back})`);

    // Two layouts that imply each other (here a style lifting the block after a spacer, as a
    // float's overhang can): which one stands, and the page count, must not depend on which
    // came first, so a recalc started from either lands the same — the one with more pages.
    const firstOnPage2 = await page.evaluate(() => {
      const ps = [...document.querySelectorAll('.tiptap-host .tiptap > p')];
      const spacer = [...document.querySelectorAll('.tiptap-host .tiptap > [data-page-break-spacer]')].find((s) => s.offsetHeight > 100);
      return ps.indexOf(spacer?.nextElementSibling);
    });
    await storeDoc({ type: 'doc', content: Array.from({ length: firstOnPage2 + 1 }, (_, i) => block(words(`line ${i + 1}`))) });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    await page.addStyleTag({ content: '.paper .tiptap > div[data-page-break-spacer] + p { margin-top: -40px }' });
    const pingPong = [];
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => {
        const ed = document.querySelector('.tiptap').editor;
        ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false).setMeta('forcePageBreakRecalc', true));
      });
      await settle(page, true);
      pingPong.push(`${await spacers() || 'none'} ${await pageCount()}p`);
    }
    check(firstOnPage2 > 0 && pingPong.every((l) => l === pingPong[0]) && /\+.* 2p$/.test(pingPong[0]),
      `a ping-pong of two layouts settles on the same one from either (${pingPong.join(' → ')})`);
    await page.evaluate(() => document.querySelectorAll('style').forEach((s) => { if (s.textContent.includes('margin-top: -40px')) s.remove(); }));

    // A borderless table split inside its cell, its pages centred beside a landscape section
    // — under a footer taller than the bottom margin, under none, and above a footnote: the
    // mask draws no edge lines, its gap stripe sits on the sheets' gap, neither reaches past
    // the table's pages, no line of the cell lies under it and the note stays visible below
    // its top. The document's own 2cm margins: the band once took a default reach of its own.
    const cellLines = Array.from({ length: 70 }, (_, i) => block(words(`cell line ${i + 1}`)));
    const tallFooter = { type: 'doc', content: Array.from({ length: 6 }, (_, i) => block(words(`footer ${i + 1}`))) };
    for (const [label, footer, note] of [['a tall footer', tallFooter, false], ['no footer', null, false], ['a footnote', null, true]]) {
      await page.evaluate(([d, f]) => {
        localStorage.setItem('edentext-doc', JSON.stringify(d));
        if (f) localStorage.setItem('edentext-footer', JSON.stringify(f));
        else localStorage.removeItem('edentext-footer');
        localStorage.setItem('edentext-hf-sections', JSON.stringify([{ orientation: 'landscape' }]));
        localStorage.setItem('edentext-page-margins', JSON.stringify({ top: 2, bottom: 2, left: 2, right: 2 }));
      }, [{ type: 'doc', content: [
        ...(note ? [block(words('noted'), { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote' } })] : []),
        { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell',
          attrs: { borderTop: 'none', borderRight: 'none', borderBottom: 'none', borderLeft: 'none' }, content: cellLines }] }] },
        { type: 'paragraph', attrs: { breakBefore: 'page', sectionBreak: true }, content: [words('landscape')] },
        ...(note ? [{ type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote' }, content: [words('the note')] }] }] : []),
      ] }, footer]);
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap', { timeout: 15_000 });
      await settle(page, true);
      const mask = await page.evaluate(() => {
        document.querySelector('.table-break-band')?.scrollIntoView({ block: 'center' });
        const stripe = document.querySelector('.page-gap-stripe');
        const sheets = Array.from(document.querySelectorAll('.page-sheet'), (s) => s.getBoundingClientRect());
        const top = stripe ? stripe.getBoundingClientRect().top + 1 : NaN;
        const page = sheets[0];
        const outside = [stripe, ...document.querySelectorAll('.table-break-band')].filter((e) => e).map((e) => e.getBoundingClientRect())
          .reduce((m, r) => Math.max(m, page.left - r.left, r.right - page.right), 0);
        const band = document.querySelector('.table-break-band')?.getBoundingClientRect();
        // Within a pixel: block tops and spacers are whole pixels, a page's content top is not.
        const under = (sel) => Array.from(document.querySelectorAll(sel), (p) => p.getBoundingClientRect())
          .filter((r) => band && r.bottom > band.top + 1 && r.top < band.bottom - 1).length;
        // A note inside the table's frame, or painted over by the mask, is the table not closing
        // above it. The overlay takes no pointer events, which a hit test would look through.
        const layer = document.querySelector('.band-layer');
        if (layer) layer.style.pointerEvents = 'auto';
        const enclosed = Array.from(document.querySelectorAll('.tiptap-host .note'), (n) => n.getBoundingClientRect())
          .filter((r) => band && (r.top < band.top - 0.5 || !document.elementFromPoint(r.left + 20, r.top + r.height / 2)?.closest('.note'))).length;
        if (layer) layer.style.pointerEvents = '';
        return { lines: document.querySelectorAll('.table-break-band.lines').length, outside, hidden: under('.tiptap-host .tiptap td p'),
          enclosed, off: Math.min(...sheets.map((r) => Math.abs(r.bottom - top))) };
      });
      check(mask.lines === 0 && mask.off <= 1 && mask.outside <= 1 && mask.hidden === 0 && mask.enclosed === 0,
        `with ${label}, a borderless table's page-break mask draws no lines and its gap on the sheets', within its pages, over no text and under no note (${mask.lines} lines, ${mask.off.toFixed(1)}px off, ${mask.outside.toFixed(1)}px outside, ${mask.hidden} lines under it, ${mask.enclosed} notes enclosed or hidden)`);
    }

    // A footnote anchored in a table cell goes to its anchor's page, and every note ends above
    // that page's footer, one below the other.
    const NOTE_IDS = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'];
    await page.evaluate(([d, f]) => {
      localStorage.setItem('edentext-doc', JSON.stringify(d));
      localStorage.setItem('edentext-footer', JSON.stringify(f));
      localStorage.removeItem('edentext-hf-sections');
    }, [{ type: 'doc', content: [
      ...Array.from({ length: 30 }, (_, i) => block(words(`filler ${i}`))),
      block(words('body anchor'), { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote' } }),
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell',
        content: [block(words('cell anchor'), { type: 'noteRef', attrs: { id: 'n2', kind: 'footnote' } })] }] }] },
      ...Array.from({ length: 40 }, (_, i) => block(words(`more ${i}`))),
      // Anchors in the first line after a manual page or column break, in a heading, a
      // list item, a column and a table, each a page (or column) on from the text before.
      { type: 'heading', attrs: { level: 1, breakBefore: 'page' }, content: [words('broken heading'), { type: 'noteRef', attrs: { id: 'n3', kind: 'footnote' } }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ ...block(words('broken item'), { type: 'noteRef', attrs: { id: 'n4', kind: 'footnote' } }), attrs: { breakBefore: 'page' } }] }] },
      { type: 'columns', attrs: { count: 2 }, content: [block(words('left')), { ...block(words('column'), { type: 'noteRef', attrs: { id: 'n5', kind: 'footnote' } }), attrs: { breakBefore: 'column' } }] },
      { ...block(words('broken para')), attrs: { breakBefore: 'page' } },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell',
        content: [block(words('cell after break'), { type: 'noteRef', attrs: { id: 'n6', kind: 'footnote' } })] }] }] },
      // In tight lines the number reaches above its block's top.
      { ...block(words('tight'), { type: 'noteRef', attrs: { id: 'n7', kind: 'footnote' } }), attrs: { breakBefore: 'page', lineHeight: '8pt' } },
      block(words('end')),
      { type: 'noteSection', content: NOTE_IDS.map((id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [words(`note ${id}`)] })) },
    ] }, tallFooter]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const noteFit = await page.evaluate((ids) => {
      const sheets = Array.from(document.querySelectorAll('.page-sheet'), (s) => s.getBoundingClientRect());
      const sheetOf = (r) => sheets.findIndex((s) => r.top >= s.top && r.top < s.bottom);
      const feet = Array.from(document.querySelectorAll('.hf-zone.hf-footer'), (z) => z.getBoundingClientRect());
      let prevBottom = -Infinity;
      return ids.map((id) => {
        const note = document.querySelector(`.tiptap-host .note[data-note-id="${id}"]`).getBoundingClientRect();
        const ref = document.querySelector(`.tiptap-host .note-ref[data-note-ref="${id}"]`).getBoundingClientRect();
        const foot = feet.find((z) => sheetOf(z) === sheetOf(ref));
        const ok = sheetOf(note) === sheetOf(ref) && !!foot && note.bottom <= foot.top + 0.5 && note.top >= prevBottom - 0.5;
        prevBottom = note.bottom;
        return ok ? '' : `${id}: page ${sheetOf(note)} for anchor page ${sheetOf(ref)}, ${foot ? (note.bottom - foot.top).toFixed(1) : '?'}px into the footer`;
      }).filter(Boolean);
    }, NOTE_IDS);
    check(noteFit.length === 0, `footnotes from a paragraph, a table cell and the first lines after page and column breaks sit on their anchors' pages above the footer${noteFit.length ? ` (${noteFit.join('; ')})` : ''}`);

    // In-line text boxes at a page split under a footer, spaced at 115%: the leading below a
    // line may hang past the page end, a box may not.
    const spaced = (...content) => ({ type: 'paragraph', attrs: { spaceAfter: 7, lineHeight: '1.15' }, content });
    const lead = Array.from({ length: 29 }, (_, i) => spaced(words(`filler ${i}`)));
    await page.evaluate(([d, f]) => {
      localStorage.setItem('edentext-doc', JSON.stringify(d));
      localStorage.setItem('edentext-footer', JSON.stringify(f));
    }, [{ type: 'doc', content: [...lead, spaced(...Array.from({ length: 40 }, (_, i) => [words(` The quick brown fox jumps over the lazy dog and runs into the field ${i} `),
      { type: 'textBox', attrs: { width: 113, height: 45 }, content: [spaced(words('box'))] }]).flat()), ...lead] },
    { type: 'doc', content: [spaced(words('footer line'))] }]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const boxPast = await page.evaluate(() => {
      const sheets = Array.from(document.querySelectorAll('.page-sheet'), (s) => s.getBoundingClientRect());
      const feet = Array.from(document.querySelectorAll('.hf-zone.hf-footer'), (z) => z.getBoundingClientRect());
      const footOf = (r) => feet.find((z) => sheets.findIndex((s) => z.top >= s.top && z.top < s.bottom) === sheets.findIndex((s) => r.top >= s.top && r.top < s.bottom));
      return Math.max(...Array.from(document.querySelectorAll('.tiptap-host .textbox-node'), (b) => b.getBoundingClientRect())
        .map((r) => r.bottom - (footOf(r)?.top ?? Infinity)));
    });
    check(boxPast <= 0.5, `in-line text boxes split over pages at 115% spacing end above the footer (${boxPast.toFixed(2)}px past it)`);

    // The ruler measures the page holding the caret, body or zone: its text column is that
    // page's own sheet less its own section's margins, a portrait page's beside a landscape one.
    await page.evaluate((d) => {
      localStorage.setItem('edentext-doc', JSON.stringify(d));
      localStorage.setItem('edentext-hf-sections', JSON.stringify([{ orientation: 'landscape', margins: { top: 2, bottom: 2, left: 3, right: 4 } }]));
      localStorage.setItem('edentext-page-margins', JSON.stringify({ top: 2, bottom: 2, left: 2, right: 2 }));
    }, { type: 'doc', content: [block(words('portrait')),
      { type: 'paragraph', attrs: { breakBefore: 'page', sectionBreak: true }, content: [words('landscape')] }] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const rulerOn = (sel) => page.evaluate((sel) => {
      const [a, b] = Array.from(document.querySelectorAll('.ruler .margin'), (e) => e.getBoundingClientRect());
      const el = sel === '.hf-active' ? document.querySelector(sel)
        : Array.from(document.querySelectorAll('.tiptap-host .tiptap > p')).find((e) => e.textContent === sel);
      const top = el.getBoundingClientRect().top;
      const sheet = Array.from(document.querySelectorAll('.page-sheet'), (s) => s.getBoundingClientRect()).find((r) => top >= r.top && top < r.bottom);
      const cm = (px) => +(px / (96 / 2.54)).toFixed(1);
      return `${cm(a.right - sheet.left)}|${cm(sheet.right - b.left)}`;
    }, sel);
    const caretIn = async (text) => {
      await page.evaluate((text) => {
        const ed = document.querySelector('.tiptap').editor;
        const p = Array.from(document.querySelectorAll('.tiptap-host .tiptap > p')).find((e) => e.textContent === text);
        ed.commands.focus(ed.view.posAtDOM(p, 0) + 1);
      }, text);
      await page.waitForTimeout(600);
      return rulerOn(text);
    };
    const rulers = [await caretIn('landscape'), await caretIn('portrait')];
    // The vertical ruler stands beside the caret's own page, a narrower one's left edge too.
    const beside = await page.evaluate(() => {
      const strip = document.querySelector('.vruler .strip').getBoundingClientRect();
      const sheet = Array.from(document.querySelectorAll('.page-sheet'), (s) => s.getBoundingClientRect()).find((r) => Math.abs(r.top - strip.top) < 2);
      const bar = document.querySelector('.ruler .strip').getBoundingClientRect();
      const corner = document.querySelector('.ruler .tab-type').getBoundingClientRect();
      return sheet ? { gap: sheet.left - strip.right, bar: Math.abs(bar.left - sheet.left) + Math.abs(bar.right - sheet.right), corner: Math.abs(corner.left - strip.left) } : null;
    });
    check(beside && beside.gap >= 0 && beside.gap < 12 && beside.bar < 2 && beside.corner < 2,
      `beside a wider section, both rulers stand at their own page's edges (${beside?.gap.toFixed(1)}px beside, ${beside?.bar.toFixed(1)}px off its width, corner ${beside?.corner.toFixed(1)}px)`);
    const landHeader = page.locator('.hf-zone.hf-header').nth(1);
    await landHeader.scrollIntoViewIfNeeded();
    await landHeader.dblclick({ timeout: 5000 }).catch(() => landHeader.dispatchEvent('dblclick'));
    await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
    await page.waitForTimeout(400);
    rulers.push(await rulerOn('.hf-active'));
    await page.keyboard.press('Escape');
    check(rulers.join(' ') === '3|4 2|2 3|4',
      `the ruler takes the caret's page and section margins: landscape, portrait, a landscape page's header (${rulers.join(' ')} cm)`);
    // A ruler drag changes the caret's section alone, whatever the page setup scope; one undo.
    {
      await caretIn('landscape');
      const tops = () => page.evaluate(() => [JSON.parse(localStorage.getItem('edentext-page-margins')).top,
        JSON.parse(localStorage.getItem('edentext-hf-sections'))[0].margins.top]);
      const handle = page.locator('.vruler .handle').first();
      await handle.scrollIntoViewIfNeeded();
      const h = await handle.boundingBox();
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + 96 / 2.54, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(1200);
      const dragged = await tops();
      await page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
      await page.waitForTimeout(800);
      const undone = await tops();
      check(dragged.join() === '2,3' && undone.join() === '2,2',
        `a ruler drag in section 2 leaves section 1's margins, one undo puts it back (top ${dragged.join('|')} → ${undone.join('|')} cm)`);
    }
    await page.evaluate(() => ['edentext-footer', 'edentext-hf-sections', 'edentext-page-margins'].forEach((k) => localStorage.removeItem(k)));

    // The vertical ruler spans the caret's page at any zoom and shows its header's band;
    // dragging its top margin moves the text, an undo puts it back, and the horizontal
    // ruler keeps its place over the page. The Ruler switch takes both away.
    {
      await page.evaluate((d) => {
        localStorage.setItem('edentext-doc', JSON.stringify(d));
        localStorage.setItem('edentext-header', JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] }] }));
      }, { type: 'doc', content: [block(words('first line')), block(words('second line')), ...Array.from({ length: 70 }, (_, i) => block(words(`more ${i + 1}`)))] });
      const geo = () => page.evaluate(() => {
        const r = (e) => e?.getBoundingClientRect();
        const strip = r(document.querySelector('.vruler .strip'));
        const sheet = r(document.querySelector('.page-sheet'));
        const line = r(document.querySelector('.tiptap-host .tiptap > p'));
        const tick = r(document.querySelector('.ruler .tick'));
        return { strip, sheet, line: line?.top, tick: tick && tick.left - sheet.left, zones: document.querySelectorAll('.vruler .zone').length,
          ruler: !!document.querySelector('.ruler'), margins: getComputedStyle(document.documentElement).getPropertyValue('--user-margin-top') };
      });
      const spans = [];
      for (const zoom of ['75', '100']) {
        await page.evaluate((z) => localStorage.setItem('edentext-zoom', z), zoom);
        await page.reload({ waitUntil: 'load' });
        await page.waitForSelector('.vruler .strip', { timeout: 15_000 });
        await settle(page, true);
        const g = await geo();
        spans.push(Math.abs(g.strip.top - g.sheet.top) < 1.5 && Math.abs(g.strip.height - g.sheet.height) < 1.5 && g.strip.right <= g.sheet.left);
      }
      const before = await geo();
      check(spans.every(Boolean) && before.zones === 1, `the vertical ruler spans its page beside it at 75% and 100%, the header as a band (${spans}, ${before.zones} band)`);
      await page.click('.tiptap-host .tiptap > p');
      const handle = page.locator('.vruler .handle').first();
      const h = await handle.boundingBox();
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + 2 * 96 / 2.54, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(1200);
      const dragged = await geo();
      const label = await handle.getAttribute('aria-valuetext');
      await page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
      await page.waitForTimeout(800);
      const undone = await geo();
      // Measured from the sheet: earlier blocks leave a first-page header that may reach
      // below the 2 cm margin, so the text starts at whichever lies lower.
      const lands = dragged.line - dragged.sheet.top;
      check(Math.abs(lands - 4 * 96 / 2.54) < 3 && label === '4 cm' && Math.abs(undone.line - before.line) < 1 && Math.abs(dragged.tick - before.tick) < 0.5,
        `dragging the top margin 2 cm down puts the text at 4 cm (${lands.toFixed(1)}px, ${label}), an undo puts it back (${(undone.line - before.line).toFixed(1)}px) and the horizontal ruler stays over the page`);
      // Scrolling to the next page leaves the ruler on the caret's page.
      await page.evaluate(() => { const e = document.querySelector('.editor'); e.scrollTop = e.scrollHeight; });
      await page.waitForTimeout(400);
      const away = await geo();
      check(away.sheet.bottom < 200 && Math.abs(away.strip.top - away.sheet.top) < 1.5, `scrolled to the next page, the vertical ruler stays on the caret's page (${(away.strip.top - away.sheet.top).toFixed(1)}px)`);
      await page.evaluate(() => { document.querySelector('.editor').scrollTop = 0; });
      await page.waitForTimeout(300);
      await page.locator('.ribbon-tab', { hasText: /^View$/ }).first().click();
      await page.locator('[data-cmd="ruler"]').first().click();
      await page.waitForTimeout(300);
      const off = await geo();
      check(!off.strip && !off.ruler && Math.abs(off.sheet.left - before.sheet.left) < 30, `the Ruler switch takes both rulers away (${!!off.strip}, ${off.ruler})`);
      await page.locator('[data-cmd="ruler"]').first().click();
      await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();

      // A right-to-left interface puts the strip on the page's other side.
      await page.evaluate(() => localStorage.setItem('edentext-app-language', 'ar'));
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.vruler .strip', { timeout: 15_000 });
      const rtl = await geo();
      const pane = await page.evaluate(() => document.querySelector('.editor').getBoundingClientRect().toJSON());
      const centred = Math.abs((rtl.sheet.left - pane.left) - (pane.right - rtl.sheet.right)) < 60;
      check(rtl.strip.left >= rtl.sheet.right && centred, `under a right-to-left interface the vertical ruler stands right of the page, which stays centred`);
      await page.evaluate(() => ['edentext-app-language', 'edentext-header', 'edentext-zoom'].forEach((k) => localStorage.removeItem(k)));
    }

    // A row that may not break and is taller than a page starts on a fresh one.
    await storeDoc({ type: 'doc', content: [
      ...Array.from({ length: 5 }, (_, i) => block(words(`before ${i + 1}`))),
      { type: 'table', content: [{ type: 'tableRow', attrs: { cantSplit: true }, content: [{ type: 'tableCell', content:
        Array.from({ length: 70 }, (_, i) => block(words(`kept line ${i + 1}`))) }] }] }] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const keptPage = await page.evaluate(() => {
      const p = Array.from(document.querySelectorAll('.tiptap-host .tiptap td p')).find((e) => e.textContent === 'kept line 1');
      const sheets = Array.from(document.querySelectorAll('.page-sheet'), (s) => s.getBoundingClientRect());
      const top = p ? p.getBoundingClientRect().top : NaN;
      return sheets.findIndex((r) => top >= r.top && top < r.bottom) + 1;
    });
    check(keptPage === 2, `a row that may not break, taller than a page, starts on the next one (page ${keptPage})`);

    // A paragraph split while its lines broke elsewhere (a font arriving late) is split again
    // where its lines break now: the old spacer would hold a word or two alone above it.
    const longPara = Array.from({ length: 60 }, (_, i) => `word${i} alpha beta gamma`).join(' ');
    await storeDoc({ type: 'doc', content: [
      ...Array.from({ length: 38 }, (_, i) => block(words(`line ${i + 1}`))), block(words(longPara))] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const splitAt = () => page.evaluate(() => {
      const sp = document.querySelector('.tiptap-host .tiptap p [data-page-break-spacer]');
      const r = document.createRange();
      if (sp) { r.setStart(sp.closest('p'), 0); r.setEndBefore(sp); }
      return sp ? r.toString().trim().split(' ').pop() : null;
    });
    const freshSplit = await splitAt();
    const reflow = (css) => page.evaluate((c) => {
      document.getElementById('dom-reflow')?.remove();
      if (c) document.head.append(Object.assign(document.createElement('style'), { id: 'dom-reflow', textContent: c }));
      document.fonts.dispatchEvent(new Event('loadingdone'));
    }, css);
    await reflow('.tiptap p { letter-spacing: 0.3px }');
    await settle(page, true);
    const wideSplit = await splitAt();
    await reflow(null);
    await settle(page, true);
    const againSplit = await splitAt();
    check(freshSplit && wideSplit !== freshSplit && againSplit === freshSplit,
      `a paragraph split before its lines re-broke is split where they break now (${freshSplit} / ${wideSplit} / ${againSplit})`);

    // A columns section cut while its lines broke elsewhere is cut again from its start: a
    // cut is only joined back with room to spare, so the earlier one would stand.
    const columnPara = (i) => block(words(Array.from({ length: 40 + (i % 4) * 9 }, (_, j) => `col${i} word${j}`).join(' ')));
    await storeDoc({ type: 'doc', content: [
      block(words('above the columns')),
      { type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: Array.from({ length: 30 }, (_, i) => columnPara(i)) },
      block(words('below the columns'))] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const cuts = () => page.evaluate(() => {
      const out = [];
      document.querySelector('.tiptap-host .tiptap').editor.state.doc.forEach((n) => {
        if (n.type.name === 'columns') out.push(`${n.childCount}/${n.textContent.length}`);
      });
      return out.join(' ');
    });
    const freshCuts = await cuts();
    // Under two lines of the first page go: less than a join back asks for when they return.
    await reflow('.tiptap > p + .columns-node > p:first-child { padding-top: 36px !important }');
    await settle(page, true);
    const wideCuts = await cuts();
    await reflow(null);
    await settle(page, true);
    const againCuts = await cuts();
    check(freshCuts.includes(' ') && wideCuts !== freshCuts && againCuts === freshCuts,
      `a columns section cut before its lines re-broke is cut where they break now (${freshCuts} / ${wideCuts} / ${againCuts})`);

    // In the larger-of spacing model a block's space above is a margin, outside the box the
    // page break moves: a manual break must clear it too, less the space below the block before.
    await page.evaluate((d) => {
      localStorage.setItem('edentext-doc', JSON.stringify(d));
      localStorage.setItem('edentext-spacing-model', 'max');
      localStorage.removeItem('edentext-spacing-at-page-start'); // a DOCX opened before leaves its own
    }, { type: 'doc', content: [{ type: 'paragraph', attrs: { spaceAfter: 6 }, content: [words('first page')] },
      { type: 'paragraph', attrs: { breakBefore: 'page', spaceBefore: 24 }, content: [words('spaced page')] }] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    // Measured from the sheet's top: the default 2cm margin is 75.6px, the space 32 − 8px.
    const keptTop = await page.evaluate(() => {
      const sheets = Array.from(document.querySelectorAll('.page-sheet'), (s) => s.getBoundingClientRect().top);
      const r = Array.from(document.querySelectorAll('.tiptap-host .tiptap > p')).find((p) => p.textContent === 'spaced page').getBoundingClientRect().top;
      return r - sheets.filter((s) => s <= r + 1).pop();
    });
    check(Math.abs(keptTop - (75.6 + 24)) <= 1.5, `a manual break keeps the space above in the larger-of model (${keptTop.toFixed(1)}px below the sheet top)`);
    await page.evaluate(() => localStorage.removeItem('edentext-spacing-model'));

    // Two left floats in one paragraph each sit at their own x: the later one, set left of
    // where CSS queues it, is pulled back; its gap is cut at the column's edge.
    await storeDoc({ type: 'doc', content: [
      block(frame({ wrap: 'left', wrapOffset: 5 }), frame({ wrap: 'left', wrapOffset: 0.5 }), words('text')),
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const floatsX = await page.evaluate(() => {
      const p = document.querySelector('.tiptap-host .tiptap > p');
      const left = p.getBoundingClientRect().left;
      return Array.from(p.querySelectorAll(':scope > .image-node'), (f) => Math.round(f.getBoundingClientRect().left - left));
    });
    check(Math.abs(floatsX[0] - 189) <= 1 && Math.abs(floatsX[1] - 19) <= 1,
      `two left floats in one paragraph sit at their own x (${floatsX.join(', ')}px)`);

    // A float reaching down from an earlier block is overlapped at the next one's own x and
    // line, not queued beside or below it; an x counts from the column, not a list's indent.
    const item = (...content) => ({ type: 'listItem', content: [block(...content)] });
    await storeDoc({ type: 'doc', content: [
      block(frame({ wrap: 'right', wrapOffset: 10, height: 80 }), words('head')),
      { type: 'bulletList', content: [item(frame({ wrap: 'right', wrapOffset: 9, width: 200 }), words('right')),
        item(frame({ wrap: 'left', wrapOffset: 1 }), words('left'))] },
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const overlap = await page.evaluate(() => {
      const col = document.querySelector('.tiptap-host .tiptap > p').getBoundingClientRect().left;
      return Array.from(document.querySelectorAll('.tiptap-host .tiptap li > p'), (p) => {
        const f = p.querySelector('.image-node').getBoundingClientRect();
        return [Math.round(f.left - col), Math.round(f.top - p.getBoundingClientRect().top)];
      });
    });
    check(Math.abs(overlap[0][0] - 340) <= 1 && Math.abs(overlap[0][1]) <= 1 && Math.abs(overlap[1][0] - 38) <= 1,
      `side floats overlap an earlier block's at their own x from the column (${overlap.join(' | ')})`);

    // A text box's paragraphs take nothing from the centred, bold heading holding it.
    await storeDoc({ type: 'doc', content: [
      { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [words('Head '),
        { type: 'textBox', attrs: { width: 300, height: 80 }, content: [block(words('boxed'))] }] }] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap .textbox-content p', { timeout: 15_000 });
    const boxed = await page.evaluate(() => {
      const c = getComputedStyle(document.querySelector('.tiptap-host .textbox-content p'));
      return `${c.textAlign} ${c.fontWeight}`;
    });
    check(/^(start|left) 400$/.test(boxed), `a text box's paragraph keeps its own alignment and weight in a centred heading (${boxed})`);

    // Select All in a text box takes the box's text, which typing then replaces; pressed
    // again it takes the whole document.
    await page.click('.tiptap-host .textbox-content p');
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.type('new');
    const afterType = await page.evaluate(() => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      return `${ed.state.doc.textContent} | ${document.querySelector('.tiptap-host .textbox-content')?.textContent}`;
    });
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    const whole = await page.evaluate(() => {
      const { selection, doc } = document.querySelector('.tiptap-host .tiptap').editor.state;
      return selection.from <= 1 && selection.to >= doc.content.size - 1;
    });
    check(afterType === 'Head new | new' && whole, `Select All takes a text box's text first, then the document (${afterType}, whole ${whole})`);
    // Past the autosave's debounce: a save still pending is flushed on the reload below.
    await page.waitForTimeout(1200);

    // An index shows the rows it saved, as both word processors do, until it is updated.
    const heading = (t) => ({ type: 'heading', attrs: { level: 1 }, content: [words(t)] });
    await storeDoc({ type: 'doc', content: [
      { type: 'tableOfContents', attrs: { title: '', entries: [{ text: 'Two', level: 1, page: 9 }, { text: 'Gone', level: 1, page: 7 }] } },
      heading('One'), heading('Two'),
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.toc-entry', { timeout: 15_000 });
    await settle(page, true);
    const tocRows = () => page.evaluate(() => Array.from(document.querySelectorAll('.toc-entry'),
      (r) => `${r.querySelector('.toc-text').textContent} ${r.querySelector('.toc-page').textContent}`).join(', '));
    const cachedRows = await tocRows();
    // Word's other choice: the saved rows stay, their page numbers are renewed.
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.updateIndexes('pages'));
    await settle(page, true);
    const renumbered = await tocRows();
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.updateIndexes());
    await settle(page, true);
    const updated = await tocRows();
    check(cachedRows === 'Two 9, Gone 7' && renumbered === 'Two 1, Gone 7' && updated === 'One 1, Two 1',
      `an index keeps its saved rows until updated (${cachedRows} → ${renumbered} → ${updated})`);

    // A two-column section over several pages pages in one pass: a continuation is judged
    // with a full page wherever it renders, and the split counts the blocks' margins as the
    // overflow test does — else one block moves down per pass, a pass per block. The bound
    // leaves room for late font and field passes (Firefox takes 8–9), far below one per block.
    const lines = [];
    for (let i = 0; i < 300; i++) {
      lines.push({ type: 'paragraph', attrs: { spaceAfter: 6 }, content: [words(`Line ${i + 1}: ${LOREM.slice(0, 5 + (i % 5)).join(' ')}`)] });
    }
    await storeDoc({ type: 'doc', content: [
      block(words('before the section')), { type: 'columns', attrs: { count: 2 }, content: lines }, block(words('after the section')),
    ] });
    await page.addInitScript(() => {
      window.__passes = 0;
      document.addEventListener('pm-pagecount', () => { window.__passes++; });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await settle(page, true);
    const flow = await page.evaluate(() => ({ passes: window.__passes, fragments: document.querySelectorAll('.tiptap-host .tiptap > .columns-node').length }));
    check(flow.fragments >= 3 && flow.passes <= 12,
      `a two-column section over ${flow.fragments} pages settles in ${flow.passes} passes`);

    // A section below another starts mid-page with its first paragraph's lines, and the one
    // above, followed by more than empty paragraphs, balances its columns; so does the last
    // one while the caret is not in it.
    const prose = (n) => block(words(Array.from({ length: n }, () => LOREM.join(' ')).join(' ')));
    await storeDoc({ type: 'doc', content: [
      { type: 'columns', attrs: { count: 3 }, content: [prose(26)] }, block(),
      { type: 'columns', attrs: { count: 2 }, content: [prose(100)] },
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await settle(page, true);
    const stacked = await page.evaluate(() => {
      const all = document.querySelectorAll('.tiptap-host .tiptap > .columns-node');
      return { columns: all[0].firstElementChild.getClientRects().length, top: Math.round(all[1].offsetTop),
        // Balanced by the engine (no fixed fill) or by the editor's own plan.
        balanced: all[all.length - 1].dataset.colPlan !== undefined || !/column-fill:\s*auto/.test(all[all.length - 1].style.cssText) };
    });
    check(stacked.columns === 3 && stacked.top < 1123 && stacked.balanced,
      `a section below another starts on its page (${stacked.top}px), the one above fills ${stacked.columns} columns, the last balances (${stacked.balanced})`);

    // A section narrower than the sheet insets its blocks to their own page's left edge with
    // a node decoration, which the mapping drops when a style change replaces the node: the
    // heading then sat at the sheet's edge until the next pass (docs/architecture/pagination.md).
    await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/17-sections.docx'));
    await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Landscape middle'),
      null, { timeout: 30_000 });
    await settle(page, true);
    // The block itself, by its text: the style change turns the h1 into an h3.
    await page.evaluate(() => { window.__heading = () => Array.from(document.querySelectorAll('.tiptap-host .tiptap > *'))
      .find((e) => e.textContent.startsWith('Portrait first')); });
    const inset = await page.evaluate(() => {
      const el = window.__heading();
      return { x: Math.round(el.getBoundingClientRect().left), left: parseFloat(getComputedStyle(el).marginLeft) };
    });
    await page.click('.tiptap h1');
    await page.evaluate(() => {
      window.__xs = [];
      const tick = () => {
        const el = window.__heading();
        if (el) window.__xs.push(Math.round(el.getBoundingClientRect().left));
        if (window.__xs.length < 60) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.keyboard.press(`${MOD}+Alt+3`);
    await page.waitForTimeout(1200);
    const drift = await page.evaluate((x) => Math.max(...window.__xs.map((s) => Math.abs(s - x))), inset.x);
    check(inset.left > 0 && drift <= 1,
      `a style change keeps the block's section inset (${inset.left}px, drifted ${drift}px)`);

    // A click on a heading in the navigator takes the page there, though the click took
    // the editor's focus, which a transaction's own scroll needs.
    await storeDoc({ type: 'doc', content:
      Array.from({ length: 40 }, (_, i) => [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: `Chapter ${i + 1}` }] },
        ...Array.from({ length: 6 }, () => block(words('A paragraph of the chapter to fill its page. '.repeat(4)))),
      ]).flat().concat([{ type: 'paragraph', content: [{ type: 'text', text: 'the project site', marks: [{ type: 'link', attrs: { href: 'https://example.org' } }] }] }]) });
    await page.reload({ waitUntil: 'load' });
    await settle(page, true);
    await page.keyboard.press('F5');
    const navRow = page.locator('.navigator-pane [role="treeitem"]').last();
    const navText = (await navRow.locator('.label').textContent()).trim();
    await navRow.click();
    await page.waitForFunction((text) => {
      const h = [...document.querySelectorAll('.tiptap-host .tiptap > :is(h1,h2,h3,h4,h5,h6)')].find((e) => text.endsWith(e.textContent.trim()));
      const box = document.querySelector('.editor').getBoundingClientRect();
      const r = h?.getBoundingClientRect();
      return r && r.top >= box.top && r.bottom <= box.bottom;
    }, navText, { timeout: 5_000 }).then(() => true, () => false).then((seen) => check(seen, `a heading clicked in the navigator scrolls into view (${navText})`));

    // The pages tab draws only the tiles in view, each a copy of its own page; a click
    // takes the reader to that page and leaves no second editable copy behind.
    await page.click('.navigator-pane [role="tab"]#nav-tab-pages');
    await page.waitForFunction(() => document.querySelector('.thumbs .zoom .tiptap p'), null, { timeout: 5_000 }).catch(() => {});
    const tiles = await page.evaluate(() => ({
      drawn: document.querySelectorAll('.thumbs .tile').length,
      filled: [...document.querySelectorAll('.thumbs .zoom')].filter((z) => z.querySelector('.tiptap p')).length,
      editable: document.querySelectorAll('[contenteditable="true"]').length,
      pages: +(/of (\d+)/.exec(document.querySelector('.statusbar').textContent)?.[1] ?? 0),
    }));
    check(tiles.filled > 0 && tiles.drawn < tiles.pages && tiles.editable === 1,
      `the pages tab draws the tiles in view as copies of their pages (${tiles.filled}/${tiles.drawn} of ${tiles.pages}, ${tiles.editable} editable)`);
    await page.evaluate(() => { document.querySelector('.thumbs').scrollTop = 1e9; });
    const want = String(tiles.pages);
    await page.click(`.thumbs .tile[data-page="${want}"]`);
    await page.waitForFunction((n) => new RegExp(`^\\D*${n} of`).test(document.querySelector('.statusbar').textContent.trim()), want, { timeout: 5_000 })
      .then(() => true, () => false).then((ok) => check(ok, `a page clicked in the navigator becomes the current page (${want})`));
    // The navigator's search lists every match with its context and jumps to a clicked
    // one; its fold replaces them all.
    await page.fill('.nav-search input[type="search"]', 'Chapter 3');
    const hitCount = await page.locator('.navigator-pane .hit').count();
    await page.locator('.navigator-pane .hit').last().click();
    const hit = await page.waitForFunction(() => {
      const at = [...(CSS.highlights.get('search-match-current') ?? [])][0];
      if (!at) return false;
      const range = document.createRange();
      range.setStart(at.startContainer, at.startOffset);
      range.setEnd(at.endContainer, at.endOffset);
      const r = range.getBoundingClientRect();
      const box = document.querySelector('.editor').getBoundingClientRect();
      const el = at.startContainer.nodeType === 1 ? at.startContainer : at.startContainer.parentElement;
      return r.top >= box.top && r.bottom <= box.bottom && el.closest('h1')?.textContent;
    }, null, { timeout: 5_000 }).then((h) => h.jsonValue(), () => null);
    check(hitCount === 11 && hit === 'Chapter 39', `the navigator's search lists the matches and shows a clicked one (${hitCount}, ${hit})`);
    // The other tabs show where the matches are: the chapters holding one, the pages only they are on.
    await page.click('.navigator-pane [role="tab"]#nav-tab-headings');
    const foundRows = await page.locator('.navigator-pane li.found').count();
    check(foundRows === 11, `the headings tab marks the chapters a search found something in (${foundRows})`);
    await page.click('.navigator-pane [role="tab"]#nav-tab-pages');
    const onPages = await page.waitForFunction(() => {
      const tiles = [...document.querySelectorAll('.thumbs .tile')];
      const total = +(/of (\d+)/.exec(document.querySelector('.statusbar').textContent)?.[1] ?? 0);
      const filled = tiles.filter((t) => t.querySelector('.zoom .tiptap'));
      const marks = [...(CSS.highlights.get('search-match-thumb') ?? [])];
      return tiles.length && tiles.length < total && filled.length === tiles.length && filled.every((t) => marks.some((r) => t.contains(r.startContainer)))
        && `${tiles.length} of ${total}`;
    }, null, { timeout: 5_000 }).then((h) => h.jsonValue(), () => null);
    check(!!onPages, `the pages tab lists only the pages with a match (${onPages})`);
    await page.fill('.nav-search input[type="search"]', 'Chapter 40');
    await page.click('.nav-search .fold');
    await page.fill('.nav-search input[type="text"]', 'Closing chapter');
    await page.click('.nav-search button.text:last-of-type');
    const replaced = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > h1')].map((h) => h.textContent).filter((s) => /Chapter 40|Closing/.test(s)));
    check(replaced.join() === 'Closing chapter', `the navigator's search replaces its matches (${replaced.join()})`);
    // A heading dragged onto the top half of another lands before it, with its chapter.
    await page.click('.navigator-pane [role="tab"]#nav-tab-headings');
    await page.locator('.navigator-pane [role="treeitem"]', { hasText: 'Chapter 2' }).first()
      .dragTo(page.locator('.navigator-pane [role="treeitem"]').first(), { targetPosition: { x: 20, y: 2 } });
    const order = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > h1')].slice(0, 3).map((h) => h.textContent).join());
    check(order === 'Chapter 2,Chapter 1,Chapter 3', `a heading dragged in the navigator moves its chapter (${order})`);
    await page.click('.navigator-pane [role="tab"]#nav-tab-objects');
    const link = await page.locator('.navigator-pane .jump', { hasText: 'the project site' }).count();
    check(link === 1, 'the objects tab lists the document\'s links');
    // The edit's autosave lands now, not at the next reload over the document set below.
    await page.waitForTimeout(1500);
    await page.press('.nav-search input[type="search"]', 'Escape');
    check(!(await page.evaluate(() => CSS.highlights.get('search-match')?.size)), 'clearing the navigator\'s search drops its highlights');
    await page.click('.navigator-pane [role="tab"]#nav-tab-headings');
    // Focus mode shows the page alone; the panes are child components a scoped rule missed.
    await page.click('#ribbon-tab-view');
    await page.click('[data-cmd="focusMode"]');
    const paneInFocus = await page.locator('.navigator-pane').isVisible();
    await page.click('.focus-exit');
    check(!paneInFocus && await page.locator('.navigator-pane').isVisible(), 'focus mode hides the navigator, which is back after it');
    await page.click('#ribbon-tab-home');
    await page.keyboard.press('F5');

    // A find highlights without moving a line: under hyphenation an element boundary inside
    // a word changes how Chromium and WebKit break its line, and pagination measures only on
    // edits, so a match drawn as an element left the page break stale. Keys restored after.
    const SENT = ['Internationalization considerations notwithstanding, the implementation of comprehensive documentation requires extraordinary organizational responsibility.',
      'Characteristically, administrators underestimate the incomprehensibility of telecommunications infrastructure, whereas representatives of manufacturing establishments overemphasize interchangeability.',
      'Notwithstanding these misunderstandings, the experimentation demonstrated unquestionable improvements in reproducibility, accountability and recommendations concerning environmental sustainability.'];
    const hyKeys = await page.evaluate((d) => {
      const old = Object.fromEntries(['edentext-hyphenation', 'edentext-doc-language', 'edentext-word-completion'].map((k) => [k, localStorage.getItem(k)]));
      localStorage.setItem('edentext-word-completion', JSON.stringify({ enabled: true, words: ['considerationally'] }));
      localStorage.setItem('edentext-doc', JSON.stringify(d));
      localStorage.setItem('edentext-hyphenation', 'true');
      localStorage.setItem('edentext-doc-language', 'en-US');
      return old;
    }, { type: 'doc', content: Array.from({ length: 12 }, (_, i) => block(words([0, 1, 2].map((k) => SENT[(i + k) % 3]).join(' ')))) });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap p', { timeout: 15_000 });
    await settle(page, true);
    const layoutSig = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
      const dom = document.querySelector('.tiptap-host .tiptap'), top = dom.getBoundingClientRect().top;
      const heights = [...dom.querySelectorAll(':scope > p')].map((p) => p.getBoundingClientRect().height.toFixed(1));
      const breaks = [...dom.querySelectorAll('[data-page-break-spacer]')].map((sp) => Math.round(sp.getBoundingClientRect().top - top));
      done(`${heights.join()} | ${breaks.join()}`);
    }))));
    const hyBase = await layoutSig();
    const terms = [...new Set(SENT.join(' ').match(/[A-Za-z]{8,}/g).map((w) => w.slice(2, 6)))];
    const findMoved = [];
    for (const term of terms) {
      await page.evaluate((t) => document.querySelector('.tiptap').editor.commands.setSearch({ term: t, matchCase: true, wholeWord: false, useRegex: false }), term);
      const shown = await layoutSig();
      await page.evaluate(() => document.querySelector('.tiptap').editor.commands.clearSearch());
      const cleared = await layoutSig();
      if (shown !== hyBase || cleared !== hyBase) findMoved.push(term);
    }
    const hyphens = await page.evaluate(() => getComputedStyle(document.querySelector('.tiptap p')).hyphens);
    check(hyphens === 'auto' && /\| \d/.test(hyBase) && !findMoved.length,
      `showing and clearing a find moves no line or page break under hyphenation (${terms.length} terms, ${hyphens}; moved by ${findMoved.join(', ') || 'none'})`);
    // The word-completion offer is drawn over the page, so only where nothing follows on the
    // line: at a paragraph's end, never mid-line.
    const offerAt = async (where) => {
      await page.evaluate((w) => {
        const ed = document.querySelector('.tiptap').editor;
        const pos = w === 'end' ? ed.state.doc.content.size - 1 : 1 + ed.state.doc.firstChild.textContent.indexOf('considerations') + 14;
        ed.chain().focus().setTextSelection(pos).run();
      }, where);
      await page.waitForTimeout(150);
      await page.keyboard.type(' consi');
      await page.waitForTimeout(300);
      return page.evaluate(() => document.querySelector('.word-completion')?.textContent ?? null);
    };
    const atEnd = await offerAt('end'), midLine = await offerAt('mid');
    check(atEnd === 'derationally' && midLine === null,
      `the word offer shows at a paragraph's end and not mid-line (${atEnd}, ${midLine})`);
    // The typing's autosave lands now, not over the document the next reload is given.
    await page.waitForTimeout(1500);
    await page.evaluate((old) => {
      for (const [k, v] of Object.entries(old)) if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    }, hyKeys);

    // Mirrored margins: every part of a block stands at its own page's sides, as in both word
    // processors — a paragraph's lines past a page break, a list's items, a table's rows.
    const lorem = 'The quick brown fox jumps over the lazy dog and keeps on running far away. ';
    await page.evaluate(([d, m]) => {
      localStorage.setItem('edentext-doc', JSON.stringify(d));
      localStorage.setItem('edentext-page-margins', JSON.stringify(m));
    }, [{ type: 'doc', content: [
      block(words(lorem.repeat(70))),
      { type: 'bulletList', content: Array.from({ length: 70 }, (_, i) => ({ type: 'listItem', content: [block(words(`item ${i}`))] })) },
      { type: 'table', content: Array.from({ length: 70 }, (_, i) => ({ type: 'tableRow', content: [0, 1].map((c) => ({
        type: 'tableCell', content: [block(words(`row ${i} cell ${c}`), ...(i % 30 || c ? [] : [{ type: 'noteRef', attrs: { id: `m${i}` } }]))] })) })) },
      { type: 'noteSection', content: [0, 30, 60].map((i) => ({ type: 'note', attrs: { id: `m${i}` }, content: [words(lorem.repeat(3))] })) },
    ] }, { top: 2, bottom: 2, left: 1, right: 4, mirrored: true }]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap table', { timeout: 15_000 });
    await settle(page, true);
    const sides = await page.evaluate(() => {
      const dom = document.querySelector('.tiptap-host .tiptap');
      const origin = dom.getBoundingClientRect();
      const cs = getComputedStyle(dom);
      const mirror = Number(cs.getPropertyValue('--pb-section-mirror').split(',')[0].split('|')[1]) || 0;
      // Each line's left edge against its own page's text edge: page 2 is a left page.
      const offset = (r) => {
        const page = Math.floor((r.top - origin.top) / (1123 + 20));
        return Math.round(r.left - origin.left - parseFloat(cs.paddingLeft) - (page % 2 ? mirror : 0));
      };
      const pages = (rects) => new Set(rects.map((r) => Math.floor((r.top - origin.top) / 1143))).size;
      const range = document.createRange();
      range.selectNodeContents(dom.querySelector(':scope > p'));
      // A line's start is its leftmost rect; a trailing space has one of its own.
      const starts = new Map();
      for (const r of range.getClientRects()) {
        const k = Math.round(r.top);
        if (r.width > 1 && !(starts.get(k)?.left <= r.left)) starts.set(k, r);
      }
      const lines = Array.from(starts.values());
      const firstText = (els) => els.map((el) => { range.selectNodeContents(el); return range.getClientRects()[0]; });
      const items = firstText(Array.from(dom.querySelectorAll(':scope > ul p')));
      const cells = firstText(Array.from(dom.querySelectorAll(':scope table tr > :first-child p')));
      const spread = (rects) => { const o = rects.map(offset); return { pages: pages(rects), spread: Math.max(...o) - Math.min(...o) }; };
      const notes = firstText(Array.from(dom.querySelectorAll('.note')));
      return { mirror, para: spread(lines), list: spread(items), table: spread(cells), notes: spread(notes) };
    });
    for (const [what, s] of [['a paragraph\'s lines', sides.para], ['a list\'s items', sides.list], ['a table\'s rows', sides.table], ['the footnotes', sides.notes]]) {
      check(sides.mirror > 50 && s.pages > 1 && s.spread <= 1,
        `mirrored margins put ${what} at their own page's side (${s.pages} pages, spread ${s.spread}px)`);
    }
    // Typed at the end of a part moved to its page's side, text goes along with it at once,
    // not a pass later: the new letter starts where the line's last one ends.
    const typedGap = await page.evaluate(() => {
      const view = document.querySelector('.tiptap').editor.view;
      const end = view.state.doc.firstChild.nodeSize - 1;
      view.dispatch(view.state.tr.insertText('x', end));
      const walk = document.createTreeWalker(view.dom.querySelector(':scope > p'), NodeFilter.SHOW_TEXT);
      const chars = [];
      for (let n; (n = walk.nextNode());) for (let i = 0; i < n.length; i++) chars.push([n, i]);
      const [before, typed] = chars.slice(-2).map(([node, i]) => {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        return range.getBoundingClientRect();
      });
      const page = Math.floor((typed.top - view.dom.getBoundingClientRect().top) / 1143) + 1;
      return { page, gap: Math.round(typed.left - before.right) };
    });
    check(typedGap.page % 2 === 0 && Math.abs(typedGap.gap) <= 1,
      `text typed at a mirrored part's end stays on its line (page ${typedGap.page}, gap ${typedGap.gap}px)`);
    // The reload saves the edit now, not over the next check's document.
    await page.reload({ waitUntil: 'load' });
    await page.evaluate(() => localStorage.removeItem('edentext-page-margins'));

    // A gutter at the top (Word's w:gutterAtTop) widens the top margin, not the left one; the
    // Layout tab's gutter position moves it back to the left with the text edges following.
    await storeDoc({ type: 'doc', content: [block(words('Bound at the top'))] });
    await page.evaluate(() => localStorage.setItem('edentext-page-margins',
      JSON.stringify({ top: 3, bottom: 2, left: 2, right: 2, gutter: 1, gutterTop: true })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Bound at the top'), null, { timeout: 15_000 });
    await settle(page, true);
    const gutterEdges = () => page.evaluate(() => {
      const sheet = document.querySelector('.paper').getBoundingClientRect();
      const line = document.createRange();
      line.selectNodeContents(document.querySelector('.tiptap-host .tiptap > p'));
      const r = line.getClientRects()[0];
      const cm = 96 / 2.54;
      return { top: +((r.top - sheet.top) / cm).toFixed(2), left: +((r.left - sheet.left) / cm).toFixed(2) };
    });
    const atTop = await gutterEdges();
    await page.locator('.ribbon-tab', { hasText: 'Layout' }).first().click();
    await page.click('button[data-cmd="margins"]');
    await page.selectOption('select[data-cmd="gutterPosition"]', 'left');
    await page.keyboard.press('Escape');
    await settle(page, true);
    const atLeft = await gutterEdges();
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('edentext-page-margins') ?? '{}'));
    check(Math.abs(atTop.top - 3) < 0.1 && Math.abs(atTop.left - 2) < 0.1 && Math.abs(atLeft.top - 2) < 0.1
      && Math.abs(atLeft.left - 3) < 0.1 && !stored.gutterTop,
      `a gutter at the top widens the top margin, moved left the left one (top/left ${atTop.top}/${atTop.left} cm, then ${atLeft.top}/${atLeft.left} cm)`);
    await page.evaluate(() => localStorage.removeItem('edentext-page-margins'));
    await page.reload({ waitUntil: 'load' });

    // A repeated header row never stays alone at a page foot: it goes down with the row
    // after it, or its copy would open the next page above that same row a second time.
    await storeDoc({ type: 'doc', content: [
      ...Array.from({ length: 45 }, (_, i) => block(words(`line ${i}`))),
      { type: 'table', attrs: { repeatHeader: true }, content: [
        { type: 'tableRow', content: [{ type: 'tableHeader', content: [block(words('head'))] }] },
        { type: 'tableRow', content: [{ type: 'tableCell', content: Array.from({ length: 15 }, (_, i) => block(words(`body ${i}`))) }] },
      ] },
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap table', { timeout: 15_000 });
    await settle(page, true);
    const headRow = await page.evaluate(() => {
      const top = document.querySelector('.tiptap-host .tiptap').getBoundingClientRect().top;
      const pageOf = (el) => Math.floor((el.getBoundingClientRect().top - top) / (1123 + 20));
      const rows = Array.from(document.querySelectorAll('.tiptap table tr:not([data-page-break-spacer])'));
      return { header: pageOf(rows[0]), body: pageOf(rows[1]), copies: document.querySelectorAll('.tiptap [data-page-break-spacer] table').length };
    });
    check(headRow.header === 1 && headRow.body === 1 && headRow.copies === 0,
      `a repeated header row goes down with the row after it (pages ${headRow.header + 1}/${headRow.body + 1}, ${headRow.copies} copies)`);
    // One taller than a page, or leaving no room for the row below it, is not repeated: its
    // copies would fill page after page and the rows never come. One that fits still is.
    for (const [lines, copies] of [[70, 0], [40, 1]]) {
      await storeDoc({ type: 'doc', content: [
        { type: 'table', attrs: { repeatHeader: true }, content: [
          { type: 'tableRow', content: [{ type: 'tableCell', content: Array.from({ length: lines }, (_, i) => block(words(`head ${i}`))) }] },
          ...Array.from({ length: 15 }, (_, i) => ({ type: 'tableRow', content: [{ type: 'tableCell', content: [block(words(`body ${i}`))] }] })),
        ] },
      ] });
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap table', { timeout: 15_000 });
      await settle(page, true);
      const tall = await page.evaluate(() => {
        const top = document.querySelector('.tiptap-host .tiptap').getBoundingClientRect().top;
        const rows = Array.from(document.querySelectorAll('.tiptap .tableWrapper > table > tbody > tr:not([data-page-break-spacer])')).slice(1).map((r) => r.getBoundingClientRect());
        const inText = (y) => { const at = (y - top) % (1123 + 20); return at > 70 && at < 1123 - 70; };
        return {
          pages: document.querySelectorAll('.page-sheet').length, shown: rows.filter((r) => inText(r.top + 1) && inText(r.bottom - 1)).length,
          copies: document.querySelectorAll('.tiptap [data-page-break-spacer] table').length,
        };
      });
      check(tall.pages === 2 && tall.shown === 15 && tall.copies === copies,
        `a repeated header row of ${lines} lines leaves the rows below it on the page (${JSON.stringify(tall)})`);
    }
    // An exact row keeps its height, borders included, whatever its cells hold, and an
    // overflowing cell shows its first line where a top-aligned one does (tableRow.ts).
    const exactCell = (valign, text) => ({ type: 'tableCell', attrs: { verticalAlign: valign, borderTop: '0.5pt solid #000000', borderBottom: '0.5pt solid #000000' },
      content: [{ type: 'paragraph', attrs: { spaceAfter: 10 }, content: [words(text)] }] });
    await page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content: [
      { type: 'table', content: [17, 30].flatMap((h) => [0, 1].map((i) => ({ type: 'tableRow', attrs: { rowHeight: h, fixedHeight: true },
        content: [exactCell('top', `top ${h} ${i}`), exactCell('bottom', `bottom ${'word '.repeat(i * 12)}`), exactCell('middle', 'middle')] }))) },
    ] });
    await settle(page, true);
    await page.waitForTimeout(300);
    const exact = await page.evaluate(() => Array.from(document.querySelectorAll('.tiptap table tr'), (tr) => {
      const [a, b] = Array.from(tr.querySelectorAll('p'), (p) => p.getBoundingClientRect().top);
      return { h: tr.getBoundingClientRect().height, firstLines: Math.abs(a - b) };
    }));
    const wantH = [17, 17, 30, 30];
    check(exact.length === 4 && exact.every((r, i) => Math.abs(r.h - wantH[i]) < 0.5) && exact.every((r) => r.firstLines < 0.5 || r.h > 20),
      `an exact row keeps its height and clips what does not fit (${exact.map((r) => `${r.h.toFixed(2)}/${r.firstLines.toFixed(1)}`).join(', ')})`);
    // Exact rows of any height settle: once measured, an idle document dispatches nothing,
    // or the view would put the selection back before a click's caret is read.
    const lineCell = (text) => ({ type: 'tableCell', attrs: { verticalAlign: 'middle', borderBottom: '1.5pt solid #000000' },
      content: [{ type: 'paragraph', content: [words(text)] }] });
    await page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content: [
      { type: 'table', content: Array.from({ length: 40 }, (_, i) => ({ type: 'tableRow', attrs: { rowHeight: 15 + i * 0.17, fixedHeight: true },
        content: [lineCell(`row ${i}`), lineCell('x')] })) },
    ] });
    await settle(page, true);
    await page.waitForTimeout(1500);
    const idleRuns = await page.evaluate(async () => {
      const ed = document.querySelector('.tiptap').editor;
      let n = 0;
      const count = () => n++;
      ed.on('transaction', count);
      await new Promise((r) => setTimeout(r, 800));
      ed.off('transaction', count);
      return n;
    });
    check(idleRuns === 0, `exact rows settle: an idle document dispatches nothing (${idleRuns} transactions)`);
    // A justified line ending in a manual break spreads to the width, as Word and LibreOffice
    // draw it unless the file says not to (justifyShrink.ts), on its line and settled.
    await page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content: [
      { type: 'paragraph', attrs: { textAlign: 'justify' }, content: [words('Short words here'), { type: 'hardBreak' }, words('the last line')] },
      { type: 'paragraph', attrs: { textAlign: 'justify' }, content: [words('the line after them '.repeat(9)), { type: 'hardBreak' }, words('end')] },
    ] });
    await settle(page, true);
    await page.waitForTimeout(1500);
    const spread = await page.evaluate(async () => {
      const ed = document.querySelector('.tiptap').editor;
      let n = 0;
      const count = () => n++;
      ed.on('transaction', count);
      await new Promise((r) => setTimeout(r, 800));
      ed.off('transaction', count);
      return { idle: n, lines: Array.from(document.querySelectorAll('.tiptap > p'), (p) => {
        const r = document.createRange();
        r.setStart(p, 0);
        r.setEndBefore(p.querySelector('br'));
        const rects = Array.from(r.getClientRects());
        const cs = getComputedStyle(p);
        return { gap: p.getBoundingClientRect().right - parseFloat(cs.paddingRight) - rects[rects.length - 1].right, tops: new Set(rects.map((x) => Math.round(x.top))).size };
      }) };
    });
    check(spread.idle === 0 && spread.lines.every((l) => l.gap < 3) && spread.lines[0].tops === 1,
      `a justified line before a manual break spreads to the width and settles (gaps ${spread.lines.map((l) => l.gap.toFixed(1)).join('/')}, ${spread.idle} idle transactions)`);
    // Every cell of a row sits below the widest line on the row's top edge, a thin-topped
    // cell beside a thick-topped one too, as LibreOffice spaces rows (tableCellBorders.ts).
    const edgeCell = (top, lines) => ({ type: 'tableCell', attrs: { borderTop: top },
      content: lines.map((t) => ({ type: 'paragraph', content: [words(t)] })) });
    await page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content: [
      { type: 'table', content: [0, 1].map(() => ({ type: 'tableRow', content: [edgeCell(null, ['two', 'lines']), edgeCell('3pt solid #000000', ['one'])] })) },
    ] });
    await settle(page, true);
    const edges = await page.evaluate(() => Array.from(document.querySelectorAll('.tiptap table tr'), (tr) => {
      const [a, , b] = Array.from(tr.querySelectorAll('p'), (p) => p.getBoundingClientRect().top);
      return { h: tr.getBoundingClientRect().height, skew: a - b };
    }));
    check(edges.length === 2 && edges.every((r) => Math.abs(r.skew) < 0.6),
      `a thin-topped cell sits below its row's thick top line (${edges.map((r) => `${r.h.toFixed(2)}/${r.skew.toFixed(2)}`).join(', ')})`);
    // A hairline paints a whole pixel but takes its declared width, whichever cell declares
    // the line between two rows, and under a paragraph too: else a long table drifts.
    const hairRows = (top, bottom) => ({ type: 'table', content: Array.from({ length: 8 }, () => ({ type: 'tableRow',
      content: [0, 1].map(() => ({ type: 'tableCell', attrs: { borderTop: top, borderBottom: bottom }, content: [{ type: 'paragraph', content: [words('row')] }] })) })) });
    const ruledPara = (w) => ({ type: 'paragraph', attrs: { borderBottom: `${w}pt solid #000000`, borderPadding: 1, borderJoin: false }, content: [words('ruled')] });
    const hairCases = [[null, null, 0.5], ['0.5pt solid #000000', 'none', 0.5], ['0.25pt solid #000000', 'none', 0.25], ['none', '0.25pt solid #000000', 0.25]];
    await page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content: [
      ...hairCases.map(([t, b]) => hairRows(t, b)), ...[0.5, 0.25].map(ruledPara)] });
    await settle(page, true);
    const hair = await page.evaluate(() => {
      const tables = Array.from(document.querySelectorAll('.tiptap table'), (t) => {
        const ps = Array.from(t.querySelectorAll('tr'), (tr) => tr.querySelector('p').getBoundingClientRect());
        return { line: ps[0].height, pitch: (ps[ps.length - 1].top - ps[0].top) / (ps.length - 1) };
      });
      return { tables, paras: Array.from(document.querySelectorAll('.tiptap > p[data-pborder-bottom]'), (p) => p.getBoundingClientRect().height) };
    });
    const lineH = hair.tables[0].line, px = (pt) => (pt * 96) / 72;
    const offHair = [
      ...hair.tables.map((t, i) => [`rows ${hairCases[i].slice(0, 2).join('/')}`, t.pitch, lineH + px(hairCases[i][2])]),
      ...hair.paras.map((h, i) => [`${[0.5, 0.25][i]}pt rule`, h, lineH + px(1 + [0.5, 0.25][i])]),
    ].filter(([, got, want]) => Math.abs(got - want) > 0.06);
    check(!offHair.length, `a hairline takes its declared width in a row and under a paragraph (${offHair.map(([w, g, e]) => `${w}: ${g.toFixed(3)}px, not ${e.toFixed(3)}`).join('; ') || 'all within 0.06px'})`);
    // A table's move handle: a click selects the table whole, a drag puts it where it is
    // dropped, out of a cell, a box or into a list included, and one undo takes it back.
    const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
    const grid = (name, inner = []) => ({ type: 'table', content: [{ type: 'tableRow', content: [
      { type: 'tableCell', content: [para(`${name}1`), ...inner] }, { type: 'tableCell', content: [para(`${name}2`)] }] }] });
    const outline = () => page.evaluate(() => {
      const walk = (n) => (n.type.name === 'table' ? `T${n.firstChild.firstChild.firstChild.textContent}`
        : n.isTextblock ? n.textContent : n.type.name === 'paragraph' ? '' : `${n.type.name}(${n.content.content.map(walk).join(',')})`);
      return document.querySelector('.tiptap').editor.state.doc.content.content.map(walk).filter(Boolean).join(' ');
    });
    // One-page documents, each replaced whole: their layout holds still within a few frames.
    const settleSmall = () => settle(page, true, 30_000, 600);
    // `aim`: the lower half of the target line (below it), its upper half past a short
    // line's end (above it), or the top margin over the first block, a table (above it).
    for (const [what, content, grab, onto, want, aim = 'below'] of [
      ['further down', [para('A'), grid('a'), para('B'), para('C')], 'a1', 'C', 'A B C Ta1'],
      ['out of its cell', [para('A'), grid('o', [grid('n')]), para('B')], 'n1', 'B', 'A To1 B Tn1'],
      ['into a list, cutting it', [{ type: 'bulletList', content: ['one', 'two'].map((t) => ({ type: 'listItem', content: [para(t)] })) }, grid('l'), para('B')], 'l1', 'one',
        'bulletList(listItem(one)) Tl1 bulletList(listItem(two)) B'],
      ['out of a text box', [para('A'), { type: 'paragraph', content: [{ type: 'text', text: 'x' }, { type: 'textBox', attrs: { width: 300, height: 120 }, content: [para('boxed'), grid('b')] }] }, para('B')], 'b1', 'B', 'A xboxed B Tb1'],
      ['just under a table', [para('A'), grid('u'), para('B'), grid('d'), para('C')], 'd1', 'B', 'A Tu1 Td1 B C', 'above'],
      ['above the first table', [grid('f'), para('B'), grid('m'), para('C')], 'm1', 'f1', 'Tm1 Tf1 B C', 'top'],
    ]) {
      await page.evaluate((d) => { const ed = document.querySelector('.tiptap').editor; ed.chain().setMeta('addToHistory', false).setContent(d).run(); }, { type: 'doc', content });
      await settleSmall();
      const before = await outline();
      await page.locator('.tiptap td p', { hasText: new RegExp(`^${grab}$`) }).first().click();
      const handle = page.locator('.table-move-handle[data-overlay]');
      const box = await handle.boundingBox();
      const outside = await page.evaluate(() => !document.querySelector('.tiptap .table-move-handle'));
      await handle.click();
      const selected = await page.evaluate(() => document.querySelector('.tiptap').editor.state.selection.node?.type.name);
      // The block aimed at: the paragraph, or for `top` the table it is in.
      await page.evaluate(() => { window.__dropTarget = (t, aim) => {
        const p = [...document.querySelectorAll('.tiptap p')].find((q) => q.textContent === t);
        return aim === 'top' ? p.closest('.tableWrapper') : p;
      }; });
      const to = await page.evaluate(([t, aim]) => {
        const p = window.__dropTarget(t, aim), box = p.getBoundingClientRect();
        if (aim === 'top') return { x: box.left + 20, y: box.top - 8 };
        if (aim === 'above') return { x: box.right - 20, y: box.top + 2 };
        const r = document.createRange();
        r.selectNodeContents(p);
        const rects = r.getClientRects(), last = rects[rects.length - 1];
        return { x: last.right - 1, y: last.top + (last.bottom - last.top) * 0.75 };
      }, [onto, aim]);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 20, box.y + 20, { steps: 4 });
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.mouse.move(to.x - 1, to.y); // a dragover at the very spot: the engine samples them
      // The drop cursor's bar shows where it lands: at that edge of the block aimed at.
      const bar = await page.evaluate(([t, aim]) => {
        const b = document.querySelector('.prosemirror-dropcursor-block')?.getBoundingClientRect();
        const p = window.__dropTarget(t, aim).getBoundingClientRect();
        return b ? Math.abs(b.top + b.height / 2 - (aim === 'below' ? p.bottom : p.top)) < 6 : 'none';
      }, [onto, aim]);
      await page.mouse.up();
      await settleSmall();
      const moved = await outline();
      await page.keyboard.press(`${MOD}+z`);
      await settleSmall();
      const undone = await outline();
      check(outside && selected === 'table' && bar === true && moved === want && undone === before,
        `a table dragged by its handle moves ${what}, one undo back (${outside} ${selected} bar ${bar}: ${moved}; ${undone})`);
    }
    // The strip beside a row selects the row, the one above a column the column (tableSelectZone.ts).
    {
      const two = { type: 'table', content: [grid('r').content[0], grid('s').content[0]] };
      await page.evaluate((d) => { const ed = document.querySelector('.tiptap').editor; ed.chain().setMeta('addToHistory', false).setContent(d).run(); }, { type: 'doc', content: [para('A'), two, para('B')] });
      await settleSmall();
      const [first, second] = await page.locator('.tiptap table td').evaluateAll((tds) => tds.slice(1, 3).map((td) => td.getBoundingClientRect().toJSON()));
      const picked = async (x, y) => {
        await page.mouse.move(x, y);
        const cursor = await page.evaluate(() => document.documentElement.className.match(/table-select-\w+/)?.[0]);
        await page.mouse.click(x, y);
        return page.evaluate((c) => { const s = document.querySelector('.tiptap').editor.state.selection; return `${c} ${s.ranges.map((r) => s.$from.doc.nodeAt(r.$from.pos)?.textContent ?? `${s.toJSON().type}@${r.$from.pos}`).sort().join(',')}`; }, cursor);
      };
      const row = await picked(second.left - 4, (second.top + second.bottom) / 2);
      const col = await picked((first.left + first.right) / 2, first.top - 3);
      check(row === 'table-select-row s1,s2' && col === 'table-select-column r2,s2', `the strips beside a row and above a column select them (${row}; ${col})`);
    }
    // A table selected whole by its handle is all its cells to every table command, nested
    // or not; a stray key or pasted text leaves it, and the alignment buttons place the table.
    const tableOf = (grab) => page.evaluate((g) => {
      const ed = document.querySelector('.tiptap').editor;
      let t = null;
      ed.state.doc.descendants((n) => {
        if (n.type.name === 'table') n.forEach((r) => r.forEach((c) => c.forEach((b) => { if (b.textContent === g) t = n; })));
      });
      if (!t) return 'gone';
      const cells = [];
      t.forEach((r) => r.forEach((c) => cells.push(c.attrs.backgroundColor ?? '-')));
      return `${t.childCount}x${t.firstChild.childCount} ${cells.join(',')} ${t.attrs.align ?? 'left'} ${t.attrs.tableStyle ?? '-'} ${ed.state.selection.node?.type.name ?? 'caret'}`;
    }, grab);
    for (const [where, content, grab] of [
      ['', [para('A'), grid('w'), para('B')], 'w1'],
      [' nested in a cell', [para('A'), grid('o', [grid('n')]), para('B')], 'n1'],
      [' in a text box', [para('A'), { type: 'paragraph', content: [words('x'), { type: 'textBox', attrs: { width: 300, height: 120 }, content: [para('boxed'), grid('b')] }] }, para('B')], 'b1'],
    ]) {
      const selectWhole = async () => {
        await page.evaluate((d) => { const ed = document.querySelector('.tiptap').editor; ed.chain().setMeta('addToHistory', false).setContent(d).run(); }, { type: 'doc', content });
        await settleSmall();
        await page.locator('.tiptap td p', { hasText: new RegExp(`^${grab}$`) }).first().click();
        await page.locator('.table-move-handle[data-overlay]').click();
      };
      const got = [];
      for (const [cmd, want] of [
        ['addRowBefore()', /^2x2 /], ['addColumnRight()', /^1x3 /], ["setCellAttribute('backgroundColor', '#ff0000')", /^1x2 #ff0000,#ff0000 /],
        ["setTableStyle('Simple Grid')", / Simple Grid table$/], ["setTableWidth(4).setTextAlign('center')", / center - table$/], ['deleteRow()', /^gone$/],
      ]) {
        await selectWhole();
        const ran = await page.evaluate((c) => new Function('ed', `return ed.chain().focus().${c}.run()`)(document.querySelector('.tiptap').editor), cmd);
        const now = await tableOf(grab);
        if (!ran || !want.test(now)) got.push(`${cmd}: ${ran} ${now}`);
      }
      for (const key of ['x', 'Tab', 'Shift+Tab', 'Shift+Enter', 'paste']) {
        await selectWhole();
        if (key !== 'paste') await page.keyboard.press(key);
        else await page.evaluate(() => {
          const data = new DataTransfer();
          data.setData('text/plain', 'pasted');
          // Firefox's ClipboardEvent drops the init's clipboardData: the event carries it itself.
          const ev = Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data });
          document.querySelector('.tiptap').dispatchEvent(ev);
        });
        const now = await tableOf(grab);
        if (now !== '1x2 -,- left - table') got.push(`${key}: ${now}`);
      }
      check(got.length === 0, `a table selected whole${where} takes the table commands and keeps on a stray key (${got.join('; ')})`);
      // A table filling its column has no place to move to: the alignment goes to its cells' text.
      if (!where) {
        await selectWhole();
        const aligned = await page.evaluate(() => {
          const ed = document.querySelector('.tiptap').editor;
          const out = [];
          for (const a of ['center', 'justify']) {
            const can = ed.can().setTextAlign(a);
            ed.chain().focus().setTextAlign(a).run();
            const t = ed.state.selection.node;
            const cells = [];
            t?.descendants((n) => { if (n.type.name === 'paragraph') cells.push(n.attrs.textAlign); });
            out.push(`${a}:${can}:${cells.join(',')}:${t?.attrs.align ?? 'left'}`);
          }
          return out.join(' ');
        });
        check(aligned === 'center:true:center,center:left justify:true:justify,justify:left',
          `the alignment buttons over a full-width table selected whole align its cells' text (${aligned})`);
      }
      // An IME composes over the selection, so its text goes into the first cell instead.
      if ((process.env.BROWSER ?? 'chromium') === 'chromium' && !where) {
        await selectWhole();
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 });
        await cdp.send('Input.insertText', { text: 'か' });
        await cdp.detach();
        const cells = await page.evaluate(() => [...document.querySelectorAll('.tiptap td')].map((td) => td.textContent).join('|'));
        check(cells === `か${grab}|w2`, `an IME over a table selected whole writes into its first cell (${cells})`);
      }
    }
    // Tab is no text: a selected picture, formula, frame or index stays where it is.
    await page.evaluate((d) => { const ed = document.querySelector('.tiptap').editor; ed.chain().setMeta('addToHistory', false).setContent(d).run(); }, { type: 'doc', content: [
      block(words('a '), frame({}), words(' b '), { type: 'formula', attrs: { latex: 'x^2' } }, words(' c '),
        { type: 'textBox', attrs: { width: 160, height: 60 }, content: [para('boxed')] }), { type: 'tableOfContents', attrs: { entries: [] } }, para('end'),
    ] });
    await settle(page, true);
    const tabbed = [];
    for (const type of ['image', 'formula', 'textBox', 'tableOfContents']) {
      for (const key of ['Tab', 'Shift+Tab']) {
        const before = await page.evaluate((t) => {
          const ed = document.querySelector('.tiptap').editor;
          let at = -1;
          ed.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === t) at = p; });
          ed.chain().focus().setNodeSelection(at).run();
          return ed.state.doc.toJSON();
        }, type);
        await page.keyboard.press(key);
        const kept = await page.evaluate((b) => JSON.stringify(document.querySelector('.tiptap').editor.state.doc.toJSON()) === JSON.stringify(b), before);
        if (!kept) tabbed.push(`${type} ${key}`);
      }
    }
    check(tabbed.length === 0, `Tab and Shift+Tab leave a selected object in place (${tabbed.join(', ')})`);
    // A typed key leaves a frame selected whole in place, and replaces a picture.
    const typedOver = [];
    for (const type of ['textBox', 'image']) {
      await page.evaluate((t) => {
        const ed = document.querySelector('.tiptap').editor;
        let at = -1;
        ed.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === t) at = p; });
        ed.chain().focus().setNodeSelection(at).run();
      }, type);
      await page.keyboard.type('q');
      typedOver.push(await page.evaluate((t) => {
        const ed = document.querySelector('.tiptap').editor;
        let n = 0;
        ed.state.doc.descendants((c) => { if (c.type.name === t) n++; });
        return `${t}:${n}:${ed.state.doc.textContent.includes('q')}`;
      }, type));
    }
    check(typedOver.join() === 'textBox:1:false,image:0:true', `typing keeps a selected frame and replaces a selected picture (${typedOver.join()})`);
    // Behind the text: the frame leaves the flow (so the paragraph loses its height again)
    // and is then moved by its own offsets, since there is no text position to re-anchor to.
    await storeDoc({ type: 'doc', content: [
      block(words('before '), frame({}), words(' after the picture')),
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap img', { timeout: 15_000 });
    await settle(page, true);
    const paraHeight = () => page.evaluate(() => document.querySelector('.tiptap-host .tiptap > p').getBoundingClientRect().height);
    const frameBox = () => page.evaluate(() => {
      const el = document.querySelector('.image-node');
      const r = el.getBoundingClientRect();
      return { wrap: el.dataset.wrap ?? '', z: getComputedStyle(el).zIndex, x: r.left, y: r.top };
    });
    const inlineHeight = await paraHeight();
    await page.click('.tiptap img');
    await page.waitForSelector('.image-toolbar', { timeout: 10_000 });
    await page.click('.image-toolbar [data-cmd="wrapMenu"]');
    // Clicked while the menu still slides in, Playwright's retries scroll the item to the
    // scroller's top, which puts the picture under the ribbon for the drag below.
    await page.locator('.image-toolbar .island-menu').evaluate((m) => Promise.all(m.getAnimations().map((a) => a.finished)));
    await page.click('.image-toolbar [data-cmd="wrap-behind"]');
    await settle(page, true);
    const behindBox = await frameBox();
    check(behindBox.wrap === 'through' && Number(behindBox.z) < -1 && await paraHeight() < inlineHeight,
      `the behind-text button takes the frame out of the flow (${behindBox.wrap}, z ${behindBox.z}, ${inlineHeight}px → ${await paraHeight()}px)`);
    // setNodeMarkup replaces a leaf, so without putting the node selection back the frame
    // deselects itself on every attribute change and its toolbars close.
    check(await page.locator('.image-toolbar').count() === 1, 'setting the wrap mode leaves the frame selected');

    await page.mouse.move(behindBox.x + 60, behindBox.y + 30);
    await page.mouse.down();
    await page.mouse.move(behindBox.x + 120, behindBox.y + 70, { steps: 4 });
    await page.mouse.up();
    await settle(page, true);
    const movedBox = await frameBox();
    const dx = Math.round(movedBox.x - behindBox.x);
    const dy = Math.round(movedBox.y - behindBox.y);
    check(Math.abs(dx - 60) <= 2 && Math.abs(dy - 40) <= 2,
      `a frame out of the flow is dragged by its own offsets (moved ${dx}/${dy}, wanted 60/40)`);
    // Its handles crop and turn it in place: the press reaches the handle, not the move.
    const behindAttrs = () => page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      let a = null;
      ed.state.doc.descendants((n) => { if (!a && n.type.name === 'image') a = n.attrs; });
      return { crop: a.crop?.r ?? 0, rot: a.rotation ?? 0, off: `${a.wrapOffset}/${a.wrapOffsetY}` };
    });
    const handleDrag = async (handle, by) => {
      await page.evaluate(() => document.querySelector('.image-node').scrollIntoView({ block: 'center' }));
      const b = await page.locator(`.image-node ${handle}`).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2 + by.x, b.y + b.height / 2 + by.y, { steps: 4 });
      await page.mouse.up();
      await settle(page, true);
    };
    const pickBehind = (crop) => page.evaluate((crop) => {
      const ed = document.querySelector('.tiptap').editor;
      let at = -1;
      ed.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'image') at = p; });
      ed.chain().focus().setNodeSelection(at).run();
      if (crop !== !!ed.view.dom.querySelector('.image-cropping')) ed.commands.toggleCropMode();
    }, crop);
    const behindStart = await behindAttrs();
    await pickBehind(true);
    await handleDrag('.image-resize-e', { x: -30, y: 0 });
    const behindCropped = await behindAttrs();
    await pickBehind(false);
    await handleDrag('.image-rotate-handle', { x: 60, y: 40 });
    const behindTurned = await behindAttrs();
    check(behindCropped.crop > 0.1 && behindCropped.off === behindStart.off && behindTurned.rot !== 0 && behindTurned.off === behindStart.off,
      `a behind-text picture's handles crop and rotate it in place (crop ${behindCropped.crop}, ${behindTurned.rot}°, ${behindStart.off} → ${behindTurned.off})`);
    // Cropping an in-front picture's top edge moves its offset down by the cut: the rest stays
    // on the page, and one undo takes crop and offset back.
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      let at = -1;
      ed.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'image') at = p; });
      const a = ed.state.doc.nodeAt(at).attrs;
      ed.view.dispatch(ed.state.tr.setNodeMarkup(at, undefined, { ...a, inFront: true, rotation: 0, crop: null, width: 160, height: 100 }));
    });
    await settle(page, true);
    await pickBehind(true);
    const keptBox = () => page.evaluate(() => {
      const r = document.querySelector('.image-node .image-rotor').getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    });
    const frontStart = await behindAttrs(), keptBefore = await keptBox();
    await handleDrag('.image-resize-n', { x: 0, y: 25 });
    const keptAfter = await keptBox(), frontCropped = await behindAttrs();
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
    const frontUndone = await behindAttrs();
    const keptShift = ['top', 'bottom', 'left', 'right'].map((k) => Math.round(keptAfter[k] - keptBefore[k]));
    check(keptShift[0] > 15 && Math.abs(keptAfter.bottom - keptBefore.bottom) <= 1 && Math.abs(keptShift[2]) <= 1 && Math.abs(keptShift[3]) <= 1
      && frontCropped.off !== frontStart.off && JSON.stringify(frontUndone) === JSON.stringify(frontStart),
    `cropping an in-front picture's top keeps the rest in place, one undo back (moved ${keptShift.join('/')}, ${frontStart.off} → ${frontCropped.off} → ${frontUndone.off})`);

    // A side float re-anchors on every line it is dragged across, and one undo takes the
    // whole drag back: a move kept out of the history left a copy at both ends.
    await page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content: [
      block(frame({ wrap: 'right' }), words('first paragraph with its picture')),
      ...Array.from({ length: 8 }, (_, i) => block(words(`line ${i} ${'word '.repeat(30)}`))),
    ] });
    await settle(page, true);
    const floatBox = await frameBox();
    await page.mouse.move(floatBox.x + 60, floatBox.y + 30);
    await page.mouse.down();
    await page.mouse.move(floatBox.x - 200, floatBox.y + 300, { steps: 12 });
    await page.mouse.up();
    await settle(page, true);
    const frames = () => page.evaluate(() => {
      const doc = document.querySelector('.tiptap').editor.state.doc;
      const at = [];
      doc.forEach((p, _, i) => p.forEach((n) => { if (n.type.name === 'image') at.push(i); }));
      return at;
    });
    const dragged = await frames();
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
    const floatUndone = await frames();
    check(dragged.length === 1 && dragged[0] > 0 && floatUndone.join() === '0',
      `undo takes a side float's drag back as one step (dragged to ${dragged}, undone to ${floatUndone})`);

    // Space to text: a picture set to wrap by hand takes a new frame's gap, the Picture
    // Format tab's field widens it on the drawn side, and one undo takes that back.
    await page.evaluate((d) => document.querySelector('.tiptap').editor.commands.setContent(d), { type: 'doc', content: [
      block(frame({}), words('word '.repeat(80))),
    ] });
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.chain().setNodeSelection(1).setImageWrap('right').run();
    });
    await settle(page, true);
    const gapState = () => page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      return { gap: JSON.stringify(ed.state.doc.firstChild.firstChild.attrs.wrapDist), left: getComputedStyle(document.querySelector('.image-node')).marginLeft };
    });
    const wrapped = await gapState();
    await page.locator('.ribbon-tab', { hasText: 'Picture Format' }).click();
    await page.click('.ribbon [data-cmd="wrapMenu"]');
    await page.locator('.ribbon .ribbon-menu').evaluate((m) => Promise.all(m.getAnimations().map((a) => a.finished)));
    await page.fill('.ribbon [data-cmd="wrapGap-left"] input', '1');
    await page.press('.ribbon [data-cmd="wrapGap-left"] input', 'Enter');
    await settle(page, true);
    const widened = await gapState();
    const gapMenuOpen = await page.locator('.ribbon .ribbon-menu [data-cmd="wrapGap-left"]').count();
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
    const gapUndone = await gapState();
    check(wrapped.left === '12px' && widened.left === '38px' && gapMenuOpen === 1 && gapUndone.gap === wrapped.gap,
      `a picture wraps with a gap the Wrap Text menu widens and undo restores (${wrapped.left} → ${widened.left}, menu open ${gapMenuOpen}, undone ${gapUndone.gap})`);

    // A rule set on a paragraph style in the style manager draws under its paragraphs.
    await page.evaluate(() => { const ed = document.querySelector('.tiptap').editor; ed.commands.setContent('<h2>Ruled</h2><p>x</p>'); ed.commands.setTextSelection(2); });
    await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await page.click('.gallery-more');
    await page.click('.rb-menu-foot');
    const ruleBox = page.locator('.border-grid .bw input').nth(1);
    await ruleBox.fill('1');
    await ruleBox.press('Enter');
    const ruleWidth = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.tiptap h2')).borderBottomWidth));
    const ruled = await ruleWidth();
    await page.locator('footer button', { hasText: 'Reset to default' }).click();
    const unruled = await ruleWidth();
    await page.keyboard.press('Escape');
    check(ruled > 0 && unruled === 0, `a paragraph style's rule from the style manager draws and resets (${ruled} → ${unruled})`);

    // A text box in that mode moves the same way, but by its frame ring — its own drag
    // is ProseMirror's node move, which would re-anchor it instead. Past the autosave's
    // debounce, or its write puts the dragged picture back in the text box's place.
    await page.waitForTimeout(1500);
    await storeDoc({ type: 'doc', content: [
      block(words('before the box '), { type: 'textBox', attrs: { width: 200, height: 80, wrap: 'through' },
        content: [block(words('in the box'))] }, words(' after it')),
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap .textbox-node[data-wrap="through"]', { timeout: 15_000 });
    await settle(page, true);
    const boxAt = () => page.evaluate(() => {
      const r = document.querySelector('.tiptap .textbox-node[data-wrap="through"]').getBoundingClientRect();
      return { x: r.left, y: r.top };
    });
    const boxBefore = await boxAt();
    await page.mouse.move(boxBefore.x + 2, boxBefore.y + 40);
    await page.mouse.down();
    await page.mouse.move(boxBefore.x + 52, boxBefore.y + 65, { steps: 4 });
    await page.mouse.up();
    await settle(page, true);
    const boxAfter = await boxAt();
    const bdx = Math.round(boxAfter.x - boxBefore.x);
    const bdy = Math.round(boxAfter.y - boxBefore.y);
    check(Math.abs(bdx - 50) <= 2 && Math.abs(bdy - 25) <= 2,
      `a text box out of the flow is dragged by its ring (moved ${bdx}/${bdy}, wanted 50/25)`);
    // Dragged or nudged past the sheet's side, which clips it, a grip of it stays on the
    // sheet, so it can still be clicked and brought back.
    // Grabbed by the ring above the side's middle, where the now selected box has a handle.
    await page.mouse.move(boxAfter.x + 2, boxAfter.y + 15);
    await page.mouse.down();
    // To the window's edge: Firefox and WebKit send no mousemove outside the viewport.
    await page.mouse.move(1, boxAfter.y + 15, { steps: 6 });
    await page.mouse.up();
    await settle(page, true);
    // Then nudged on until it moves no more: the window may not reach far enough past the side.
    for (let i = 0, was = null; i < 40; i++) {
      const x = (await boxAt()).x;
      if (x === was) break;
      was = x;
      await page.keyboard.press('ArrowLeft');
      await settle(page, true);
    }
    const onSheet = await page.evaluate(() => {
      const r = document.querySelector('.tiptap .textbox-node[data-wrap="through"]').getBoundingClientRect();
      const p = document.querySelector('.paper').getBoundingClientRect();
      // Behind the text, so the hit is in the stack under the page's text layer.
      const hit = document.elementsFromPoint(p.left + 4, r.top + r.height / 2).some((el) => el.closest('.textbox-node'));
      return { left: Math.round(r.right - p.left), hit: !!hit };
    });
    check(onSheet.left >= 20 && onSheet.left <= 30 && onSheet.hit,
      `a frame dragged and nudged past the sheet's side keeps a grip on it (${onSheet.left}px on the sheet, hit ${onSheet.hit})`);

    // A line is dragged by its ends: the one grabbed follows the pointer past the other,
    // which stays put. A box turned into a line leaves the text, so both ends are free.
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.chain().focus().insertTextBox().run();
      ed.commands.setTextBoxAttrs({ shapeKind: 'lineArrow' });
    });
    await page.waitForSelector('.tiptap .textbox-node.textbox-is-line[data-wrap="through"] .textbox-line-end',
      { state: 'visible', timeout: 15_000 });
    const lineEnds = () => page.evaluate(() => [...document.querySelectorAll('.tiptap .textbox-is-line .textbox-line-end')]
      .map((h) => { const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }));
    const [startBefore, endBefore] = await lineEnds();
    await page.mouse.move(startBefore.x, startBefore.y);
    await page.mouse.down();
    await page.mouse.move(endBefore.x + 40, endBefore.y + 30, { steps: 4 });
    await page.mouse.up();
    await settle(page, true);
    const [startAfter, endAfter] = await lineEnds();
    const near = (p, q, x, y) => Math.abs(p.x - q.x - x) <= 2 && Math.abs(p.y - q.y - y) <= 2;
    check(near(endAfter, endBefore, 0, 0) && near(startAfter, endBefore, 40, 30),
      `a line's start is dragged past its end (start ${Math.round(startAfter.x - endBefore.x)}/${Math.round(startAfter.y - endBefore.y)} from the end, wanted 40/30; end moved ${Math.round(endAfter.x - endBefore.x)}/${Math.round(endAfter.y - endBefore.y)})`);

    // The cross-reference window is modeless so the view can stay parked on the target
    // while a reference is picked. Restoring focus to the editor must therefore not scroll
    // the caret back into view: the document would move under the reader on every insert.
    // Past the autosave's debounce first, or its pending write overwrites the document
    // put here before the reload reads it back.
    await page.waitForTimeout(1500);
    await page.evaluate(() => localStorage.setItem('edentext-doc', JSON.stringify({ type: 'doc', content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Public primary education' }] },
      ...Array.from({ length: 80 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `Filler ${i + 1} ${'word '.repeat(14)}` }] })),
      { type: 'paragraph', content: [{ type: 'text', text: 'See ' }] },
    ] })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Public primary education'),
      null, { timeout: 15_000 });
    await settle(page, true);
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.commands.focus(ed.state.doc.content.size - 1);
      document.querySelector('.tiptap').firstElementChild.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(300);
    const parked = await page.evaluate(() => Math.round(document.querySelector('.editor').scrollTop));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('odf-open-cross-ref-dialog')));
    await page.waitForSelector('.xr:popover-open', { timeout: 5_000 });
    await page.selectOption('.xr select >> nth=0', 'heading');
    await page.waitForTimeout(150);
    await page.click('.xr .xr-apply');
    await page.waitForTimeout(600);
    const inserted = await page.evaluate(() => ({
      field: document.querySelector('.tiptap .cross-ref')?.textContent ?? '',
      scroll: Math.round(document.querySelector('.editor').scrollTop),
      open: document.querySelector('.xr')?.matches(':popover-open'),
    }));
    check(inserted.field === 'Public primary education' && inserted.scroll === parked && inserted.open,
      `inserting a cross-reference leaves the view where it was (${parked} \u2192 ${inserted.scroll}, field "${inserted.field}")`);
    // Its title bar captures the pointer for the drag, which retargets the click: unless a
    // press on a button is let through, the close cross does nothing.
    await page.click('.xr .xr-bar button');
    check(await page.evaluate(() => !document.querySelector('.xr')?.matches(':popover-open')),
      'the cross-reference window closes on its close cross');

    // Both windows are top-layer popovers: a `position: fixed` one resolves against the
    // island chrome's transformed toolbar stack and lands beside the viewport instead.
    // A bookmark covers a range, so the button opens only once the selection has reached
    // the chrome — one tick after the command.
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setTextSelection({ from: 1, to: 8 }));
    await page.waitForTimeout(200);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('odf-open-bookmark-dialog')));
    await page.waitForSelector('.bm:popover-open', { timeout: 5_000 });
    const winAt = () => page.evaluate(() => {
      const r = document.querySelector('.bm').getBoundingClientRect();
      return { x: r.left, y: r.top, right: r.right, vw: window.innerWidth };
    });
    const winBefore = await winAt();
    check(winBefore.right <= winBefore.vw && winBefore.y > 0,
      `the bookmark window opens inside the viewport (right ${Math.round(winBefore.right)} of ${winBefore.vw})`);
    const bar = await (await page.$('.bm .bm-bar')).boundingBox();
    await page.mouse.move(bar.x + 40, bar.y + 10);
    await page.mouse.down();
    await page.mouse.move(bar.x - 260, bar.y + 210, { steps: 8 });
    await page.mouse.up();
    const winAfter = await winAt();
    const wdx = Math.round(winAfter.x - winBefore.x);
    const wdy = Math.round(winAfter.y - winBefore.y);
    check(Math.abs(wdx + 300) <= 2 && Math.abs(wdy - 200) <= 2,
      `the bookmark window is dragged by its bar (moved ${wdx}/${wdy}, wanted -300/200)`);
    await page.click('.bm .bm-bar button');
    check(await page.evaluate(() => !document.querySelector('.bm')?.matches(':popover-open')),
      'the bookmark window closes on its close cross');

    // Ctrl+F keeps the focus in its own input, and ProseMirror scrolls a selection into
    // view only while the editor owns the DOM selection — so a find that does not scroll
    // the match itself never moves the page.
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent(
      `<h1>Overview</h1>${Array.from({ length: 90 }, (_, i) => `<p>Filler ${i} ${'word '.repeat(12)}</p>`).join('')}<p>Zebra crossing</p>`));
    await settle(page, true);
    await page.evaluate(() => { document.querySelector('.editor').scrollTop = 0; });
    await page.keyboard.press('Control+f');
    await page.waitForTimeout(300);
    await page.keyboard.type('Zebra');
    await page.waitForTimeout(600);
    const found = await page.evaluate(() => {
      const port = document.querySelector('.editor').getBoundingClientRect();
      const at = [...(CSS.highlights.get('search-match-current') ?? [])][0];
      const range = document.createRange();
      if (at) { range.setStart(at.startContainer, at.startOffset); range.setEnd(at.endContainer, at.endOffset); }
      const box = at && range.getBoundingClientRect();
      return { top: Math.round(document.querySelector('.editor').scrollTop), active: document.activeElement?.tagName,
        inView: !!box && box.top >= port.top && box.bottom <= port.bottom };
    });
    check(found.top > 0 && found.inView && found.active === 'INPUT',
      `a find scrolls its match into view and leaves the focus in the bar (scrollTop ${found.top}, in view ${found.inView}, focus ${found.active})`);
    await page.keyboard.press('Escape');

    // The ribbon mounts only the open tab, so a dialog that lives in one hears no event:
    // the formula's double-click, Ctrl+K and the context menu fire while Home is up.
    await page.evaluate(() => document.querySelector('.tiptap').editor.chain().focus().insertFormula({ latex: 'a^2', display: false }).run());
    await page.waitForSelector('.tiptap .formula', { timeout: 15_000 });
    await settle(page, true);
    await page.dblclick('.tiptap .formula');
    const dialog = await page.waitForSelector('.formula-dialog', { timeout: 5_000 }).then(() => true).catch(() => false);
    check(dialog, `a double-click on a formula opens its dialog from the ${await page.locator('.ribbon-tab.active').textContent()} tab`);

    // A display formula stands at its paragraph's alignment; inserting one into an empty
    // paragraph centers that paragraph.
    await page.keyboard.press('Escape');
    const placed = await page.evaluate(async () => {
      const ed = document.querySelector('.tiptap').editor;
      ed.commands.setContent({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'formula', attrs: { latex: 'x', display: true } }] }, { type: 'paragraph' }] });
      ed.chain().setTextSelection(ed.state.doc.child(0).nodeSize + 1).insertFormula({ latex: 'y', display: true }).run();
      await new Promise((r) => setTimeout(r, 300));
      const [a, b] = [...document.querySelectorAll('.tiptap span.formula')].map((f) => {
        const p = f.parentElement.getBoundingClientRect(), m = f.querySelector('math').getBoundingClientRect();
        return Math.round((m.left - p.left) - (p.right - m.right));
      });
      return { a, b };
    });
    check(placed.a < -100 && Math.abs(placed.b) <= 2,
      `a display formula sits at its paragraph's alignment, an inserted one centered (left gap minus right gap: ${placed.a}, ${placed.b})`);

    // The grammar check: the 16 MB wasm has to survive Vite's build and reach the browser,
    // which only a real page can show. English document, switch on, one wrong sentence.
    await page.keyboard.press('Escape'); // the formula dialog above still covers the chrome
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent('<p>He go to the store.</p>'));
    await settle(page, true);
    await pickSpellLanguage('doc', 'English (US)');
    await page.check('.statusbar .gr-toggle input');
    // The waves are CSS highlight ranges (grammarCheck.ts), not elements.
    const squiggle = await page.waitForFunction(() => CSS.highlights.get('grammar-error')?.size > 0, null, { timeout: 60_000 })
      .then(() => true).catch(() => false);
    check(squiggle, 'the grammar check flags a wrong sentence in the browser');

    // A paragraph in its own language: the picker writes a real lang attribute, which is
    // what the hyphenation and the browser's own spell check read. The sentence above keeps
    // its DOM node and highlight for a frame, so it must be gone before a wait can trust one.
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent('<p></p>'));
    await page.waitForFunction(() => !CSS.highlights.get('grammar-error')?.size, null, { timeout: 30_000 });
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent(
      '<p>He go to the store.</p><p>Er geht zum Laden zum Laden.</p>'));
    await page.waitForFunction(() => CSS.highlights.get('grammar-error')?.size > 0,
      null, { timeout: 30_000 }).catch(() => {});
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.commands.setTextSelection(ed.state.doc.content.size - 2);
    });
    await pickSpellLanguage('sel', 'Deutsch');
    const langs = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > p')].map((p) => p.getAttribute('lang')));
    check(JSON.stringify(langs) === '[null,"de-DE"]', `only the second paragraph takes a language (${JSON.stringify(langs)})`);
    const paragraphToggleOff = await page.waitForFunction(() => {
      const input = document.querySelector('.statusbar .gr-toggle input');
      return input?.disabled && !input.checked;
    }, null, { timeout: 5_000 }).then(() => true).catch(() => false);
    check(paragraphToggleOff, 'a non-English paragraph disables and clears the grammar toggle');
    // Harper reads German as broken English; the block language is what keeps it out. The
    // wait is on the outcome itself: the marks from before the language change still stand
    // until the re-check clears them.
    const countPerPara = () => [...document.querySelectorAll('.tiptap-host .tiptap > p')].map((p) =>
      [...CSS.highlights.get('grammar-error') ?? []].filter((r) => p.contains(r.startContainer)).length);
    // Predicates are functions, not strings: the built page's CSP refuses to compile a string.
    await page.waitForFunction((name) => {
      const n = [...document.querySelectorAll('.tiptap-host .tiptap > p')].map((p) =>
        [...CSS.highlights.get(name) ?? []].filter((r) => p.contains(r.startContainer)).length);
      return n[0] > 0 && n[1] === 0;
    }, 'grammar-error', { timeout: 30_000 }).catch(() => {});
    const perPara = await page.evaluate(countPerPara);
    check(perPara[0] > 0 && perPara[1] === 0, `only the English paragraph is grammar-checked (${JSON.stringify(perPara)})`);

    // The default can be Portuguese while an English paragraph still gets grammar checks.
    await pickSpellLanguage('doc', 'Português (Portugal)');
    const documentToggleOff = await page.waitForFunction(() => {
      const input = document.querySelector('.statusbar .gr-toggle input');
      return input?.disabled && !input.checked;
    }, null, { timeout: 5_000 }).then(() => true).catch(() => false);
    check(documentToggleOff, 'a non-English document disables and clears the grammar toggle');
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.commands.setTextSelection(2);
    });
    await pickSpellLanguage('sel', 'English (US)');
    const englishToggleOn = await page.waitForFunction(() => {
      const input = document.querySelector('.statusbar .gr-toggle input');
      return !input?.disabled && input?.checked;
    }, null, { timeout: 5_000 }).then(() => true).catch(() => false);
    check(englishToggleOn, 'an English paragraph restores the grammar toggle');
    await page.waitForFunction(() => [...CSS.highlights.get('grammar-error') ?? []].some((r) =>
      r.startContainer.isConnected && r.startContainer.parentElement?.closest('.tiptap-host .tiptap > p')), null, { timeout: 30_000 })
      .then(() => check(true, 'an English paragraph in a Portuguese document is grammar-checked'))
      .catch(() => check(false, 'an English paragraph in a Portuguese document is grammar-checked'));

    // Detection: a German paragraph in an English document is checked in German without the
    // file changing, and the menu writes the detected language into it on request.
    await pickSpellLanguage('doc', 'English (US)');
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.commands.setContent('<p>This sentence is English and has a mispeled word.</p>'
        + '<p>Dieser Absatz ist auf Deutsch geschrieben und enthält ganz gewöhnliche Wörter ohne jeden Fehler.</p>');
      ed.commands.setTextSelection(ed.state.doc.content.size - 3);
    });
    const squigglesPerPara = () => [...document.querySelectorAll('.tiptap-host .tiptap > p')].map((p) =>
      [...CSS.highlights.get('spell-error') ?? []].filter((r) => p.contains(r.startContainer)).length);
    await page.waitForFunction((name) => {
      const n = [...document.querySelectorAll('.tiptap-host .tiptap > p')].map((p) =>
        [...CSS.highlights.get(name) ?? []].filter((r) => p.contains(r.startContainer)).length);
      return n[0] > 0 && n[1] === 0;
    }, 'spell-error', { timeout: 30_000 }).catch(() => {});
    const detectedSquiggles = await page.evaluate(squigglesPerPara);
    check(detectedSquiggles[0] > 0 && detectedSquiggles[1] === 0, `a German paragraph in an English document is checked in German (${JSON.stringify(detectedSquiggles)})`);
    const detectedLabel = await page.locator('.statusbar .lang-picker').textContent();
    await page.click('.statusbar .lang-picker');
    await page.locator('.statusbar .menu-layer').getByRole('menuitem', { name: /Deutsch/ }).first().click();
    const appliedLangs = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > p')].map((p) => p.getAttribute('lang')));
    check(/Deutsch/.test(detectedLabel ?? '') && JSON.stringify(appliedLangs) === '[null,"de-DE"]',
      `the status bar names the detected language and the menu applies it (${detectedLabel?.trim()}, ${JSON.stringify(appliedLangs)})`);

    // WebKit draws a struck or underlined word's own line in a highlight's style, so there
    // a squiggle on such a word is an overlay; every other engine keeps it a highlight.
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(
      '<p lang="en-US">A <s>mispeled</s> and an <u>otther</u> and a plian word.</p>'));
    const lined = await page.waitForFunction(() => {
      const ranges = [...CSS.highlights.get('spell-error') ?? []];
      const lines = [...document.querySelectorAll('.tiptap-host .tiptap :is(s, u)')];
      const inLine = ranges.filter((r) => {
        const range = document.createRange();
        range.setStart(r.startContainer, r.startOffset);
        range.setEnd(r.endContainer, r.endOffset);
        return lines.some((el) => range.intersectsNode(el.firstChild));
      }).length;
      const covers = document.querySelectorAll('.pm-highlight-cover[data-highlight="spell-error"]').length;
      return ranges.length + covers >= 3 && { ranges: ranges.length, inLine, covers };
    }, null, { timeout: 30_000 }).then((h) => h.jsonValue(), () => null);
    const restyles = process.env.BROWSER === 'webkit';
    check(!!lined && (restyles ? lined.inLine === 0 && lined.covers >= 2 && lined.ranges >= 1 : lined.inLine === 2 && lined.covers === 0),
      `a squiggle on struck or underlined text keeps the text's own line (${JSON.stringify(lined)})`);

    // A paragraph style's dotted underline runs under its fields too (runBox.ts), and Ctrl+U
    // or the ribbon's button on that text takes the style's line off rather than adding one:
    // the button shows what the text shows, and one undo brings the line back.
    const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.3"';
    const linedOdt = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'),
      'styles.xml': strToU8(`<office:document-styles ${ns}><office:styles><style:style style:name="Lined" style:family="paragraph"><style:text-properties style:text-underline-style="dotted" style:text-underline-width="auto" style:text-underline-color="font-color"/></style:style></office:styles></office:document-styles>`),
      'content.xml': strToU8(`<office:document-content ${ns}><office:body><office:text><text:p text:style-name="Lined">Lined <text:page-number>1</text:page-number> and <text:date text:fixed="true" text:date-value="2026-01-01">01/01/26</text:date></text:p></office:text></office:body></office:document-content>`) });
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'lined.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: Buffer.from(linedOdt) });
    await page.waitForFunction(() => (document.querySelector('.tiptap')?.textContent ?? '').startsWith('Lined'), null, { timeout: 30_000 });
    await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    const styleLines = () => page.evaluate(() => {
      const line = (el) => { for (let e = el; e && !e.matches('p'); e = e.parentElement) { const c = getComputedStyle(e); if (c.textDecorationLine.includes('underline')) return c.textDecorationStyle; } return 'none'; };
      const word = document.querySelector('.tiptap-host .tiptap p')?.firstChild;
      return { text: line(word?.nodeType === 3 ? word.parentElement : word),
        fields: [...document.querySelectorAll('.tiptap-host .tiptap p :is([data-page-field], [data-foreign-field])')].map(line),
        button: !!document.querySelector('button[data-cmd="underline"]')?.classList.contains('active') };
    });
    const fieldsLined = await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap [data-page-field]')?.matches('.rb'), null, { timeout: 10_000 })
      .then(() => styleLines(), () => styleLines());
    check(fieldsLined.text === 'dotted' && fieldsLined.fields.length === 2 && fieldsLined.fields.every((f) => f === 'dotted'),
      `a style's dotted underline runs under its page number and date field (${JSON.stringify(fieldsLined)})`);
    await page.focus('.tiptap-host .tiptap');
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from: 1, to: 6 }));
    const lineBefore = await styleLines();
    await page.keyboard.press(`${MOD}+u`);
    const lineOff = await styleLines();
    await page.click('button[data-cmd="underline"]');
    const lineBack = await styleLines();
    await page.click('button[data-cmd="underline"]');
    await page.keyboard.press(`${MOD}+z`);
    const lineUndone = await styleLines();
    check(lineBefore.button && lineBefore.text === 'dotted' && !lineOff.button && lineOff.text === 'none' && lineOff.fields.every((f) => f === 'dotted')
      && lineBack.button && lineBack.text === 'dotted' && lineUndone.text === 'dotted' && lineUndone.button,
      `Ctrl+U and the button switch a style's underline off and on, one undo each (${JSON.stringify([lineBefore, lineOff, lineBack, lineUndone])})`);

    // A run's own thick and words-only underline (ODF width and mode) are drawn: thick on its
    // own line, words only under the words and not the spaces. The colour buttons show what a
    // style draws; the underline menu sets thick; F4 after a toggle toggles the new selection.
    const runLinesOdt = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'),
      'styles.xml': strToU8(`<office:document-styles ${ns}><office:styles><style:style style:name="Green" style:family="paragraph"><style:text-properties fo:color="#00B050" fo:font-weight="bold" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"/></style:style></office:styles></office:document-styles>`),
      'content.xml': strToU8(`<office:document-content ${ns}><office:automatic-styles><style:style style:name="T1" style:family="text"><style:text-properties style:text-underline-style="wave" style:text-underline-width="bold" style:text-underline-color="font-color"/></style:style><style:style style:name="T2" style:family="text"><style:text-properties style:text-underline-style="solid" style:text-underline-mode="skip-white-space" style:text-underline-color="font-color"/></style:style></office:automatic-styles><office:body><office:text><text:p><text:span text:style-name="T1">thick</text:span> <text:span text:style-name="T2">only words here</text:span> plain</text:p><text:p text:style-name="Green">green bold text</text:p></office:text></office:body></office:document-content>`) });
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'runlines.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: Buffer.from(runLinesOdt) });
    await page.waitForFunction(() => (document.querySelector('.tiptap')?.textContent ?? '').startsWith('thick'), null, { timeout: 30_000 });
    const runLines = await page.evaluate(() => {
      const u = [...document.querySelectorAll('.tiptap-host .tiptap p u')];
      const thick = u.find((e) => e.textContent === 'thick'), words = u.find((e) => e.textContent?.startsWith('only'));
      const lined = (el) => { for (let e = el; e && !e.matches('p'); e = e.parentElement) if (getComputedStyle(e).textDecorationLine.includes('underline')) return true; return false; };
      const pieces = words ? [...words.querySelectorAll('.rb')].map((e) => [e.textContent, lined(e)]) : [];
      const tc = thick && getComputedStyle(thick);
      return { thick: tc ? [tc.textDecorationStyle, tc.textDecorationThickness] : null, words: pieces, bare: words ? getComputedStyle(words).textDecorationLine : null };
    });
    check(runLines.thick?.[0] === 'wavy' && runLines.thick[1] !== 'auto' && runLines.bare === 'none'
      && runLines.words.length >= 5 && runLines.words.every(([t, l]) => l === /\S/.test(t)),
      `a run's own thick and words-only underline are drawn (${JSON.stringify(runLines)})`);
    const greenFrom = await page.evaluate(() => { let at = 0; document.querySelector('.tiptap-host .tiptap').editor.state.doc.forEach((n, off, i) => { if (i === 1) at = off + 1; }); return at; });
    await page.focus('.tiptap-host .tiptap');
    await page.evaluate((from) => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from, to: from + 5 }), greenFrom);
    await page.click('[data-cmd="fontColor"] .color-chevron');
    const colorShown = await page.evaluate(() => ({ cell: document.querySelector('.color-dropdown .color-cell.active')?.getAttribute('title') ?? null,
      auto: !!document.querySelector('.color-dropdown .color-automatic.active') }));
    await page.keyboard.press('Escape');
    check(colorShown.cell === '#00B050' && !colorShown.auto, `the font colour button shows the paragraph style's colour (${JSON.stringify(colorShown)})`);
    // Thick from the underline menu on "plain".
    const plainAt = await page.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; let at = 0;
      ed.state.doc.descendants((n, pos) => { if (n.isText && n.text.includes('plain')) at = pos + n.text.indexOf('plain'); }); return at; });
    await page.evaluate((from) => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from, to: from + 5 }), plainAt);
    await page.click('button[data-cmd="underlineMenu"]');
    await page.locator('.ribbon-menu.line-menu [role="menuitemcheckbox"]:not([data-line-style])').first().click();
    const thickSet = await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.getAttributes('underline'));
    check(thickSet.lineBold === true, `the underline menu sets a thick line (${JSON.stringify(thickSet)})`);
    // Ctrl+B on plain text, then F4 on the bold style's text takes its bold off.
    await page.keyboard.press('Escape');
    await page.focus('.tiptap-host .tiptap');
    await page.evaluate((from) => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from, to: from + 5 }), plainAt);
    await page.keyboard.press(`${MOD}+b`);
    await page.evaluate((from) => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from, to: from + 5 }), greenFrom);
    await page.keyboard.press('F4');
    const repeated = await page.evaluate(() => ({ bold: document.querySelector('button[data-cmd="bold"]')?.classList.contains('active'),
      weight: getComputedStyle(document.querySelectorAll('.tiptap-host .tiptap p')[1].querySelector('span') ?? document.querySelectorAll('.tiptap-host .tiptap p')[1]).fontWeight }));
    check(repeated.bold === false && Number(repeated.weight) < 600, `F4 after Ctrl+B toggles the style's bold off (${JSON.stringify(repeated)})`);

    // The underline menu, the effects button and the Character dialog show what a style draws:
    // its thick red dotted line, small caps and outline. Thick off keeps the style's dotted red
    // line; As typed takes the style's small caps off with the run's off; one undo each.
    const shownOdt = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'),
      'styles.xml': strToU8(`<office:document-styles ${ns} xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:styles><style:style style:name="Drawn" style:family="paragraph"><style:text-properties style:text-underline-style="dotted" style:text-underline-width="bold" style:text-underline-color="#FF0000" fo:font-variant="small-caps" style:text-outline="true"/></style:style></office:styles></office:document-styles>`),
      'content.xml': strToU8(`<office:document-content ${ns}><office:body><office:text><text:p text:style-name="Drawn">drawn text here</text:p><text:p>plain</text:p></office:text></office:body></office:document-content>`) });
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'shown.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: Buffer.from(shownOdt) });
    await page.waitForFunction(() => (document.querySelector('.tiptap')?.textContent ?? '').startsWith('drawn'), null, { timeout: 30_000 });
    await page.focus('.tiptap-host .tiptap');
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from: 1, to: 6 }));
    const shownState = () => page.evaluate(() => {
      const p = document.querySelector('.tiptap-host .tiptap p');
      // The first word, "drawn", the selection: the element its text sits in.
      const c = getComputedStyle(p.firstChild?.nodeType === 3 ? p : p.firstElementChild);
      return { line: [c.textDecorationStyle, c.textDecorationThickness, c.textDecorationColor], variant: c.fontVariantCaps,
        effects: !!document.querySelector('button[data-cmd="textEffects"]')?.classList.contains('active') };
    });
    await page.click('button[data-cmd="underlineMenu"]');
    const menuThick = await page.locator('.ribbon-menu.line-menu [role="menuitemcheckbox"]:not([data-line-style])').first().getAttribute('aria-checked');
    const menuDotted = await page.locator('.ribbon-menu.line-menu [data-line-style="dotted"]').getAttribute('aria-checked');
    const shownBefore = await shownState();
    await page.locator('.ribbon-menu.line-menu [role="menuitemcheckbox"]:not([data-line-style])').first().click();
    const thinned = await shownState();
    check(menuThick === 'true' && menuDotted === 'true' && shownBefore.effects && shownBefore.line[0] === 'dotted' && thinned.line[0] === 'dotted'
      && thinned.line[1] !== shownBefore.line[1] && thinned.line[2] === shownBefore.line[2],
      `the underline menu shows a style's thick line and takes thick off keeping its shape and colour (${JSON.stringify([menuThick, menuDotted, shownBefore, thinned])})`);
    await page.keyboard.press(`${MOD}+d`);
    const dlg = page.locator('dialog[open][aria-label="Character"]');
    await dlg.waitFor({ timeout: 10_000 });
    const dialogShown = await dlg.evaluate((d) => ({ case: d.querySelectorAll('select')[2]?.value,
      checks: [...d.querySelectorAll('input[type=checkbox]')].slice(0, 6).map((i) => [i.nextElementSibling?.textContent, i.checked]) }));
    await dlg.locator('select').nth(2).selectOption('');
    await dlg.getByRole('button', { name: 'OK', exact: true }).click();
    const caseOff = await shownState();
    await page.keyboard.press(`${MOD}+z`);
    const caseBack = await shownState();
    check(dialogShown.case === 'smallCaps' && dialogShown.checks.some(([t, on]) => t === 'Thick' && on === false)
      && caseOff.variant === 'normal' && caseBack.variant === 'small-caps' && caseBack.line[1] === thinned.line[1],
      `the Character dialog shows a style's small caps and the run's thin line; As typed takes the case off, one undo (${JSON.stringify([dialogShown, caseOff, caseBack])})`);
    // The strikethrough menu marks the shape the text shows: double on "drawn", mixed over "drawn text".
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from: 1, to: 6 }));
    await page.locator('.rb-menu-wrap:has(button[data-cmd="strike"]) button').nth(1).click();
    await page.locator('.ribbon-menu.line-menu [data-line-style="double"]').click();
    const strikeShown = async (to) => {
      await page.evaluate((to) => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from: 1, to }), to);
      await page.locator('.rb-menu-wrap:has(button[data-cmd="strike"]) button').nth(1).click();
      const v = await page.evaluate(() => ['solid', 'double'].map((s) => document.querySelector(`.ribbon-menu.line-menu [data-line-style="${s}"]`)?.getAttribute('aria-checked')));
      await page.keyboard.press('Escape');
      return v;
    };
    const strikeOne = await strikeShown(6), strikeMixed = await strikeShown(11);
    await page.focus('.tiptap-host .tiptap');
    await page.keyboard.press(`${MOD}+z`);
    check(JSON.stringify(strikeOne) === '["false","true"]' && JSON.stringify(strikeMixed) === '["false","mixed"]',
      `the strikethrough menu marks the double line, mixed over a plain run too (${JSON.stringify([strikeOne, strikeMixed])})`);

    // Text effects from the ribbon's menu: a gallery tile, then an outline colour, then all
    // cleared; a misspelled word keeps its outline under the squiggle.
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      ed.commands.setContent('<p lang="en-US">Some mispeled words.</p>');
      ed.commands.selectAll();
    });
    const fxOf = () => page.evaluate(() => {
      const a = document.querySelector('.tiptap-host .tiptap').editor.getAttributes('textStyle');
      return { color: a.color ?? null, textOutline: a.textOutline ?? null, textShadow: a.textShadow ?? null, textGlow: a.textGlow ?? null };
    });
    await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await page.click('[data-cmd="textEffects"]');
    await page.locator('.ribbon-menu .fx-tile').first().click();
    const tiled = await fxOf();
    await page.click('[data-cmd="textEffects"]');
    await page.click('[data-cmd="textEffects-outline"]');
    await page.locator('.ribbon-menu .fx-swatch[title="#4472C4"]').click();
    const rimmed = await fxOf();
    // A page's setting leaves the menu open on that page, the swatch marked.
    const stays = () => page.evaluate(() => !!document.querySelector('.ribbon-menu .fx-weight'));
    const keptOpen = [await stays(), await page.evaluate(() => document.querySelector('.ribbon-menu .fx-swatch.selected')?.title === '#4472C4')];
    await page.click('[data-cmd="textEffects"]');
    // Focused, or the DOM keeps the whole text selected and the word is drawn in selection colours.
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().focus().setTextSelection(1).run());
    // The misspelled word's pixels in the outline's blue and in near-black ink.
    const wordInk = () => page.waitForFunction(() => {
      const host = document.querySelector('.tiptap-host .tiptap');
      return [...CSS.highlights.get('spell-error') ?? []].some((r) => host.contains(r.startContainer))
        || document.querySelector('.pm-highlight-cover[data-highlight="spell-error"]');
    }, null, { timeout: 30_000 }).then(async () => {
      const box = await page.evaluate(() => {
        const host = document.querySelector('.tiptap-host .tiptap');
        // By its text: WebKit draws the squiggle over shadowed text as a cover, not a highlight.
        const text = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = text.nextNode()) && !node.data.includes('mispeled'));
        const range = document.createRange();
        if (node) { range.setStart(node, node.data.indexOf('mispeled')); range.setEnd(node, node.data.indexOf('mispeled') + 8); }
        node?.parentElement.scrollIntoView({ block: 'center' });
        const r = range.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      if (!box.width) return null;
      const png = (await page.screenshot({ clip: box })).toString('base64');
      return page.evaluate(async (png) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, img.width, img.height).data;
        let blue = 0, dark = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 2] > 150 && d[i] < 120 && d[i + 1] < 160) blue++;
          if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) dark++;
        }
        return { blue, dark };
      }, png);
    }, () => null);
    const rimInk = await wordInk();
    // A plain outline's hollow letter keeps its ring in the text colour under the squiggle.
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().selectAll()
      .setMark('textStyle', { textOutline: null, textShadow: null, outline: true }).setTextSelection(1).run());
    const hollowInk = await wordInk();
    // An effect paints the same with and without the squiggle over it, and the squiggle beside
    // it no heavier than beside plain text: no engine's shadows land twice or round the wave.
    const squiggleInk = async () => {
      await page.waitForTimeout(600);
      const box = await page.waitForFunction(() => {
        const host = document.querySelector('.tiptap-host .tiptap');
        const marked = [...CSS.highlights.get('spell-error') ?? []].some((r) => host.contains(r.startContainer) && r.startContainer.isConnected)
          || document.querySelector('.pm-highlight-cover[data-highlight="spell-error"]');
        const text = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = text.nextNode()) && !node.data.includes('mispeled'));
        if (!marked || !node) return null;
        node.parentElement.scrollIntoView({ block: 'center' });
        const range = document.createRange();
        range.setStart(node, node.data.indexOf('mispeled'));
        range.setEnd(node, node.data.indexOf('mispeled') + 8);
        const r = range.getBoundingClientRect();
        return { x: r.x - 12, y: r.y - 12, width: r.width + 24, height: r.height + 24 };
      }, null, { timeout: 30_000 }).then((h) => h.jsonValue(), () => null);
      if (!box) return null;
      const ink = async () => page.evaluate(async (png) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, img.width, img.height).data, half = img.width * 4 * Math.floor(img.height / 2);
        const sum = (from, to) => { let s = 0; for (let i = from; i < to; i += 4) s += 765 - d[i] - d[i + 1] - d[i + 2]; return s; };
        return { upper: sum(0, half), lower: sum(half, d.length) };
      }, (await page.screenshot({ clip: box })).toString('base64'));
      const on = await ink();
      await page.addStyleTag({ content: '.pm-highlight-cover { visibility: hidden !important; } ::highlight(spell-error) { text-decoration: none !important; }' });
      await page.evaluate(() => { window.__spell = CSS.highlights.get('spell-error'); CSS.highlights.delete('spell-error'); });
      const off = await ink();
      await page.evaluate(() => {
        CSS.highlights.set('spell-error', window.__spell);
        document.head.lastElementChild.remove();
      });
      return { upper: +(on.upper / Math.max(1, off.upper)).toFixed(3), wave: on.lower - off.lower };
    };
    const overlaid = {};
    for (const [fx, attrs] of Object.entries({
      plain: {},
      glow: { textGlow: { color: '#FFC000', alpha: 0.6, radiusPt: 8 } },
      shadow: { textShadow: { color: '#000000', alpha: 0.4, dxPt: 2, dyPt: 2, blurPt: 4 } },
      outline: { textOutline: { color: '#4472C4', widthPt: 1 } },
    })) {
      await page.evaluate((attrs) => document.querySelector('.tiptap-host .tiptap').editor.chain().selectAll()
        .setMark('textStyle', { color: null, textOutline: null, textShadow: null, textGlow: null, outline: null, fontSize: '28pt', ...attrs })
        .setTextSelection(1).run(), attrs);
      overlaid[fx] = await squiggleInk();
    }
    const waveOf = overlaid.plain?.wave ?? 0;
    check(waveOf > 0 && Object.values(overlaid).every((o) => o && Math.abs(o.upper - 1) < 0.03 && o.wave > 0 && o.wave < waveOf * 1.3),
      `a text effect paints the same under the squiggle, which is drawn no heavier than beside plain text (${JSON.stringify(overlaid)})`);
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent('<p lang="en-US">Some mispeled words.</p>'));
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.selectAll());
    // A custom colour from the panel's own page, and a typed weight clamped to the model's limit.
    await page.click('[data-cmd="textEffects"]');
    await page.click('[data-cmd="textEffects-outline"]');
    await page.click('.ribbon-menu .fx-more');
    await page.fill('.ribbon-menu .custom-color-hex', '#12ab34');
    await page.press('.ribbon-menu .custom-color-hex', 'Enter');
    const mixed = (await fxOf()).textOutline;
    keptOpen.push(await stays());
    await page.fill('.ribbon-menu .fx-weight input', '25');
    await page.press('.ribbon-menu .fx-weight input', 'Enter');
    const weighed = (await fxOf()).textOutline;
    keptOpen.push(await stays(), await page.evaluate(() => !!document.activeElement?.closest('.ribbon-menu')));
    // The glow page: a size started from no glow takes the defaults, each later setting keeps the rest.
    await page.click('.ribbon-menu .fx-back');
    await page.click('[data-cmd="textEffects-glow"]');
    const glowBox = async (box, value) => {
      await page.fill(`.ribbon-menu .${box} input`, value);
      await page.press(`.ribbon-menu .${box} input`, 'Enter');
      return (await fxOf()).textGlow;
    };
    const glows = [await glowBox('fx-glow-size', '80'), await glowBox('fx-glow-alpha', '33')];
    await page.locator('.ribbon-menu .fx-swatch[title="#C00000"]').click();
    glows.push((await fxOf()).textGlow);
    keptOpen.push(await page.evaluate(() => !!document.querySelector('.ribbon-menu .fx-glow-alpha')));
    await page.click('[data-cmd="textEffects"]');
    await page.click('[data-cmd="textEffects"]');
    await page.click('[data-cmd="textEffects-clear"]');
    const cleared = await fxOf();
    check(!!tiled.textShadow && tiled.color === '#000000' && rimmed.textOutline?.color === '#4472C4' && !!rimmed.textShadow
      && mixed?.color === '#12AB34' && weighed?.widthPt === 20 && weighed?.color === '#12AB34' && keptOpen.every(Boolean)
      && JSON.stringify(glows) === JSON.stringify([{ color: '#4472C4', alpha: 0.4, radiusPt: 40 }, { color: '#4472C4', alpha: 0.67, radiusPt: 40 }, { color: '#C00000', alpha: 0.67, radiusPt: 40 }])
      && !cleared.textOutline && !cleared.textShadow && !cleared.textGlow && !!rimInk && rimInk.blue > 5 && rimInk.dark > 5 && hollowInk?.dark > 5,
      `the text effects menu sets a tile, an outline colour, a custom colour, a typed weight and a glow's size, transparency and colour, staying open for them, and clears them, and a misspelled word keeps its outline, a plain one too (${JSON.stringify({ tiled, rimmed, mixed, weighed, glows, keptOpen, cleared, rimInk, hollowInk })})`);

    const priorDoc = await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.getJSON());
    // Pagination settles on any document: each layout-dependent feature (an index's and a
    // reference's page numbers, notes, frames beside a table, kept and cantSplit blocks,
    // page breaks) pushed through every stretch of a page by filler lines, the spinner clears
    // and the passes announce a handful of layouts, not a cycle running into the hard bound.
    await page.evaluate(() => {
      window.__layouts = 0;
      document.addEventListener('pm-pagecount', () => { window.__layouts++; }, true);
    });
    const edgeDoc = (fill) => page.evaluate((fill) => {
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore. ';
      const t = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
      const p = (content, attrs) => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content });
      const img = (width, height, wrap) => ({ type: 'image', attrs: { src: png, width, height, wrap } });
      const cell = (content, w) => ({ type: 'tableCell', attrs: { colwidth: [w] }, content });
      const warn = (i) => ({ type: 'table', content: [{ type: 'tableRow', attrs: { cantSplit: true }, content: [
        cell([p([img(50, 44, 'inline')]), p([t('WARNING!')])], 160),
        cell([p([t(`Maintenance step ${i}: ${lorem.repeat(2)}`)]),
          { type: 'bulletList', content: [{ type: 'listItem', content: [p([t(lorem)])] }] }], 560),
      ] }] });
      // A side frame as wide as the column, which leaves a table beside it no room.
      const root = document.querySelector('.tiptap-host .tiptap'), cs = getComputedStyle(root);
      const col = Math.floor(root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
      const content = [{ type: 'tableOfContents', attrs: { index: 'toc' } }];
      for (let k = 0; k < fill; k++) content.push(p([t(`filler ${k}`)]));
      const notes = [];
      for (let i = 0; i < 4; i++) {
        notes.push({ type: 'note', attrs: { id: `n${i}`, kind: 'footnote', text: '' }, content: [t(`Note ${i} ${lorem}`)] });
        content.push({ type: 'heading', attrs: { level: 1 }, content: [t(`Chapter ${i}`, [{ type: 'bookmark', attrs: { name: `c${i}` } }])] },
          p([t('See page '), { type: 'crossRef', attrs: { name: `c${(i + 1) % 4}`, kind: 'bookmark', format: 'page' } },
            t(` ${lorem}`), { type: 'noteRef', attrs: { id: `n${i}`, kind: 'footnote', text: '' } }, t(lorem)]),
          p([{ type: 'textBox', attrs: { width: col - 1, height: 60 + 10 * i, wrap: 'right', wrapDist: 0 }, content: [p([t('box')])] }]), warn(i), p([]), warn(i + 10),
          p([t(`kept ${lorem}`)], { keepNext: true }), p([img(200, 150, i % 2 ? 'left' : 'right'), t(lorem.repeat(3))]),
          { type: 'heading', attrs: { level: 2, breakBefore: i % 2 ? 'page' : null }, content: [t(`Section ${i}`)] },
          p([t(lorem.repeat(4))]));
      }
      content.push({ type: 'noteSection', content: notes });
      window.__layouts = 0;
      document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content });
    }, fill);
    const edgeSettles = () => page.evaluate(async () => {
      const t0 = performance.now();
      let last = -1, quietSince = performance.now();
      while (performance.now() - t0 < 30_000) {
        await new Promise((r) => setTimeout(r, 100));
        if (window.__layouts !== last || document.querySelector('.busy .spinner')) { last = window.__layouts; quietSince = performance.now(); }
        else if (performance.now() - quietSince > 1500) return { layouts: last, ms: Math.round(quietSince - t0) };
      }
      return { layouts: window.__layouts, ms: -1 };
    });
    const unsettled = [];
    for (let fill = 0; fill < 44; fill += 4) {
      await edgeDoc(fill);
      const r = await edgeSettles();
      if (r.ms < 0 || r.layouts > 12) unsettled.push(`${fill} filler lines: ${r.layouts} layouts${r.ms < 0 ? ', still running' : ''}`);
    }
    check(unsettled.length === 0, `pagination settles and the spinner clears on every on-the-edge document${unsettled.length ? ` (${unsettled.join('; ')})` : ''}`);
    // The document from before, saved, so the reload below opens it and not an edge case.
    await page.evaluate((doc) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(doc), priorDoc);
    await page.waitForTimeout(1500);

    // The page grid: every cell is a fixed window of exactly its own page, and the caret —
    // drawn only by the focused view, clipped to its cell — follows whatever moves it.
    // Last, since it replaces the document and the zoom with its own.
    await page.evaluate(() => localStorage.setItem('edentext-page-columns', '3'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.page-cell', { timeout: 15_000 });
    await page.evaluate(() => {
      const text = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. ';
      document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: Array.from({ length: 300 },
        (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `${i + 1}. ${text.repeat(1 + (i % 4))}` }] })) });
    });
    // The caret's page is followed a task after the content lands, behind the layout:
    // a scroll written before that is one it undoes.
    await settle(page, true);
    const gridPages = await settled();
    const gridState = (scrolledAway) => page.evaluate((scrolledAway) => {
      const bad = [];
      const near = (a, b) => Math.abs(a - b) < 1.5;
      const sheetAt = (c) => {
        const r = c.getBoundingClientRect();
        return [...c.querySelectorAll('.page-sheet')].findIndex((s) => {
          const q = s.getBoundingClientRect();
          return near(q.top, r.top) && near(q.left, r.left) && near(q.width, r.width) && near(q.height, r.height);
        }) + 1;
      };
      const live = [...document.querySelectorAll('.page-cell:not(.empty)')];
      const pages = live.map(sheetAt);
      if (pages.includes(0)) bad.push(`a cell shows no whole page (${pages})`);
      if (new Set(pages).size !== pages.length) bad.push(`a page shows twice (${pages})`);
      // Every row whose pages the viewport shows, even a sliver of, has them in cells. The
      // gap below a row shows no page, and the canvas height is rounded, so a row the
      // scroller's top edge meets to within a pixel is not on screen.
      const scroller = document.querySelector('.editor-panes.grid > .editor').getBoundingClientRect();
      const canvas = document.querySelector('.grid-canvas').getBoundingClientRect();
      const total = +/of (\d+)/.exec(document.querySelector('.statusbar').textContent)[1];
      const cols = 3, rowH = canvas.height / Math.ceil(total / cols), pageH = live[0]?.getBoundingClientRect().height ?? rowH;
      for (let row = 0; row * cols < total && canvas.top + row * rowH < scroller.bottom - 1; row++) {
        if (canvas.top + row * rowH + pageH <= scroller.top + 1) continue;
        for (let p = row * cols + 1; p <= Math.min(total, row * cols + cols); p++)
          if (!pages.includes(p)) bad.push(`page ${p} on screen has no cell (${pages})`);
      }
      // The scroll ends with the canvas, less the scroller's own padding: no empty row below it.
      const el = document.querySelector('.editor-panes.grid > .editor'), sheet = document.querySelector('.grid-canvas');
      const past = el.scrollHeight - sheet.offsetTop - sheet.offsetHeight;
      if (past > pageH / 2) bad.push(`the grid scrolls ${Math.round(past)}px past its last row`);
      const cell = document.activeElement?.closest('.page-cell');
      const sel = getSelection();
      if (!cell || !sel.rangeCount) return [...bad, 'no cell has the focus'];
      // Measured in the text: a range between elements measures the spacer before it.
      let node = sel.focusNode, offset = sel.focusOffset;
      const widget = (n) => n?.nodeType === 1 && n.contentEditable === 'false';
      while (node.nodeType === 1 && node.childNodes.length) {
        const kids = node.childNodes;
        const after = offset < kids.length && !(offset > 0 && widget(kids[offset]) && !widget(kids[offset - 1]));
        node = after ? kids[offset] : kids[Math.min(offset, kids.length) - 1];
        offset = after ? 0 : node.nodeType === 3 ? node.length : node.childNodes.length;
      }
      const range = document.createRange();
      range.setStart(node, offset);
      let rect = range.getClientRects()[0];
      if (!rect || !(rect.top || rect.bottom)) rect = (node.nodeType === 1 ? node : node.parentElement).getBoundingClientRect();
      const y = (rect.top + rect.bottom) / 2;
      const r = cell.getBoundingClientRect();
      const drawn = y >= r.top - 1 && y <= r.bottom + 1 && rect.left >= r.left - 1 && rect.left <= r.right + 1;
      const page = [...cell.querySelectorAll('.page-sheet')].findIndex((s) => {
        const q = s.getBoundingClientRect();
        return y >= q.top - 12 && y <= q.bottom + 12;
      }) + 1;
      if (!drawn && pages.includes(page)) bad.push(`the caret on page ${page} is clipped away in the cell of page ${sheetAt(cell)}`);
      const view = document.querySelector('.editor-panes.grid > .editor').getBoundingClientRect();
      if (!scrolledAway && (!drawn || y < view.top || y > view.bottom)) bad.push(`the caret is off screen (${Math.round(y)})`);
      return bad;
    }, scrolledAway);
    const gridFaults = [];
    // Layout settles over a few frames, so the invariant gets until the settle is over.
    const gridStep = async (label, scrolledAway = false) => {
      let faults = [];
      for (let i = 0; i < 6 && (i === 0 || faults.length); i++) {
        await page.waitForTimeout(350);
        faults = await gridState(scrolledAway);
      }
      for (const fault of faults) gridFaults.push(`${label}: ${fault}`);
      // Keys typed with no cell focused go to the browser, where Backspace leaves the page.
      if (faults.includes('no cell has the focus')) throw new Error(`the page grid lost the focus (${gridFaults.join('; ')})`);
    };
    const docEnd = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';
    const docStart = process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home';
    // Cells are recycled as the grid scrolls and re-aimed a while after it, so the click
    // waits until a cell on screen sits at the canvas's top left, where page 1 goes. Polled
    // from here: WebKit on macOS let a wait polled in the page time out with the cell in place.
    await page.evaluate(() => document.querySelector('.editor-panes.grid > .editor').scrollTo(0, 0));
    const pageOneCell = () => page.evaluate(() => {
      const view = document.querySelector('.editor-panes.grid > .editor').getBoundingClientRect();
      const canvas = document.querySelector('.grid-canvas').getBoundingClientRect();
      const r = [...document.querySelectorAll('.page-cell:not(.empty)')].map((c) => c.getBoundingClientRect())
        .find((q) => Math.abs(q.top - canvas.top) < 1.5 && Math.abs(q.left - canvas.left) < 1.5);
      return r && r.top >= view.top - 1 && r.top + r.height / 3 < view.bottom ? { x: r.left + r.width / 2, y: r.top + r.height / 3 } : null;
    });
    let firstCell = await pageOneCell();
    for (const until = Date.now() + 15_000; !firstCell && Date.now() < until; firstCell = await pageOneCell()) await page.waitForTimeout(100);
    if (!firstCell) {
      throw new Error(`no cell shows page 1 on screen: ${await page.evaluate(() => {
        const at = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.bottom].join(','); };
        return JSON.stringify({
          scrollTop: document.querySelector('.editor-panes.grid > .editor').scrollTop,
          view: at(document.querySelector('.editor-panes.grid > .editor')),
          canvas: at(document.querySelector('.grid-canvas')),
          cells: [...document.querySelectorAll('.page-cell:not(.empty)')].map(at),
        });
      })}`);
    }
    await page.mouse.click(firstCell.x, firstCell.y);
    await gridStep('click');
    // What the click hit and where it left the selection, for a failure on an engine
    // this machine cannot run.
    if (gridFaults.length) gridFaults.push(`click hit ${await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      const ed = document.querySelector('.tiptap').editor;
      const sel = getSelection();
      return JSON.stringify({
        hit: `${hit?.tagName}.${hit?.className}`.slice(0, 60), inCell: !!hit?.closest('.page-cell'),
        focus: `${document.activeElement?.tagName}.${document.activeElement?.className}`.slice(0, 60),
        head: ed.state.selection.head, size: ed.state.doc.content.size,
        domFocus: sel.focusNode ? `${sel.focusNode.nodeName}:${sel.focusOffset}` : null,
      });
    }, firstCell)}`);
    await page.keyboard.press(docEnd);
    await gridStep('document end');
    await page.keyboard.type('x');
    await gridStep('typing');
    await page.keyboard.press(docStart);
    await gridStep('document start');
    for (let i = 1; i <= 4; i++) {
      await page.keyboard.press('PageDown');
      await gridStep(`page down ${i}`);
    }
    for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowDown');
    await gridStep('arrow down');
    await page.keyboard.press(`${MOD}+Enter`);
    await gridStep('page break');
    await page.keyboard.press('Backspace');
    await gridStep('page break removed');
    await page.mouse.move(700, 500);
    for (let i = 1; i <= 3; i++) {
      await page.mouse.wheel(0, 600);
      await gridStep(`wheel ${i}`, true);
    }
    // A layout pass with the caret unmoved leaves where the reader scrolled to, short of
    // a scroll range that got shorter under it.
    const gridScroll = () => page.evaluate(() => {
      const el = document.querySelector('.editor-panes.grid > .editor');
      return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight, pages: document.querySelector('.statusbar').textContent.match(/Page \d+ of \d+/)?.[0], zoom: document.querySelector('.statusbar').textContent.match(/\d+%/)?.[0] };
    });
    const relayout = (space) => page.evaluate((space) => {
      const ed = document.querySelector('.tiptap').editor;
      ed.view.dispatch(ed.state.tr.setNodeMarkup(0, undefined, { ...ed.state.doc.child(0).attrs, spaceAfter: space }));
    }, space);
    // The wheel scrolls smoothly in Firefox, for longer than a grid step waits.
    let scrolledTo = await gridScroll();
    for (let was = NaN, i = 0; was !== scrolledTo.top && i < 20; i++) {
      was = scrolledTo.top;
      await page.waitForTimeout(150);
      scrolledTo = await gridScroll();
    }
    await relayout(40);
    await page.waitForTimeout(700);
    const afterLayout = await gridScroll();
    await relayout(null);
    await page.waitForTimeout(700);
    check(Math.abs(afterLayout.top - Math.min(scrolledTo.top, afterLayout.max)) < 2,
      `a layout pass in the page grid keeps the reader's scroll (${JSON.stringify(scrolledTo)} -> ${JSON.stringify(afterLayout)})`);
    await page.keyboard.type('y');
    await gridStep('typing after scrolling away');
    await page.keyboard.press('PageUp');
    await gridStep('page up');
    check(gridPages > 6 && gridFaults.length === 0,
      `the page grid shows each page in its own cell and the caret where it is (${gridPages} pages${gridFaults.length ? `: ${gridFaults.join('; ')}` : ''})`);

    // Cells off the caret's page catch up after a pause; one clicked at once catches up
    // first, so the click lands in the current document and every view ends up the same.
    await page.keyboard.type('caught up ');
    const otherCell = await page.evaluate(() => {
      const view = document.querySelector('.editor-panes.grid > .editor').getBoundingClientRect();
      const onScreen = (r) => r.top + r.height / 2 > view.top && r.top + r.height / 2 < view.bottom;
      const cell = [...document.querySelectorAll('.page-cell:not(.empty)')]
        .find((c) => !c.contains(document.activeElement) && onScreen(c.getBoundingClientRect()));
      const r = cell.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(otherCell.x, otherCell.y);
    await page.keyboard.type('Q');
    await page.waitForTimeout(2000);
    const gridViews = await page.evaluate(() => [...document.querySelectorAll('.page-cell .tiptap')].map((v) => v.textContent));
    // Case-blind: a typed sentence start is capitalized.
    // A failure names each cell that differs from the first and the text around where.
    const gridDiff = gridViews.flatMap((t, i) => {
      if (i && t === gridViews[0]) return [];
      let at = 0;
      while (at < t.length && t[at] === gridViews[0][at]) at++;
      return [`cell ${i} at ${at}: ${JSON.stringify(t.slice(Math.max(0, at - 20), at + 20))}`];
    });
    check(gridViews.length > 1 && gridViews.every((t) => t === gridViews[0]) && /caught up/i.test(gridViews[0]) && gridViews[0].includes('Q'),
      `every page-grid cell shows the edits after a pause, and a click right after typing lands in the current text${gridDiff.length > 1 || !/caught up/i.test(gridViews[0]) || !gridViews[0].includes('Q') ? ` (${gridViews.length} cells; ${gridDiff.join('; ')})` : ''}`);
  }

  if (inPart(2)) {
    // Dark theme: every menu each ribbon tab opens, a text box selected so its contextual
    // tab shows too. A glyph or label barely apart from what it sits on is a colour some
    // control fixed instead of taking the theme's (a popover's black, the shape gallery's).
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-theme', 'dark'); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });

    // Zooming out step by step leaves nothing of the page's earlier edges on the dark
    // backdrop: the scaled page's clip sits on fractional pixels, which Chromium kept painted.
    // Such a line goes once the pane is painted afresh; the page's shadow and number stay.
    await page.mouse.move(700, 500);
    await page.keyboard.down('Control');
    for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 60); await page.waitForTimeout(30); }
    await page.keyboard.up('Control');
    await page.waitForTimeout(600);
    const zoomed = (await page.screenshot()).toString('base64');
    await page.evaluate(async () => {
      const pane = document.querySelector('.editor'), { scrollTop, scrollLeft } = pane;
      const painted = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      pane.style.display = 'none';
      await painted();
      pane.style.display = '';
      pane.scrollTo(scrollLeft, scrollTop);
      await painted();
    });
    await page.waitForTimeout(500);
    const afresh = (await page.screenshot()).toString('base64');
    const stale = await page.evaluate(async (shots) => {
      const [a, b] = await Promise.all(shots.map(async (png) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      }));
      const pane = document.querySelector('.editor').getBoundingClientRect(), columns = [];
      for (let x = Math.ceil(pane.left); x < Math.floor(pane.right); x++) {
        let n = 0;
        for (let y = Math.ceil(pane.top); y < Math.floor(pane.bottom); y++) {
          const i = (y * a.width + x) * 4;
          if ([0, 1, 2].some((k) => Math.abs(a.data[i + k] - b.data[i + k]) > 2)) n++;
        }
        if (n > 20) columns.push(x);
      }
      return columns;
    }, [zoomed, afresh]);
    check(stale.length === 0, `zooming out leaves no line beside the page (${stale.length ? `at x ${stale.join(', ')}` : 'none'})`);
    await page.evaluate(() => localStorage.setItem('edentext-zoom', '100'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });

    await page.click('.tiptap');
    await page.keyboard.type('Contrast');
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.insertTextBox());
    const selectBox = () => page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      ed.state.doc.descendants((n, p) => { if (n.type.name === 'textBox') ed.commands.setNodeSelection(p); });
    });
    const lowContrast = (where) => page.evaluate(lowContrastIn, [where]);
    const contrastFaults = new Set();
    for (const tab of await page.$$eval('.ribbon-tab', (els) => els.map((e) => e.textContent.trim()))) {
      await selectBox();
      const button = page.locator('.ribbon-tab', { hasText: tab }).first();
      if (!(await button.isVisible())) continue;
      await button.click();
      (await lowContrast(tab)).forEach((f) => contrastFaults.add(f));
      const menus = await page.$$eval('.ribbon-body [aria-haspopup]', (els) =>
        els.map((e, i) => { e.dataset.contrastMenu = String(i); return e.offsetParent ? i : -1; }).filter((i) => i >= 0));
      for (const i of menus) {
        const trigger = page.locator(`[data-contrast-menu="${i}"]`);
        const label = await trigger.evaluate((e) => e.getAttribute('aria-label') || e.title || e.textContent.trim());
        try { await trigger.click({ timeout: 1500 }); } catch { continue; }
        (await lowContrast(`${tab} › ${label}`)).forEach((f) => contrastFaults.add(f));
        await page.keyboard.press('Escape');
        await page.mouse.click(5, 300);
      }
    }
    check(contrastFaults.size === 0, `the dark theme draws no menu glyph or label in a colour of its own${contrastFaults.size ? `: ${[...contrastFaults].slice(0, 8).join('; ')}` : ''}`);

    // Still dark, with every pane open that needs no session: each visible element whose
    // class ends in -pane sits on the ribbon's background and writes in its text colour, and
    // every other chrome root (.ui-zoom) or interface part on the page (.ui-dir) writes in it too.
    {
      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        localStorage.setItem('edentext-navigator', JSON.stringify({ open: true }));
        localStorage.setItem('edentext-markup-comment-place', 'pane');
        localStorage.setItem('edentext-markup-change-place', 'pane');
      });
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap', { timeout: 15_000 });
      await page.locator('.ribbon-tab', { hasText: 'Review' }).first().click();
      await page.click('.ribbon [data-cmd="accessibilityCheck"]');
      await selectBox();
      await page.locator('.ribbon-tab.contextual').first().click();
      await page.click('.ribbon [data-cmd="shapeAltText"]');
      // The panes leave the page a strip narrower than the paragraph: its first letter,
      // scrolled to that strip's middle, takes the right click, wherever an engine's own
      // scrolling into view would put the paragraph's centre.
      const at = await page.evaluate(() => {
        const p = document.querySelector('.tiptap p');
        p.scrollIntoView({ block: 'center' });
        const letter = () => {
          const range = document.createRange();
          const text = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode();
          range.setStart(text, 0);
          range.setEnd(text, 1);
          return range.getBoundingClientRect();
        };
        const pane = document.querySelector('.editor');
        const box = pane.getBoundingClientRect();
        pane.scrollLeft += letter().left - (box.left + box.width / 2);
        const r = letter();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, hit: !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.tiptap') };
      });
      await page.mouse.click(at.x, at.y, { button: 'right' });
      await page.waitForTimeout(400);
      const offPalette = await page.evaluate(() => {
        const ribbon = getComputedStyle(document.querySelector('.ribbon'));
        const out = [];
        const panes = [];
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const cs = getComputedStyle(el);
          const name = [...el.classList].find((c) => !c.startsWith('svelte-'));
          if ([...el.classList].some((c) => c.endsWith('-pane'))) {
            panes.push(name);
            if (cs.backgroundColor !== ribbon.backgroundColor) out.push(`${name} background ${cs.backgroundColor}`);
          }
          if (el.matches('.ui-zoom, .ui-dir') && !el.matches('.toolbar-region') && cs.color !== ribbon.color) out.push(`${name} text ${cs.color}`);
        }
        return { out, panes };
      });
      await page.keyboard.press('Escape');
      check(at.hit && offPalette.panes.length >= 5 && offPalette.out.length === 0,
        `every pane and chrome part takes the ribbon's colours in the dark theme (${at.hit ? '' : 'the right click missed the text; '}${offPalette.panes.join(', ')})${offPalette.out.length ? `: ${offPalette.out.slice(0, 8).join('; ')}` : ''}`);
    }

    // AllBlack paints the sheet dark: a table line left automatic or set in plain black draws
    // in the page text colour, a diagonal too, while a red one stays red; the light theme
    // keeps black, and neither moves a cell by a fraction of a pixel.
    {
      const autoLines = async (theme) => {
        await page.evaluate((t) => { localStorage.clear(); localStorage.setItem('edentext-theme', t); }, theme);
        await page.reload({ waitUntil: 'load' });
        await page.waitForSelector('.tiptap', { timeout: 15_000 });
        const cell = (attrs, text) => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
        await page.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(d), { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [
          cell({}, 'auto'), cell({ borderTop: '1.5pt solid #FF0000' }, 'red'), cell({ borderTop: '1.5pt dashed #000000', diagonalDown: '0.5pt solid #000000' }, 'black')] }] }] });
        await page.waitForTimeout(500);
        return page.evaluate(() => {
          const td = (t) => [...document.querySelectorAll('.tiptap-host .tiptap td')].find((e) => e.textContent.trim() === t);
          const text = getComputedStyle(document.querySelector('.tiptap-host .tiptap')).color;
          const top = (t) => getComputedStyle(td(t)).borderTopColor;
          const diag = decodeURIComponent(getComputedStyle(td('black')).backgroundImage).match(/stroke='([^']+)'/)?.[1];
          const box = ['auto', 'red', 'black'].map((t) => { const r = td(t).getBoundingClientRect(); return `${r.width.toFixed(2)}x${r.height.toFixed(2)}`; }).join(' ');
          return { text, auto: top('auto'), red: top('red'), black: top('black'), diag, box };
        });
      };
      const dark = await autoLines('allBlack');
      const light = await autoLines('light');
      check(dark.text !== 'rgb(0, 0, 0)' && dark.auto === dark.text && dark.black === dark.text && dark.diag?.toUpperCase() === '#E6EDF3'
        && dark.red === 'rgb(255, 0, 0)' && light.auto === 'rgb(0, 0, 0)' && light.black === 'rgb(0, 0, 0)' && light.diag === '#000000'
        && light.red === 'rgb(255, 0, 0)' && dark.box === light.box,
        `allBlack draws automatic and black table lines in the page text colour, red stays red, light keeps black (${JSON.stringify({ dark, light })})`);
    }

    // The AI assistant against a mocked provider. Switched off, none of it shows and nothing
    // goes out; switched on, a chat turn's tool call lands as the assistant's tracked change,
    // a rewrite replaces the selection, and drafting opens the chat with /draft.
    let aiRequests = 0;
    const aiFailed = [];
    page.on('requestfailed', (r) => { if (r.url().includes('mock.test')) aiFailed.push(`${r.method()} ${r.url()}: ${r.failure()?.errorText}`); });
    await page.route('http://mock.test/**', async (route) => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      aiRequests++;
      const body = JSON.parse(route.request().postData() ?? '{}');
      const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;
      const reply = body.messages?.at(-1)?.role === 'tool' ? { content: '<p>Done.</p>' }
        : body.tools ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'replace_text', arguments: '{"paragraph":1,"find":"quick","replace":"slow"}' } }] }
        : { content: '<p>A slow fox.</p>' };
      await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse(reply) });
    });
    // On by default; switched off and stored, as a user would.
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false })); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await page.click('.tiptap');
    await page.keyboard.type('The quick fox');
    await page.click('.tiptap', { button: 'right' });
    await page.hover('.cm-item[aria-haspopup]');
    const offMenu = await page.$eval('.cm-item[aria-haspopup]', (e) => ({ disabled: e.getAttribute('aria-disabled'), hint: e.title, sub: !!document.querySelector('.cm-sub') }));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Alt+i');
    check(!(await page.$('[data-cmd="aiPane"]')) && !(await page.$('.ai-pane')) && offMenu.disabled === 'true' && /Settings/.test(offMenu.hint) && !offMenu.sub
      && aiRequests === 0,
    `with the assistant off, no AI button or window shows, the menu's AI entry is greyed with a hint, and nothing is sent (${JSON.stringify(offMenu)})`);

    await page.waitForFunction(() => (localStorage.getItem('edentext-doc') ?? '').includes('quick'), null, { timeout: 15_000 });
    await page.evaluate(() => localStorage.setItem('edentext-ai', JSON.stringify({ enabled: true, provider: 'openai', endpoint: 'http://mock.test/v1', apiKey: '', model: 'm' })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 15_000 });
    await page.click('[data-cmd="aiPane"]');
    await page.fill('.ai-pane textarea', 'Make it slow');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.tiptap [data-insertion]', { timeout: 15_000 }).catch(() => {});
    const tracked = await page.evaluate(() => ({
      ins: document.querySelector('.tiptap [data-insertion]')?.textContent,
      del: document.querySelector('.tiptap [data-deletion]')?.textContent,
      author: document.querySelector('.tiptap [data-insertion]')?.getAttribute('data-rev-author'),
    }));
    // A failure says whether the mock was reached and what the pane shows.
    if (tracked.ins !== 'slow') Object.assign(tracked, { requests: aiRequests, failed: aiFailed,
      pane: await page.evaluate(() => document.querySelector('.ai-pane')?.textContent?.replace(/\s+/g, ' ').slice(-200)) });
    check(tracked.ins === 'slow' && tracked.del === 'quick' && tracked.author === 'AI',
      `a chat turn's edit is the assistant's tracked change (${JSON.stringify(tracked)})`);
    await page.waitForSelector('.ai-pane .tool', { timeout: 5_000 }).catch(() => {});
    check(!!(await page.$('.ai-pane .tool')), 'the pane lists what the assistant changed');

    await page.click('.tiptap');
    await page.keyboard.press(`${MOD}+a`);
    await page.click('.tiptap', { button: 'right' });
    await page.hover('.cm-item[aria-haspopup]');
    await page.locator('.cm-sub .cm-item', { hasText: 'Shorten' }).click();
    await page.locator('.ai-pane .act', { hasText: 'Replace' }).last().click({ timeout: 10_000 }).catch(() => {});
    const rewritten = await page.evaluate(() => document.querySelector('.tiptap')?.textContent);
    const paneEnd = rewritten === 'A slow fox.' ? '' : await page.evaluate(() => document.querySelector('.ai-pane .messages')?.textContent?.replace(/\s+/g, ' ').slice(-200));
    check(rewritten === 'A slow fox.', `a rewrite from the menu's AI submenu runs in the chat and replaces the selection (${rewritten}${paneEnd ? `; pane: ${paneEnd}` : ''})`);

    await page.click('.tiptap');
    await page.keyboard.press(`${MOD}+a`);
    await page.click('.tiptap', { button: 'right' });
    await page.hover('.cm-item[aria-haspopup]');
    await page.locator('.cm-sub .cm-item', { hasText: 'Translate' }).click();
    const offered = await page.locator('.ai-pane .menu button').allTextContents().catch(() => []);
    await page.locator('.ai-pane .menu button', { hasText: 'Deutsch' }).click({ timeout: 5_000 }).catch(() => {});
    const asked = await page.locator('.ai-pane .msg.user').last().textContent().catch(() => null);
    check(offered.some((l) => l.includes('Deutsch')) && asked?.trim() === '/translate Deutsch',
      `Translate from the menu lists the languages, and one sends at once (${offered.length} offered, sent ${JSON.stringify(asked)})`);

    await page.click('.tiptap');
    await page.keyboard.press('Alt+i');
    const prefill = await page.locator('.ai-pane textarea').inputValue().catch(() => null);
    check(prefill === '/draft ', `Alt+I opens the chat with /draft (${JSON.stringify(prefill)})`);

    // The right-click menu on objects: a picture and a text box itself get their object menu,
    // the text in a box the text menu, a cell the table commands, a formula and an index theirs;
    // Ctrl+Alt+M comments the word at the caret.
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-user-name', 'Test Autor'); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await page.evaluate(() => {
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
      const cell = (text) => ({ type: 'tableCell', content: [p(text)] });
      document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Picture ' }, { type: 'image', attrs: { src: png, width: 120, height: 80 } }] },
        { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 240, height: 90 }, content: [p('Boxed words')] }] },
        { type: 'table', content: [{ type: 'tableRow', content: [cell('one'), cell('two')] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Formula ' }, { type: 'formula', attrs: { latex: 'x^2', display: false } }] },
        { type: 'tableOfContents', attrs: { index: 'toc' } },
      ] });
    });
    const menuOn = async (selector, position) => {
      await page.keyboard.press('Escape');
      await page.click(selector, { button: 'right', ...(position ? { position } : {}) });
      await page.waitForSelector('.cm-menu', { timeout: 5_000 }).catch(() => {});
      return page.$$eval('.cm-menu > .cm-item .cm-label, .cm-menu > .cm-subwrap > .cm-item .cm-label', (l) => l.map((e) => e.textContent));
    };
    const onPicture = await menuOn('.tiptap .image-node img');
    const onBox = await menuOn('.tiptap .textbox-node', { x: 2, y: 2 });
    const inBox = await menuOn('.tiptap .textbox-content p');
    const onFormula = await menuOn('.tiptap .formula');
    const onIndex = await menuOn('.tiptap .toc');
    // Last: a caret in the cell shows the table bar, which covers a line next to the table here.
    const inCell = await menuOn('.tiptap td p');
    await page.keyboard.press('Escape');
    check(onPicture.includes('Wrap Text') && onPicture.includes('Edit Alt Text…') && onPicture.includes('Paste'),
      `a picture's right-click opens its object menu (${onPicture.join(', ')})`);
    check(onBox.includes('Wrap Text') && onBox.includes('Edit Alt Text…') && onBox.includes('Paste'), `a text box's frame opens its object menu (${onBox.join(', ')})`);
    check(inBox.includes('Paste') && !inBox.includes('Wrap Text'), `the text in a box opens the text menu (${inBox.join(', ')})`);
    check(inCell.includes('Insert') && inCell.includes('Merge cells'), `a table cell's menu has the table commands (${inCell.join(', ')})`);
    check(onFormula.includes('Edit Formula…'), `a formula's menu offers to edit it (${onFormula.join(', ')})`);
    check(onIndex.includes('Update entire index') && onIndex.includes('Delete Index'), `an index's menu offers to update and delete it (${onIndex.join(', ')})`);
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap').editor;
      let at = 0;
      ed.state.doc.descendants((n, pos) => { if (n.text === 'one') at = pos + 3; });
      ed.commands.focus(at);
    });
    await page.keyboard.press(`${MOD}+Alt+m`);
    const quoted = await page.waitForSelector('.quote', { timeout: 5_000 }).then((q) => q.textContent()).catch(() => null);
    check(quoted?.trim() === 'one', `Ctrl+Alt+M at the caret comments the word there (${JSON.stringify(quoted)})`);
    await page.keyboard.press('Escape');

    // A view showing a finished text drops a block nothing is left of; a recorded mark shows.
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    const seen = await page.evaluate(async () => {
      const editor = document.querySelector('.tiptap-host .tiptap').editor;
      const rev = { id: 'r1', author: 'A', date: '2026-01-01T00:00:00Z' }, mark = [{ type: 'deletion', attrs: rev }];
      const fill = Array.from({ length: 60 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'gone', marks: mark }], attrs: { revMark: { deletion: rev } } }));
      editor.commands.setContent({ type: 'doc', content: [...fill, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item', marks: mark }], attrs: { revMark: { deletion: rev } } }] }] }, { type: 'paragraph', content: [{ type: 'text', text: 'stays' }] }] });
      const blocks = () => Array.from(document.querySelectorAll('.tiptap-host .tiptap p, .tiptap-host .tiptap li')).filter((el) => el.offsetParent).length;
      await new Promise((r) => setTimeout(r, 1500));
      const all = { blocks: blocks(), marks: document.querySelectorAll('.pm-para-mark').length };
      return { all };
    });
    check(seen.all.marks === 61 && seen.all.blocks === 63, `every recorded paragraph mark shows in the full view (${JSON.stringify(seen.all)})`);
    await page.evaluate(() => document.querySelector('.paper').setAttribute('data-hide-deletions', ''));
    const left = await page.evaluate(() => Array.from(document.querySelectorAll('.tiptap-host .tiptap p, .tiptap-host .tiptap li')).filter((el) => el.offsetParent).map((el) => el.textContent));
    check(left.length === 1 && left[0] === 'stays', `the blocks a hidden deletion empties go, list items too (${left.length} left)`);
    await page.evaluate(() => document.querySelector('.paper').removeAttribute('data-hide-deletions'));
    const lines = await page.evaluate(async () => {
      const editor = document.querySelector('.tiptap-host .tiptap').editor;
      const rev = { id: 'r1', author: 'A', date: '2026-01-01T00:00:00Z' };
      const block = (text, on) => ({ type: 'paragraph', content: text ? [{ ...(text === 'pic' ? { type: 'image', attrs: { src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC', width: 800, height: 60, wrap: 'inline' } } : { type: 'text', text }), marks: on ? [{ type: 'deletion', attrs: rev }] : [] }] : [], attrs: on ? { revMark: { deletion: rev } } : {} });
      editor.commands.setContent({ type: 'doc', content: [true, false].flatMap((on) => [block('gone' + ' '.repeat(300), on), block('pic', on), block('', on)]) });
      await new Promise((r) => setTimeout(r, 1500));
      return Array.from(document.querySelectorAll('.tiptap-host .tiptap p')).map((p) => Math.round(p.getBoundingClientRect().height));
    });
    check(lines.length === 6 && lines.slice(0, 3).join() === lines.slice(3).join() && lines[2] > 0, `a recorded paragraph mark takes no line behind spaces or a picture filling one, and holds an empty paragraph's (${lines})`);
    await page.evaluate(() => { const p = document.querySelector('.paper'); p.removeAttribute('data-hide-deletions'); document.querySelector('.tiptap-host .tiptap').editor.commands.setContent('<p>aa</p><p>bbbb</p><p>cc</p>'); });

    const near = await page.evaluate(async () => {
      const editor = document.querySelector('.tiptap-host .tiptap').editor;
      const paper = document.querySelector('.paper'), model = paper.closest('[data-spacing-model]') ?? paper, had = model.getAttribute('data-spacing-model');
      model.setAttribute('data-spacing-model', 'max');
      const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
      const pic = (width) => ({ type: 'image', attrs: { src, width, height: 10, wrap: 'inline' } }), t = (text) => ({ type: 'text', text });
      const show = async (...content) => { editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'justify' }, content }] }); await new Promise((r) => setTimeout(r, 1500)); return document.querySelector('.tiptap-host .tiptap p'); };
      const first = await show(t('a b '), pic(20)), left = first.getBoundingClientRect().left, room = first.getBoundingClientRect().width;
      const text = first.querySelector('img').getBoundingClientRect().left - left, step = parseFloat(getComputedStyle(first).tabSize);
      const p = await show(t('a b '), pic(4 * step - 1 - text), t('\t'), pic(room - 4 * step - 20));
      const [one, two] = [...p.querySelectorAll('img:not(.ProseMirror-separator)')].map((i) => i.getBoundingClientRect());
      if (had == null) model.removeAttribute('data-spacing-model'); else model.setAttribute('data-spacing-model', had);
      return { at: Math.round(two.left - left), want: Math.round(4 * step), sameLine: Math.abs(one.top - two.top) < 2 };
    });
    check(near.sameLine && Math.abs(near.at - near.want) <= 1, `a tab right before a default stop goes to that stop (${JSON.stringify(near)})`);

    // A header's and a footer's changes are the document's: listed, jumped to, settled at once.
    const rev = (id, author) => ({ id, author, date: '2026-01-01T00:00:00Z' });
    const zoneDoc = (text, type, attrs) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'keep ' }, { type: 'text', text, marks: [{ type, attrs }] }] }] });
    await page.evaluate(([head, foot]) => {
      localStorage.clear();
      localStorage.setItem('edentext-header', JSON.stringify(head));
      localStorage.setItem('edentext-footer', JSON.stringify(foot));
      localStorage.setItem('edentext-markup-change-place', 'pane');
    }, [zoneDoc('added', 'insertion', rev('h1', 'Ann')), zoneDoc('struck', 'deletion', rev('f1', 'Ben'))]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.revisions-pane li');
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.revisions-pane li .kind')].map((e) => e.textContent));
    const reviewTab = () => page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Review').click());
    await page.waitForFunction(() => document.querySelector('.hf-header .pm-rev-ins')?.style.color !== document.querySelector('.hf-footer .pm-rev-del')?.style.color, null, { timeout: 3000 }).catch(() => {});
    const zoneColors = await page.evaluate(() => [document.querySelector('.hf-header .pm-rev-ins')?.style.color, document.querySelector('.hf-footer .pm-rev-del')?.style.color]);
    check(String(await rows()) === 'Header · Inserted,Footer · Deleted' && zoneColors[0] && zoneColors[1] && zoneColors[0] !== zoneColors[1],
      `the pane lists the zones' changes, each author in a colour of the one table (${await rows()}, ${zoneColors})`);
    await page.selectOption('.revisions-pane .filter select >> nth=0', { label: 'Ben' });
    await page.waitForFunction(() => document.querySelectorAll('.revisions-pane li').length === 1, null, { timeout: 3000 }).catch(() => {});
    check(String(await rows()) === 'Footer · Deleted' && await page.getByRole('button', { name: 'Accept shown' }).count() === 1, `the pane filters by author and offers what it shows (${await rows()})`);
    await page.selectOption('.revisions-pane .filter select >> nth=0', { label: 'All' });
    const recording = () => page.locator('[data-cmd="trackChanges"].active, [data-cmd="trackChanges"][aria-pressed="true"]').count();
    await page.keyboard.press(`${MOD}+Shift+c`);
    await page.waitForSelector('dialog[open] input');
    await page.keyboard.press('Escape');
    await reviewTab();
    check(await recording() === 0, 'declining to give a name leaves recording off');
    await page.keyboard.press(`${MOD}+Shift+c`);
    await page.fill('dialog[open] input', 'Test Autor');
    await page.keyboard.press('Enter');
    await reviewTab();
    check(await recording() > 0 && await page.evaluate(() => localStorage.getItem('edentext-user-name')) === 'Test Autor', 'the record key asks for the name, then turns recording on');
    await page.locator('.revisions-pane li .card').first().click();
    await page.waitForSelector('.hf-active.hf-header .tiptap');
    await page.waitForFunction(() => window.getSelection()?.toString() === 'added', null, { timeout: 5000 }).catch(() => {});
    check(await page.evaluate(() => window.getSelection()?.toString() === 'added'), 'a change in the pane opens its zone and selects it');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('more');
    await page.waitForFunction(() => document.querySelectorAll('.revisions-pane li').length === 3, null, { timeout: 5000 }).catch(() => {});
    check((await rows()).length === 3, `typing in the open zone is recorded (${await rows()})`);
    await reviewTab();
    await page.locator('[data-cmd="rejectAll"]').first().click({ force: true }).catch(() => {});
    await page.evaluate(() => document.querySelector('[data-cmd="rejectAll"]')?.click());
    await page.waitForFunction(() => !document.querySelector('.revisions-pane li'), null, { timeout: 5000 }).catch(() => {});
    const rejected = await page.evaluate(() => ({ live: document.querySelector('.hf-active .tiptap')?.textContent, foot: document.querySelector('.hf-footer')?.textContent, rows: document.querySelectorAll('.revisions-pane li').length }));
    check(rejected.rows === 0 && rejected.live === 'keep ' && rejected.foot === 'keep struck', `reject all reaches the open zone and the closed one (${JSON.stringify(rejected)})`);
    await page.keyboard.press('Escape');
    await page.locator('.tiptap-host .tiptap').first().click();
    await page.keyboard.press(`${MOD}+z`);
    await page.waitForFunction(() => document.querySelectorAll('.revisions-pane li').length === 3, null, { timeout: 5000 }).catch(() => {});
    check((await rows()).length === 3, `one undo brings every settled zone back (${await rows()})`);

    // Moved text is one change in the pane, recorded from a real drag.
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('edentext-markup-change-place', 'pane');
      localStorage.setItem('edentext-user-name', 'Test Autor');
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap-host .tiptap');
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent('<p>first words here</p><p>second line</p>'));
    await reviewTab();
    await page.locator('[data-cmd="trackChanges"]').first().click();
    const word = await page.evaluate(() => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      ed.chain().focus().setTextSelection({ from: 7, to: 12 }).run();
      // Firefox keeps the scroll across a reload, which leaves the line under the sticky ruler.
      document.querySelector('.editor').scrollTop = 0;
      const a = ed.view.coordsAtPos(9), b = ed.view.coordsAtPos(21);
      return { x: a.left, y: (a.top + a.bottom) / 2, tx: b.left, ty: (b.top + b.bottom) / 2 };
    });
    await page.waitForTimeout(200);
    await page.mouse.move(word.x, word.y);
    await page.mouse.down();
    await page.waitForTimeout(200);
    await page.mouse.move(word.x + 15, word.y + 8, { steps: 5 });
    await page.waitForTimeout(100);
    await page.mouse.move(word.tx, word.ty, { steps: 10 });
    await page.waitForTimeout(100);
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('.revisions-pane li'), null, { timeout: 5000 }).catch(() => {});
    const movedWord = await page.evaluate(() => ({ text: document.querySelector('.tiptap-host .tiptap').textContent, double: getComputedStyle(document.querySelector('.tiptap-host .pm-rev-move') ?? document.body).textDecorationStyle }));
    check(String(await rows()) === 'Moved' && movedWord.double === 'double', `a dragged word is one recorded move (${await rows()}, ${JSON.stringify(movedWord)})`);

    // A compared file's differences land here as changes of the file, in one undo step.
    await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      window.showOpenFilePicker = async () => [{ getFile: async () => new File([bytes], 'older.odt'), queryPermission: async () => 'granted' }];
    }, (await readFile(join(ROOT, 'tests/corpus/01-flow.odt'))).toString('base64'));
    const paneRows = () => page.evaluate(() => document.querySelectorAll('.revisions-pane li').length);
    const before = await paneRows();
    await page.locator('[data-cmd="compareDocument"]').first().click();
    // Without a save picker the app asks through its file input instead.
    if (!(await page.evaluate(() => typeof window.showSaveFilePicker === 'function')))
      await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/01-flow.odt'));
    await page.waitForFunction((n) => document.querySelectorAll('.revisions-pane li').length > n, before, { timeout: 8000 }).catch(() => {});
    const compared = await paneRows();
    check(compared > before, `comparing lists the differences as changes (${before} → ${compared})`);
    await page.locator('.tiptap-host .tiptap').first().click();
    await page.keyboard.press(`${MOD}+z`);
    await page.waitForFunction((n) => document.querySelectorAll('.revisions-pane li').length === n, before, { timeout: 5000 }).catch(() => {});
    check(await paneRows() === before, 'one undo takes the comparison back');

    // A password keeps recording on and the changes unsettled until it is given.
    const lockButton = page.locator('[data-cmd="protectChanges"]').first();
    const lockDialog = page.locator('dialog[open]');
    await lockButton.click();
    await lockDialog.locator('input').nth(0).fill('secret');
    await lockDialog.locator('input').nth(1).fill('secret');
    await lockDialog.getByRole('button', { name: 'OK' }).click();
    await page.waitForFunction(() => document.querySelector('[data-cmd="trackChanges"]')?.disabled, null, { timeout: 3000 }).catch(() => {});
    const shut = await page.evaluate(() => ({ record: document.querySelector('[data-cmd="trackChanges"]').disabled, accept: document.querySelector('[data-cmd="accept"]')?.disabled, card: document.querySelector('.revisions-pane .actions button:last-child').disabled }));
    check(shut.record && !shut.accept && !shut.card, `protected changes cannot be turned off, and rejecting one asks instead of doing nothing (${JSON.stringify(shut)})`);
    const lockedRows = await paneRows();
    const rejectCard = page.locator('.revisions-pane .actions button:last-child').first();
    await rejectCard.click();
    await lockDialog.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForTimeout(200);
    check(await paneRows() === lockedRows && await page.locator('[data-cmd="trackChanges"]').first().isDisabled(), 'declining the password settles nothing');
    await rejectCard.click();
    await lockDialog.locator('input').first().fill('wrong');
    await lockDialog.getByRole('button', { name: 'OK' }).click();
    await page.waitForSelector('dialog[open] .wrong', { timeout: 3000 }).catch(() => {});
    check(await page.locator('[data-cmd="trackChanges"]').first().isDisabled(), 'the wrong password leaves the protection');
    await lockDialog.locator('input').first().fill('secret');
    await lockDialog.getByRole('button', { name: 'OK' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-cmd="trackChanges"]')?.disabled, null, { timeout: 3000 }).catch(() => {});
    await page.waitForFunction((n) => document.querySelectorAll('.revisions-pane li').length < n, lockedRows, { timeout: 3000 }).catch(() => {});
    check(await page.locator('[data-cmd="trackChanges"]').first().isEnabled() && await paneRows() < lockedRows, 'the right password lifts it, and the rejection goes through');

    // Dictation through the button on a stand-in recognizer: words still being heard stay
    // off the document, a settled phrase lands at the caret, in the body and in a header.
    const dict = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    dict.on('pageerror', (err) => pageErrors.push(String(err)));
    await answerUnsaved(dict);
    await dict.addInitScript(() => {
      class FakeRecognition {
        constructor() { window.__rec = this; this.running = false; }
        start() { this.running = true; }
        stop() { this.running = false; }
        abort() { this.running = false; }
        hear(text, isFinal) {
          const result = Object.assign([{ transcript: text }], { isFinal });
          this.onresult?.({ resultIndex: 0, results: Object.assign([result], { length: 1 }) });
        }
      }
      window.SpeechRecognition = window.webkitSpeechRecognition = FakeRecognition;
    });
    await dict.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await dict.waitForSelector('.tiptap', { timeout: 15_000 });
    const body = dict.locator('.tiptap-host .tiptap').first();
    const hear = (text, isFinal) => dict.evaluate(([t, f]) => window.__rec.hear(t, f), [text, isFinal]);
    const running = () => dict.evaluate(() => !!window.__rec?.running);
    await body.click();
    await dict.keyboard.type('Hello');
    await dict.locator('[data-cmd="dictate"]').first().click();
    await dict.locator('dialog[open] button.primary').click();
    await dict.waitForFunction(() => window.__rec?.running, null, { timeout: 3000 }).catch(() => {});
    await hear('world', false);
    const interim = await dict.evaluate(() => ({ shown: document.querySelector('.dictation-interim')?.textContent, doc: document.querySelector('.tiptap-host .tiptap').textContent }));
    check(interim.shown === 'world' && interim.doc === 'Hello', `words still being heard are drawn, not inserted (${JSON.stringify(interim)})`);
    await hear('world period', true);
    check(await body.textContent() === 'Hello world.', `a settled phrase lands at the caret (${await body.textContent()})`);
    await dict.keyboard.press('Escape');
    check(!(await running()) && !(await dict.locator('[data-cmd="dictate"].active').count()), 'Esc stops dictation');

    const header = dict.locator('.hf-zone.hf-header').first();
    await header.dblclick({ timeout: 5000 }).catch(() => header.dispatchEvent('dblclick'));
    await dict.waitForFunction(() => document.activeElement?.closest?.('.hf-active'), null, { timeout: 5000 }).catch(() => {});
    await dict.keyboard.press('Alt+Backquote');
    await dict.waitForFunction(() => window.__rec?.running, null, { timeout: 3000 }).catch(() => {});
    await hear('running head', true);
    const headText = await dict.evaluate(() => document.querySelector('.hf-active .tiptap')?.textContent);
    check(headText === 'Running head', `dictation follows the caret into a header (${headText})`);
    await dict.locator('.hf-bar-done').click();

    await body.click();
    await dict.keyboard.press('Alt+Backquote');
    await dict.waitForFunction(() => window.__rec?.running, null, { timeout: 3000 }).catch(() => {});
    await dict.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/01-flow.odt'));
    await dict.waitForFunction(() => !window.__rec?.running, null, { timeout: 15_000 }).catch(() => {});
    check(!(await running()), 'opening another document stops dictation');
    await dict.close();

    // Dictation through a speech server, in Chromium only (its fake microphone plays a WAV):
    // a browser without Web Speech still gets the button, every burst of sound is posted to
    // the server at its pause, and the answers land in the order spoken.
    if ((process.env.BROWSER ?? 'chromium') === 'chromium') {
      const posted = [];
      const speech = createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method !== 'POST') return res.end();
        const parts = [];
        req.on('data', (c) => parts.push(c));
        req.on('end', () => {
          const body = Buffer.concat(parts).toString('latin1');
          posted.push({ path: req.url, wav: body.includes('RIFF') && body.includes('WAVE'), language: /name="language"\r\n\r\n(\w+)/.exec(body)?.[1] });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ text: `Word ${posted.length}.` }));
        });
      });
      await new Promise((r) => speech.listen(0, '127.0.0.1', r));
      // 48 kHz mono: half a second of quiet, then three voiced bursts with a second's pause after each.
      const RATE = 48000, plan = [[0.5, 0], [0.8, 1], [1, 0], [0.6, 1], [1, 0], [0.9, 1], [1.2, 0]];
      const samples = plan.flatMap(([sec, on]) => Array.from({ length: sec * RATE }, (_, i) =>
        on ? 0.4 * Math.sin(2 * Math.PI * 4 * i / RATE) ** 2 * (Math.sin(2 * Math.PI * 180 * i / RATE) + 0.5 * Math.sin(2 * Math.PI * 540 * i / RATE)) : 0));
      const wav = Buffer.alloc(44 + samples.length * 2);
      wav.write('RIFF', 0); wav.writeUInt32LE(36 + samples.length * 2, 4); wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24);
      wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples.length * 2, 40);
      samples.forEach((v, i) => wav.writeInt16LE(Math.round(v * 0x7fff), 44 + i * 2));
      const wavFile = join(await mkdtemp(join(tmpdir(), 'edentext-dictation-')), 'speech.wav');
      await writeFile(wavFile, wav);
      const mic = await chromium.launch({ executablePath: chromium.executablePath(), args: ['--no-sandbox',
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wavFile}%noloop`] });
      try {
        const sp = await mic.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
        sp.on('pageerror', (err) => pageErrors.push(String(err)));
        await sp.addInitScript((address) => {
          delete window.SpeechRecognition;
          delete window.webkitSpeechRecognition;
          localStorage.setItem('edentext-dictation', JSON.stringify({ server: address }));
        }, `http://localhost:${speech.address().port}`);
        await sp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
        await sp.waitForSelector('.tiptap', { timeout: 15_000 });
        await sp.locator('.tiptap-host .tiptap').first().click();
        const button = sp.locator('[data-cmd="dictate"]').first();
        check(await button.isVisible(), 'a speech server shows the dictation button without Web Speech');
        await button.click();
        await sp.waitForFunction(() => /Word 3\./.test(document.querySelector('.tiptap-host .tiptap')?.textContent ?? ''), null, { timeout: 20_000 }).catch(() => {});
        const said = await sp.evaluate(() => document.querySelector('.tiptap-host .tiptap').textContent);
        check(said === 'Word 1. Word 2. Word 3.', `each pause sends a phrase, inserted in order (${said})`);
        check(posted.length === 3 && posted.every((p) => p.path === '/v1/audio/transcriptions' && p.wav && p.language === 'en'),
          `phrases go to the OpenAI route as WAV with the language (${JSON.stringify(posted)})`);
        await sp.keyboard.press('Escape');

        // An installation's presets on the page's own origin: edentext.config.json, a
        // streaming AI proxy and a speech proxy, while the user has entered nothing.
        const hp = await mic.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
        hp.on('pageerror', (err) => pageErrors.push(String(err)));
        const hosted = { ai: [], stt: [] };
        await hp.route('**/edentext.config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          ai: { endpoint: '/ai/v1', model: 'host-model', locked: true },
          dictation: { server: '/stt/v1', model: 'host-stt', locked: true },
        }) }));
        await hp.route('**/ai/v1/chat/completions', (route) => {
          const { authorization, 'x-api-key': key } = route.request().headers();
          hosted.ai.push({ model: JSON.parse(route.request().postData() ?? '{}').model, authorization, key });
          const sse = ['Hello from ', 'the host.'].map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`).join('') + 'data: [DONE]\n\n';
          return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse });
        });
        await hp.route('**/stt/v1/audio/transcriptions', (route) => {
          hosted.stt.push(/name="model"\r\n\r\n([\w-]+)/.exec(route.request().postDataBuffer()?.toString('latin1') ?? '')?.[1]);
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: `Hosted ${hosted.stt.length}.` }) });
        });
        await hp.addInitScript(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; });
        await hp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
        await hp.waitForSelector('.tiptap', { timeout: 15_000 });
        await hp.waitForTimeout(500);
        await hp.click('.qa-btn[aria-label="Settings"]');
        await hp.locator('dialog[open] .nav-item', { hasText: /^\s*AI$/ }).click();
        const aiRows = await hp.evaluate(() => {
          const d = document.querySelector('dialog[open]');
          const url = d.querySelector('input[type="url"]');
          return { text: d.textContent, endpoint: url?.value, locked: url?.disabled, key: !!d.querySelector('input[type="password"]') };
        });
        check(aiRows.text.includes('Set up by the administrator') && aiRows.endpoint === '/ai/v1' && aiRows.locked && !aiRows.key,
          `Settings ▸ AI shows the installation's locked provider without a key field (${JSON.stringify({ ...aiRows, text: undefined })})`);
        await hp.locator('dialog[open] .nav-item', { hasText: /^\s*Editing$/ }).click();
        const stt = await hp.$eval('dialog[open]', (d) => ({ shown: d.textContent.includes('Set up by the administrator'), ownField: !!d.querySelector('#settings-dictation ~ .row input[type="url"]') }));
        check(stt.shown && !stt.ownField, `Settings ▸ Editing names the installation's locked speech server and offers no field for an own one (${JSON.stringify(stt)})`);
        await hp.keyboard.press('Escape');

        await hp.click('[data-cmd="aiPane"]');
        await hp.fill('.ai-pane textarea', 'Hi');
        await hp.keyboard.press('Enter');
        await hp.waitForFunction(() => /Hello from the host\./.test(document.querySelector('.ai-pane .msg.assistant')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => {});
        const reply = await hp.evaluate(() => document.querySelector('.ai-pane .msg.assistant')?.textContent?.trim());
        check(/Hello from the host\./.test(reply ?? '') && hosted.ai.length > 0 && hosted.ai.every((r) => r.model === 'host-model' && !r.authorization && !r.key),
          `an AI reply streams in from the installation's proxy, sent without a key (${reply}; ${JSON.stringify(hosted.ai)})`);

        await hp.locator('.tiptap-host .tiptap').first().click();
        await hp.locator('[data-cmd="dictate"]').first().click();
        await hp.waitForFunction(() => /Hosted 3\./.test(document.querySelector('.tiptap-host .tiptap')?.textContent ?? ''), null, { timeout: 20_000 }).catch(() => {});
        const dictated = await hp.evaluate(() => document.querySelector('.tiptap-host .tiptap').textContent);
        check(/Hosted 1\. Hosted 2\. Hosted 3\./.test(dictated) && hosted.stt.every((m) => m === 'host-stt'),
          `dictation goes to the installation's speech server with its model (${dictated}; ${JSON.stringify(hosted.stt)})`);
        await hp.keyboard.press('Escape');
      } finally {
        await mic.close();
        speech.close();
      }
    }

    // The format painter: one click paints the next mouse selection and goes off, a double
    // click stays on until Escape, and the brush crosses into a table cell and a header.
    {
      const fp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(fp, pageErrors, 'painter: ');
      await fp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await fp.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      await fp.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(
        '<p style="text-align: center"><strong><em>Source</em></strong> paragraph</p><p>target one here</p><p>target two here</p>'
        + '<table><tbody><tr><td><p>cell text</p></td><td><p>b</p></td></tr></tbody></table><p>end</p>'));
      // A page still settling after the load takes no pointer events: a click would be lost.
      await fp.waitForSelector('.paper:not(.settling)', { timeout: 15_000 });
      // A word's box on the page, and how it and its paragraph are drawn.
      const word = (text, scope = '.tiptap-host') => fp.evaluate(([w, s]) => {
        const walk = document.createTreeWalker(document.querySelector(s), NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) {
          const i = n.data.indexOf(w);
          if (i < 0) continue;
          const r = document.createRange();
          r.setStart(n, i); r.setEnd(n, i + w.length);
          const b = r.getBoundingClientRect(), cs = getComputedStyle(n.parentElement);
          return { x: b.x, y: b.y + b.height / 2, w: b.width, bold: +cs.fontWeight >= 600, italic: cs.fontStyle === 'italic', align: getComputedStyle(n.parentElement.closest('p')).textAlign };
        }
        return null;
      }, [text, scope]);
      const clickWord = async (text, scope) => { const b = await word(text, scope); await fp.mouse.click(b.x + b.w / 2, b.y); await fp.waitForTimeout(60); };
      const brush = fp.locator('[data-cmd="formatPainter"]');
      const on = () => fp.evaluate(() => document.querySelector('[data-cmd="formatPainter"]').getAttribute('aria-pressed') === 'true'
        && /^url\(/.test(getComputedStyle(document.querySelector('.tiptap-host .tiptap p')).cursor));
      const styled = (w) => w.bold && w.italic;

      await clickWord('Source');
      await brush.click();
      check(await on(), 'a click on the format painter presses it and turns the pointer over the page into a brush');
      const one = await word('one');
      await fp.mouse.move(one.x + 0.5, one.y);
      await fp.mouse.down();
      await fp.mouse.move(one.x + one.w - 0.5, one.y, { steps: 5 });
      await fp.mouse.up();
      await fp.waitForTimeout(60);
      const [painted, beside] = [await word('one'), await word('target')];
      check(styled(painted) && !styled(beside) && painted.align !== 'center' && !(await on()),
        `the selected word takes the picked character format, its paragraph stays, and the painter is off (${JSON.stringify(painted)})`);
      await fp.keyboard.press(`${MOD}+z`);
      check(!styled(await word('one')), 'one undo takes the stroke back');

      await clickWord('Source');
      await brush.dblclick();
      await clickWord('two');
      await clickWord('cell');
      const [two, cell, rest] = [await word('two'), await word('cell'), await word('text')];
      check(styled(two) && two.align === 'center' && styled(cell) && cell.align === 'center' && !styled(rest) && (await on()),
        `a double click keeps the painter on: a clicked word and its paragraph are painted, in the text and in a table cell (${JSON.stringify({ two, cell, rest })})`);
      await fp.keyboard.press('Escape');
      check(!(await on()), 'Escape puts the painter down');

      const zone = fp.locator('.hf-zone.hf-header').first();
      const openZone = async () => {
        await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
        await fp.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
      };
      await openZone();
      await fp.keyboard.type('Running head');
      await fp.keyboard.press('Escape');
      await clickWord('Source');
      await brush.click();
      await openZone();
      // An open zone brings its own tab to the front; the painter's button is on Home.
      const zoneTab = await fp.locator('.ribbon-tab.active').getAttribute('data-tab');
      await fp.locator('.ribbon-tab[data-tab="home"]').click();
      const still = await on();
      await clickWord('Running', '.hf-active');
      const [running, head] = [await word('Running', '.hf-active'), await word('head', '.hf-active')];
      check(zoneTab === 'headerFooter' && still && styled(running) && !styled(head) && running.align === 'center' && !(await on()),
        `a format picked in the text paints a word of the header (${JSON.stringify({ zoneTab, still, running, head })})`);
      await fp.keyboard.press(`${MOD}+z`);
      await fp.waitForTimeout(150);
      check(!styled(await word('Running', '.hf-active')), 'undo in the header takes that stroke back');
      await fp.close();
    }

    // A paste from a web page: a picture carried as data arrives as it is, one behind a URL is
    // fetched once without cookie or referrer and embedded at its place and size, never shown
    // from its address; one the fetch cannot read leaves its alt text, no empty block, a notice.
    {
      const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGQAAAAoCAIAAACHGsgUAAAAMklEQVR4nO3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOBnAylIAAFuCwUpAAAAAElFTkSuQmCC', 'base64');
      const asked = [];
      const web = createServer((req, res) => {
        asked.push(`${req.url}${req.headers.cookie || req.headers.referer ? ' with cookie or referrer' : ''}`);
        const open = { 'access-control-allow-origin': '*' };
        if (req.url === '/open.png') res.writeHead(200, { ...open, 'content-type': 'image/png' }).end(PNG);
        else if (req.url === '/closed.png') res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
        else res.writeHead(200, { ...open, 'content-type': 'text/html' }).end('<p>a page</p>');
      });
      await new Promise((r) => web.listen(0, '127.0.0.1', r));
      const site = `http://127.0.0.1:${web.address().port}`;
      const pp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      // WebKit reports a fetch the other host refused as a page error although it is caught;
      // the resize notice is harmless, as in `collectErrors`.
      pp.on('pageerror', (err) => { if (!/access control checks|ResizeObserver loop/.test(String(err))) pageErrors.push(`paste: ${err}`); });
      const shown = [];
      pp.on('request', (r) => { if (r.url().startsWith(site) && r.resourceType() !== 'fetch') shown.push(r.url()); });
      await pp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await pp.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      const read = () => pp.evaluate(() => {
        const { view } = document.querySelector('.tiptap-host .tiptap').editor;
        const blocks = [];
        view.state.doc.forEach((n) => {
          const pic = n.firstChild?.type.name === 'image' ? n.firstChild.attrs : null;
          blocks.push(`${n.type.name}:${n.textContent}${pic ? `${pic.src.split(/[;,]/)[0]} ${pic.width}x${pic.height}` : ''}`);
        });
        return { blocks: blocks.join(' | '), notice: document.querySelector('.save-notice')?.textContent ?? '',
          byAddress: [...view.dom.querySelectorAll('img')].filter((i) => /^(?:https?:)?\/\//.test(i.getAttribute('src') ?? '')).length + (JSON.stringify(view.state.doc.toJSON()).includes('127.0.0.1') ? 1 : 0) };
      });
      await pp.evaluate((site) => {
        const editor = document.querySelector('.tiptap-host .tiptap').editor;
        const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 120 });
        canvas.getContext('2d').fillRect(0, 0, 300, 120);
        editor.commands.setContent('<p></p>');
        editor.commands.focus('start');
        editor.view.pasteHTML(`<p><picture><source srcset="${site}/open.webp"><img src="${site}/open.png" alt="Logo" loading="lazy"></picture></p>`
          + `<h1><img src="${site}/open.png" alt="Sized" width="50"></h1><h2><img src="${site}/closed.png" alt="Wordmark" height="40"></h2>`
          + `<p><img src="${site}/closed.png"></p><p><img src="${site}/page" alt="A page"></p><p><img src="/relative.png" alt="Relative"></p>`
          + `<h3><img src="${canvas.toDataURL()}" width="150" height="60" alt="own"></h3><p>First line</p><p>Second line</p>`);
      }, site);
      await pp.waitForFunction(() => document.querySelector('.save-notice'), null, { timeout: 10_000 }).catch(() => {});
      const got = await read();
      check(got.blocks === 'paragraph:data:image/png 100x40 | heading:data:image/png 50x20 | heading:Wordmark | paragraph:A page | paragraph:Relative | heading:data:image/png 150x60 | paragraph:First line | paragraph:Second line'
        && /4 pictures/.test(got.notice) && !got.byAddress && !shown.length && asked.length === 5 && !asked.some((a) => a.includes(' with ')),
        `a pasted web selection embeds the pictures it can fetch, keeps the alt text of the others and no empty block, and shows none by its address (${JSON.stringify({ ...got, shown, asked })})`);
      await pp.keyboard.press(`${MOD}+z`);
      await pp.waitForTimeout(200);
      const undone = (await read()).blocks;
      await pp.keyboard.press(`${MOD}+Shift+z`);
      await pp.waitForTimeout(200);
      const redone = (await read()).blocks;
      check(undone === 'paragraph:' && redone === got.blocks && asked.length === 5,
        `one undo takes the paste with its fetched pictures, a redo brings both back without asking again (${JSON.stringify({ undone, redone })})`);
      await pp.close();
      web.close();
    }

    // New and Open over unsaved work ask Save / Don't save / Cancel, here as in a browser
    // without a save picker (Brave, Firefox), where saving is a download that asks its name.
    {
      const up = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true });
      collectErrors(up, pageErrors, 'unsaved: ');
      up.on('dialog', (d) => d.accept().catch(() => {}));
      await up.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
      await up.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await up.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      const text = () => up.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.state.doc.textContent);
      const asked = () => up.waitForSelector('dialog.unsaved-dialog[open]', { timeout: 5000 }).then(() => true, () => false);
      const choose = (c) => up.click(`dialog.unsaved-dialog[open] [data-choice="${c}"]`);
      const fileNew = async () => { await up.click('.ribbon-tab-file'); await up.click('[data-cmd="newDocument"]'); };
      await up.click('.tiptap-host .tiptap');
      await up.keyboard.type('Draft one');
      await fileNew();
      const askedNew = await asked();
      await choose('cancel');
      await up.waitForTimeout(200);
      const cancelled = await text();
      await up.keyboard.press(`${MOD}+z`);
      const undone = await text();
      await up.keyboard.press(`${MOD}+Shift+z`);
      const redone = await text();
      await fileNew();
      await asked();
      await choose('discard');
      await up.waitForFunction(() => document.querySelector('.tiptap-host .tiptap').editor.state.doc.textContent === '', null, { timeout: 5000 }).catch(() => {});
      const kept = await up.evaluate(() => Object.keys(localStorage).some((k) => /^edentext-doc@/.test(k) && localStorage.getItem(k).includes('Draft one')
        && Number(localStorage.getItem(`edentext-live@${k.slice('edentext-doc@'.length)}`)) < 0));
      check(askedNew && cancelled === 'Draft one' && undone === '' && redone === 'Draft one' && (await text()) === '' && kept,
        `New over unsaved work asks; Cancel keeps the text and its undo, Don't save clears it and keeps a closed copy (${JSON.stringify({ askedNew, cancelled, undone, kept })})`);

      // Storage full: a new document's keys do not fit, so Don't save asks again instead of
      // letting the work go without the copy the question promised.
      await up.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (window.__full && /@d[0-9a-z]+$/.test(k)) throw new DOMException('full', 'QuotaExceededError');
          return set.call(this, k, v);
        };
        window.__full = true;
      });
      await up.click('.tiptap-host .tiptap');
      await up.keyboard.type('Draft full');
      await fileNew();
      await asked();
      await choose('discard');
      await up.waitForFunction(() => document.querySelector('dialog.unsaved-dialog[open] [data-choice="discard"]')?.textContent === 'Discard anyway', null, { timeout: 5000 }).catch(() => {});
      const fullSays = await up.evaluate(() => document.querySelector('dialog.unsaved-dialog[open] p')?.textContent ?? '');
      await choose('cancel');
      await up.waitForTimeout(200);
      const fullCancelled = await text();
      await fileNew();
      await asked();
      await choose('discard');
      await up.waitForSelector('dialog.unsaved-dialog[open] [data-choice="discard"]:text("Discard anyway")', { timeout: 5000 }).catch(() => {});
      await choose('discard');
      await up.waitForFunction(() => document.querySelector('.tiptap-host .tiptap').editor.state.doc.textContent === '', null, { timeout: 5000 }).catch(() => {});
      const fullGone = await text();
      await up.evaluate(() => { window.__full = false; });
      await up.click('.tiptap-host .tiptap');
      check(/no room/.test(fullSays) && fullCancelled === 'Draft full' && fullGone === '',
        `Don't save with no room for the copy says so and offers Save, Discard anyway or Cancel (${JSON.stringify({ fullSays, fullCancelled, fullGone })})`);

      // Save first: the save asks for format and name, downloads, and then the file opens.
      await up.keyboard.type('Draft two');
      await up.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/04-table.odt'));
      await asked();
      await choose('save');
      await up.waitForSelector('dialog[open] input', { timeout: 5000 });
      await up.keyboard.press('Escape');
      await up.waitForTimeout(500);
      const stayed = await text();
      await up.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/04-table.odt'));
      await asked();
      await choose('save');
      await up.locator('dialog[open] .name-input').fill('Second draft');
      const [saved] = await Promise.all([
        up.waitForEvent('download', { timeout: 30_000 }),
        up.locator('dialog[open] [data-format="odt"]').click().then(() => up.locator('dialog[open] [data-save]').click()),
      ]);
      await up.waitForFunction(() => !document.querySelector('.tiptap-host .tiptap').editor.state.doc.textContent.includes('Draft two'), null, { timeout: 15_000 }).catch(() => {});
      const opened = await text();
      check(stayed === 'Draft two' && saved.suggestedFilename() === 'Second draft.odt' && opened.length > 0 && !opened.includes('Draft two'),
        `Save in the question saves by download, then opens the file; cancelling the save keeps the document (${JSON.stringify({ stayed, file: saved.suggestedFilename(), opened: opened.slice(0, 30) })})`);

      // A file the editor does not write back (text, Markdown, RTF) opens clean like any
      // other: the next Open asks nothing until an edit, and the dot stays down.
      const openUnasked = async (name, body, marker) => {
        await up.setInputFiles('input.file-input[accept*=".odt"]', { name, mimeType: 'application/octet-stream', buffer: Buffer.from(body) });
        const wasAsked = await up.waitForSelector('dialog.unsaved-dialog[open]', { timeout: 1500 }).then(() => true, () => false);
        if (wasAsked) await choose('discard');
        await up.waitForFunction((m) => document.querySelector('.tiptap-host .tiptap').editor.state.doc.textContent.includes(m), marker, { timeout: 10_000 }).catch(() => {});
        await up.waitForTimeout(500);
        return { wasAsked, dot: await up.evaluate(() => !!document.querySelector('.doc-dirty')) };
      };
      const md = await openUnasked('notes.md', '# Plain notes\n\nSome *text*.\n', 'Plain notes');
      const rtf = await openUnasked('letter.rtf', '{\\rtf1\\ansi Rich letter\\par}', 'Rich letter');
      const txt = await openUnasked('list.txt', 'Text list\n', 'Text list');
      await up.click('.tiptap-host .tiptap');
      await up.keyboard.type('edit');
      await up.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/04-table.odt'));
      const editAsked = await asked();
      if (editAsked) await choose('cancel');
      check(!md.wasAsked && !rtf.wasAsked && !txt.wasAsked && !md.dot && !rtf.dot && !txt.dot && editAsked,
        `an opened text, Markdown or RTF file is clean until edited (${JSON.stringify({ md, rtf, txt, editAsked })})`);

      // File ▸ Open twice on the same file: the picker offers every format both times, and
      // what the editor writes itself (the columns flow, a field's page) asks nothing. A
      // compare whose picker was dismissed before does not turn the first Open into one.
      const openViaMenu = async () => {
        // No picker is a failed check that says what stood in the way, not the end of the run.
        const chooser = up.waitForEvent('filechooser', { timeout: 15_000 }).catch(() => null);
        const clicked = await up.click('.ribbon-tab-file', { timeout: 10_000 }).then(() => up.click('[data-cmd="open"]', { timeout: 10_000 })).then(() => 'clicked', (e) => String(e).split('\n')[0]);
        const c = await chooser;
        if (!c) {
          const state = await up.evaluate(() => ({
            dialogs: [...document.querySelectorAll('dialog[open]')].map((d) => d.className),
            busy: !!document.querySelector('[aria-busy="true"], .busy-overlay'),
            focus: document.activeElement?.className ?? null,
          }));
          return { accept: `no picker (${clicked}, ${JSON.stringify(state)})`, wasAsked: false };
        }
        const accept = await c.element().evaluate((el) => el.accept);
        await c.setFiles(join(ROOT, 'tests/corpus/04-table.odt'));
        const wasAsked = await up.waitForSelector('dialog.unsaved-dialog[open]', { timeout: 1500 }).then(() => true, () => false);
        if (wasAsked) await choose('discard');
        await up.waitForFunction(() => /^Before the table(?!.*Derived)/.test(document.querySelector('.tiptap-host .tiptap').editor.state.doc.textContent), null, { timeout: 10_000 }).catch(() => {});
        return { accept, wasAsked };
      };
      const dismissed = up.waitForEvent('filechooser', { timeout: 5000 }).then(() => true, () => false);
      await up.evaluate(() => window.dispatchEvent(new CustomEvent('edentext-open-compare', { detail: true })));
      await dismissed;
      const first = await openViaMenu();
      const firstText = await text();
      await up.evaluate(() => {
        const ed = document.querySelector('.tiptap-host .tiptap').editor;
        const end = ed.state.selection.constructor.atEnd(ed.state.doc).from;
        ed.view.dispatch(ed.state.tr.insertText('Derived', end).setMeta('addToHistory', false));
      });
      const derivedIn = (await text()).includes('Derived');
      const again = await openViaMenu();
      const reopened = await text();
      const formats = ['.odt', '.ott', '.docx', '.dotx', '.txt', '.md', '.html', '.rtf', '.doc'];
      check(!firstText.includes('Text list') && first.accept === again.accept && formats.every((f) => again.accept.split(',').includes(f)) && derivedIn && !again.wasAsked && reopened.length > 0 && !reopened.includes('Derived'),
        `Open picks the open file again, offering every format, and a write kept out of undo asks nothing (${JSON.stringify({ first: firstText.slice(0, 20), same: first.accept === again.accept, missing: [first.accept, again.accept].filter((x) => x.startsWith('no picker')), derivedIn, asked: again.wasAsked, reopened: reopened.slice(0, 20) })})`);
      await up.close();
    }

    // With inches chosen, a typed margin is read in inches: the model stays in cm.
    {
      const ip = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(ip, pageErrors, 'inch: ');
      await ip.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await ip.evaluate(() => localStorage.setItem('edentext-length-unit', 'in'));
      await ip.reload({ waitUntil: 'load' });
      await ip.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      await ip.locator('.ribbon-tab', { hasText: 'Layout' }).first().click();
      await ip.locator('.rb-label', { hasText: 'Margins' }).first().click();
      const field = ip.locator('.ribbon-menu .margin-grid input').first();
      const shown = await field.inputValue();
      await field.fill('1');
      await field.dispatchEvent('change');
      const top = await ip.waitForFunction(() => JSON.parse(localStorage.getItem('edentext-page-margins') ?? '{}').top, null, { timeout: 5000 })
        .then((h) => h.jsonValue(), () => null);
      check(shown === '0.79' && Math.abs(top - 2.54) < 0.005,
        `in inch mode the margin field shows 2 cm as ${shown} and a typed 1 is ${top} cm in the model`);
      await ip.close();
    }

    // A command the selection refuses shows a disabled control, never one that does nothing:
    // no page break in a frame (in a cell it splits the table), no note in a frame, no list or alignment in a note.
    {
      const dp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(dp, pageErrors, 'disabled: ');
      await dp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await dp.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      const p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
      await dp.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(d), { type: 'doc', content: [
        p('body'), { type: 'bulletList', content: [{ type: 'listItem', content: [p('item')] }] },
        { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('cell')] }] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'x ' }, { type: 'textBox', attrs: { width: 200, height: 80 }, content: [p('boxed')] }] },
      ] });
      const off = async (where, tab) => {
        await dp.evaluate((w) => {
          const ed = document.querySelector('.tiptap-host .tiptap').editor;
          if (w === 'note') { ed.chain().focus().setTextSelection(3).insertNote('footnote').run(); return; }
          let at = -1;
          ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === w) at = pos + 2; });
          ed.chain().focus().setTextSelection(at).run();
        }, where);
        await dp.locator('.ribbon-tab', { hasText: tab }).first().click();
        await dp.waitForTimeout(150);
        return dp.evaluate(() => [...document.querySelectorAll('.ribbon [data-cmd]')].filter((b) => b.offsetParent && b.disabled).map((b) => b.dataset.cmd));
      };
      const got = {};
      for (const [where, tab, want] of [
        ['body', 'Insert', []], ['item', 'Insert', []], ['cell', 'Insert', []], ['boxed', 'Insert', ['pageBreak']],
        ['boxed', 'References', ['footnote', 'endnote']], ['note', 'Home', ['bulletList', 'orderedList', 'align-left', 'align-center', 'align-right', 'align-justify']],
      ]) {
        const disabled = await off(where, tab);
        const wrong = want.filter((c) => !disabled.includes(c)).concat(where === 'body' || where === 'item' ? disabled.filter((c) => c === 'pageBreak' || c === 'textBox') : where === 'cell' ? disabled.filter((c) => c === 'pageBreak') : []);
        if (wrong.length) got[`${where}/${tab}`] = wrong;
      }
      check(!Object.keys(got).length, `a command the selection refuses has a disabled button (${JSON.stringify(got)})`);
      await dp.close();
    }

    // Enter in a dialog's field acts as its OK, once: the dialog closes on keydown, and the
    // Enter must not then reach the ribbon button focus returns to and open it again.
    {
      const cp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(cp, pageErrors, 'caption: ');
      await cp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await cp.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      await cp.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent('<p>Body</p>'));
      await cp.click('.tiptap-host .tiptap');
      await cp.locator('.ribbon-tab', { hasText: 'References' }).first().click();
      await cp.getByRole('button', { name: 'Caption', exact: true }).first().click();
      await cp.locator('dialog[open]').waitFor();
      await cp.keyboard.type('The hello');
      await cp.keyboard.press('Enter');
      await cp.waitForTimeout(300);
      const captions = await cp.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.getJSON().content
        .filter((n) => (n.content ?? []).some((c) => c.type === 'sequenceField') && n.content.at(-1).text?.endsWith('The hello')).length);
      const stillOpen = await cp.locator('dialog[open]').count();
      check(captions === 1 && stillOpen === 0, `the caption dialog takes the text at once, Enter inserts one caption and closes it (${captions} captions, ${stillOpen} dialogs open)`);
      // A tab stop typed but not added is set by Close all the same; Escape leaves it out.
      const stops = [];
      for (const [typed, leave] of [['5', 'Escape'], ['', 'button'], ['5', 'button']]) {
        await cp.evaluate(() => window.dispatchEvent(new CustomEvent('odf-open-tabs-dialog')));
        const tabs = cp.locator('dialog[open]');
        if (typed) await tabs.locator('.new input').fill(typed);
        await tabs.locator('.new select').first().selectOption('right');
        await (leave === 'button' ? tabs.locator('button.primary').click() : cp.keyboard.press(leave));
        await cp.waitForTimeout(300);
        stops.push(await cp.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.state.selection.$from.parent.attrs.tabStops ?? null));
      }
      check(stops.join() === ',,5r', `Close in the tabs dialog sets the stop typed, Escape does not (${JSON.stringify(stops)})`);
      await cp.close();
    }

    // Leaving a header or footer puts the caret back in the body, where it was when that is
    // on the zone's page, else at the page's start: the next keys type there at once.
    {
      const fp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(fp, pageErrors, 'leave zone: ');
      await fp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await fp.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      const body = () => fp.evaluate(() => {
        const { doc } = document.querySelector('.tiptap-host .tiptap').editor.state;
        return doc.textBetween(0, doc.content.size, '|');
      });
      const setCaret = () => fp.evaluate(() => {
        const editor = document.querySelector('.tiptap-host .tiptap').editor;
        editor.commands.setContent('<p>Alpha</p><p>Beta</p>');
        editor.commands.focus(3);
      });
      const open = async (zone) => {
        const el = fp.locator(`.hf-zone.hf-${zone}`).first();
        await el.dblclick({ timeout: 5000 }).catch(() => el.dispatchEvent('dblclick'));
        await fp.waitForFunction(() => document.activeElement?.closest?.('.hf-active'), null, { timeout: 5000 });
        await fp.keyboard.type('H');
      };
      const left = [];
      // The zone's tab and its bar each carry a close button.
      for (const [zone, how] of [['header', 'Escape'], ['footer', 'Escape'], ['header', 'bar'], ['footer', 'ribbon']]) {
        await setCaret();
        await open(zone);
        if (how === 'Escape') await fp.keyboard.press('Escape');
        else await fp.locator(`${how === 'bar' ? '.hf-bar' : '.ribbon-body'} [data-cmd="closeHf"]`).click();
        await fp.keyboard.type('Z');
        left.push(`${zone}/${how}: ${await body()}`);
      }
      check(left.every((l) => l.endsWith('AlZpha|Beta')),
        `leaving a header or footer by Escape or its close button types on in the body at the caret (${left.join(', ')})`);
      // A dialog closed without a change, a menu closed by Escape and a comment box left by
      // Escape hand the keys back to the text, not to the button that opened them.
      const back = [];
      const leaves = {
        'dialog Escape': async () => {
          await fp.locator('.ribbon-tab', { hasText: 'References' }).first().click();
          await fp.getByRole('button', { name: 'Caption', exact: true }).first().click();
          await fp.waitForSelector('dialog[open]');
          await fp.keyboard.press('Escape');
        },
        'dialog Cancel': async () => {
          await fp.getByRole('button', { name: 'Caption', exact: true }).first().click();
          await fp.locator('dialog[open] button', { hasText: 'Cancel' }).click();
        },
        'menu from the search': async () => {
          await fp.locator('.cmd-search input').click();
          await fp.keyboard.type('Paragraph shading');
          await fp.keyboard.press('Enter');
          await fp.waitForTimeout(300);
          await fp.keyboard.press('Escape');
        },
        'comment edit': async () => {
          // A draft opens the comments pane; the comment added after it shows its card there.
          await fp.evaluate(() => {
            localStorage.setItem('edentext-user-name', 'Tester');
            const editor = document.querySelector('.tiptap-host .tiptap').editor;
            editor.commands.setTextSelection({ from: 2, to: 4 });
            editor.commands.startCommentDraft();
          });
          await fp.locator('textarea[aria-label="Comment on the selected text:"]').first().focus({ timeout: 5000 });
          await fp.keyboard.press('Escape');
          await fp.evaluate(() => {
            const editor = document.querySelector('.tiptap-host .tiptap').editor;
            editor.commands.setTextSelection({ from: 2, to: 4 });
            editor.commands.addComment({ author: 'Tester', text: 'note' });
            editor.commands.setTextSelection(3);
          });
          await fp.locator('button.tool.edit').first().click();
          await fp.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA', null, { timeout: 5000 });
          await fp.keyboard.press('Escape');
        },
      };
      // The X of a bar, a window and a pane goes with what it closes.
      const windows = {
        'find bar X': [() => fp.keyboard.press(`${MOD}+f`), '.fb-close'],
        'link X': [() => fp.keyboard.press(`${MOD}+k`), '.lk-x'],
        'bookmark X': [() => fp.evaluate(() => window.dispatchEvent(new CustomEvent('odf-open-bookmark-dialog'))), '.bm-x'],
        'cross-reference X': [() => fp.evaluate(() => window.dispatchEvent(new CustomEvent('odf-open-cross-ref-dialog'))), '.xr-x'],
        'navigator X': [() => fp.keyboard.press('F5'), '.navigator-pane button[aria-label="Close"]'],
      };
      for (const [how, [show, x]] of Object.entries(windows)) leaves[how] = async () => {
        await show();
        await fp.locator(x).filter({ visible: true }).first().click({ timeout: 5000 });
      };
      for (const [how, leave] of Object.entries(leaves)) {
        await setCaret();
        await leave();
        await fp.waitForTimeout(100);
        await fp.keyboard.type('Z');
        back.push(`${how}: ${await body()}`);
      }
      check(back.every((l) => l.endsWith('AlZpha|Beta')),
        `closing a dialog, a menu or a comment box types on in the body at the caret (${back.join(', ')})`);
      // The caret on another page than the zone's goes to the start of the zone's page.
      await fp.evaluate(() => {
        const editor = document.querySelector('.tiptap-host .tiptap').editor;
        editor.commands.setContent(Array.from({ length: 80 }, (_, i) => `<p>Line ${i + 1}</p>`).join(''));
        editor.commands.focus(3);
      });
      await fp.waitForFunction(() => document.querySelectorAll('.hf-zone.hf-header').length > 1, null, { timeout: 10_000 });
      const second = fp.locator('.hf-zone.hf-header').nth(1);
      await second.scrollIntoViewIfNeeded();
      await second.dblclick({ timeout: 5000 }).catch(() => second.dispatchEvent('dblclick'));
      await fp.waitForFunction(() => document.activeElement?.closest?.('.hf-active'), null, { timeout: 5000 });
      await fp.keyboard.press('Escape');
      await fp.keyboard.type('Z');
      const landed = await fp.evaluate((zoneTop) => {
        const paras = [...document.querySelectorAll('.tiptap-host .tiptap > p')];
        const el = paras.find((p) => p.textContent.startsWith('Z'));
        const first = paras.find((p) => p.getBoundingClientRect().top > zoneTop);
        return { text: el?.textContent, first: first === el };
      }, (await second.boundingBox()).y);
      check(landed.first && landed.text !== 'ZLine 1',
        `leaving the header of a page the caret is not on types at that page's start (${JSON.stringify(landed)})`);
      await fp.close();
    }

    // A file dragged onto the window: a hint shows while it hovers, a document opens as
    // File ▸ Open does, a picture lands on the page where it is dropped, anything else is
    // refused with a notice, and the browser opens none of them in place of the app.
    {
      const dp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(dp, pageErrors, 'drop: ');
      dp.on('dialog', (d) => d.accept().catch(() => {}));
      await dp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await dp.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      const odt = [...await readFile(join(ROOT, 'tests/corpus/05-breaks.odt'))];
      // One file dropped on the element under `sel`; whether the page or the window took it.
      const drop = (sel, name, type, bytes) => dp.evaluate(async ({ sel, name, type, bytes }) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)], name, { type }));
        const el = document.querySelector(sel);
        const r = el.getBoundingClientRect();
        const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 40, clientY: r.top + 20 };
        const over = new DragEvent('dragover', at);
        el.dispatchEvent(over);
        await new Promise(requestAnimationFrame);
        const hint = !!document.querySelector('.drop-hint');
        const ev = new DragEvent('drop', at);
        el.dispatchEvent(ev);
        await new Promise(requestAnimationFrame);
        return { hint, overTaken: over.defaultPrevented, taken: ev.defaultPrevented, hintAfter: !!document.querySelector('.drop-hint') };
      }, { sel, name, type, bytes });
      const textDrag = await dp.evaluate(() => {
        const dt = new DataTransfer();
        dt.setData('text/plain', 'moved');
        const ev = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
        document.body.dispatchEvent(ev);
        return { taken: ev.defaultPrevented, hint: !!document.querySelector('.drop-hint') };
      });
      check(!textDrag.taken && !textDrag.hint, `dragging text is left to the editor, with no hint (${JSON.stringify(textDrag)})`);
      const notice = () => dp.evaluate(() => document.querySelector('.save-notice')?.textContent ?? '');
      const refused = await drop('.statusbar', 'notes.zip', 'application/zip', [80, 75]);
      await dp.waitForTimeout(100);
      check(refused.hint && refused.overTaken && refused.taken && !refused.hintAfter && /cannot be opened here/.test(await notice()),
        `a file of another kind shows the hint while it hovers and is refused with a notice (${JSON.stringify({ ...refused, notice: await notice() })})`);
      const canvas = await dp.evaluate(() => {
        const c = Object.assign(document.createElement('canvas'), { width: 60, height: 30 });
        c.getContext('2d').fillRect(0, 0, 60, 30);
        return [...atob(c.toDataURL().split(',')[1])].map((ch) => ch.charCodeAt(0));
      });
      const before = await dp.evaluate(() => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()).split('"type":"image"').length - 1);
      const pictureOnPage = await drop('.tiptap-host .tiptap', 'dot.png', 'image/png', canvas);
      await dp.waitForFunction((n) => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()).split('"type":"image"').length - 1 > n, before, { timeout: 5_000 }).catch(() => {});
      const pictures = await dp.evaluate(() => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()).split('"type":"image"').length - 1) - before;
      check(pictureOnPage.taken && pictures === 1, `a picture dropped on the page is inserted there (${JSON.stringify({ ...pictureOnPage, pictures })})`);
      const pictureOff = await drop('.statusbar', 'dot.png', 'image/png', canvas);
      await dp.waitForTimeout(100);
      check(pictureOff.taken && /onto the page/.test(await notice()), `a picture dropped beside the page says where it goes (${await notice()})`);
      // A paste from Word: list paragraphs become a list, a picture comes out of the RTF flavour.
      const word = await dp.evaluate((bytes) => {
        const editor = document.querySelector('.tiptap-host .tiptap').editor;
        editor.commands.setContent('<p></p>');
        editor.commands.focus('start');
        const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
        const item = (text) => `<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><!--[if !supportLists]--><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span>&nbsp; </span></span></span><!--[endif]-->${text}</p>`;
        const dt = new DataTransfer();
        dt.setData('text/plain', 'One Two');
        dt.setData('text/html', `<html><head><style><!-- @list l0:level1 {mso-level-number-format:bullet;} --></style></head><body>${item('One')}${item('Two')}`
          + `<p class=MsoNormal><img width=60 height=30 src="file:///C:/Temp/msohtmlclip1/01/clip_image001.png" alt="Dot"></p></body></html>`);
        dt.setData('text/rtf', `{\\rtf1 {\\*\\shppict{\\pict\\picw60\\pich30\\pngblip ${hex}}}{\\nonshppict{\\pict\\wmetafile8 0100}}\\par}`);
        // Firefox's ClipboardEvent drops the init's clipboardData: the event carries it itself.
        editor.view.dom.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: dt }));
        const out = [];
        editor.state.doc.forEach((n) => out.push(`${n.type.name}:${n.textContent}`));
        let src = '';
        editor.state.doc.descendants((n) => { if (n.type.name === 'image') src = n.attrs.src.slice(0, 14); });
        return { blocks: out.join(' | '), src };
      }, canvas);
      check(word.blocks.startsWith('bulletList:OneTwo') && word.src === 'data:image/png',
        `a paste from Word keeps its list and its picture (${JSON.stringify(word)})`);
      const doc = await drop('.tiptap-host .tiptap', '05-breaks.odt', '', odt);
      // Over the pasted work it asks as File ▸ Open does.
      const asked = await dp.waitForSelector('dialog.unsaved-dialog[open]', { timeout: 5000 }).then(() => true, () => false);
      if (asked) await dp.click('dialog.unsaved-dialog[open] [data-choice="discard"]');
      await dp.waitForFunction(() => (document.querySelector('.tiptap')?.textContent ?? '').length > 200, null, { timeout: 30_000 }).catch(() => {});
      const opened = await dp.evaluate(() => ({ text: (document.querySelector('.tiptap')?.textContent ?? '').length, url: location.href }));
      check(asked && doc.taken && opened.text > 200 && opened.url === `http://localhost:${PORT}/`,
        `a document dropped on the page opens as File ▸ Open does, the app stays (${JSON.stringify({ asked, ...doc, ...opened })})`);
      await dp.close();
    }

    // A drop cap over a letter of several code units (an emoji, one with its skin tone) floats
    // the whole letter; Backspace behind it and Delete before it take that letter whole,
    // which the browser does not do across the float.
    // On a fresh app: recording, left on by the review checks above, keeps replaced text.
    {
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      const ed = (fn, arg) => page.evaluate(new Function('arg', `const ed = document.querySelector('.tiptap-host .tiptap').editor; return (${fn})(ed, arg);`), arg);
      const capped = [];
      for (const lead of ['A', '🙂', '👍🏽']) {
        await ed((e, l) => e.chain().focus().setContent({ type: 'doc', content: [
          { type: 'paragraph', attrs: { dropCap: { lines: 3, length: 1, distance: 0.2, style: null } }, content: [{ type: 'text', text: `${l}Emoji ${'and more words to fill the lines beside it. '.repeat(6)}` }] }] }).run(), lead);
        await settle(page, true);
        const cap = await page.evaluate(() => {
          const el = document.querySelector('.tiptap-host .tiptap .drop-cap');
          return { text: el?.textContent, tall: (el?.getBoundingClientRect().height ?? 0) > 2 * parseFloat(getComputedStyle(el.parentElement).lineHeight) };
        });
        await ed((e, n) => e.commands.setTextSelection(1 + n), lead.length);
        await page.keyboard.press('Backspace');
        const back = await ed((e) => e.state.doc.firstChild.textContent.slice(0, 2));
        await ed((e) => e.commands.setTextSelection(1));
        await page.keyboard.press('Delete');
        const del = await ed((e) => e.state.doc.firstChild.textContent.slice(0, 2));
        capped.push(`${cap.text === lead && cap.tall}:${back}:${del}`);
      }
      check(capped.every((c) => c === 'true:Em:mo'), `a drop cap floats its whole letter and Backspace/Delete take it whole (${capped.join(' ')})`);

      // An index generates, takes a new heading on Update, drags elsewhere, and undo takes the move back.
      const heads = [1, 2, 1].map((l, i) => ({ type: 'heading', attrs: { level: l }, content: [{ type: 'text', text: `Head ${i}` }] }));
      await ed((e, h) => e.commands.setContent({ type: 'doc', content: [
        { type: 'tableOfContents', attrs: { index: 'toc', entries: null, maxLevel: 3, levelLeaders: [null, '-'] } },
        ...h.flatMap((x) => [x, { type: 'paragraph', content: [{ type: 'text', text: 'Body text under it.' }] }]),
        { type: 'paragraph', content: [{ type: 'text', text: 'tail' }] }] }), heads);
      await settle(page, true);
      const rows = () => page.evaluate(() => document.querySelectorAll('.tiptap-host .tiptap .toc .toc-entry').length);
      const tocAt = () => ed((e) => { let i = -1, k = 0; e.state.doc.forEach((n) => { if (n.type.name === 'tableOfContents') i = k; k++; }); return i; });
      const fresh = await rows();
      await ed((e) => e.chain().focus().insertContentAt(e.state.doc.content.size - 1, { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Head new' }] }).run());
      await ed((e) => e.commands.updateIndexes('all'));
      await settle(page);
      const updated = await rows();
      await ed((e) => { let pos = -1; e.state.doc.forEach((n, o) => { if (n.type.name === 'tableOfContents') pos = o; }); e.chain().focus().setNodeSelection(pos).run(); });
      // In view first: the page may still stand where the check before left it, the index under the ribbon.
      await page.locator('.tiptap-host .tiptap .toc').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = await page.locator('.tiptap-host .tiptap .toc').first().boundingBox();
      await page.mouse.move(box.x + 6, box.y + 6);
      await page.mouse.down();
      await page.mouse.move(box.x + 30, box.y + 40, { steps: 4 });
      const tail = await page.locator('.tiptap-host .tiptap p', { hasText: 'tail' }).last().boundingBox();
      await page.mouse.move(tail.x + 5, tail.y + tail.height - 2, { steps: 8 });
      await page.mouse.up();
      await settle(page);
      const moved = [await tocAt(), await rows()];
      await ed((e) => e.commands.undo());
      await settle(page);
      const undone = await tocAt();
      check(fresh === 3 && updated === 4 && moved[0] > 0 && moved[1] === 4 && undone === 0,
        `an index generates, updates, drags with its rows and undo takes the drag back (${JSON.stringify({ fresh, updated, moved, undone })})`);
    }


    // Hovering a change names its author; one the display menu's filter leaves out reads as
    // accepted, so it names nobody.
    {
      const rp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(rp, pageErrors, 'revtip: ');
      await rp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await rp.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 15_000 });
      await rp.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Plain words then ' },
        { type: 'text', text: 'inserted words', marks: [{ type: 'insertion', attrs: { id: 'r1', author: 'Ada Tip', date: '2026-08-14T10:00:00.000Z' } }] },
        { type: 'text', text: ' end.' }] }] }));
      const tipAfterHover = async () => {
        await rp.mouse.move(5, 5);
        await rp.locator('.tiptap-host .pm-insertion').first().hover();
        return rp.waitForSelector('.link-tooltip', { timeout: 1500 }).then((h) => h.textContent(), () => '');
      };
      const shown = await tipAfterHover();
      await rp.locator('.ribbon-tab', { hasText: 'Review' }).first().click();
      await rp.click('.ribbon [data-cmd="markupDisplay"]');
      await rp.locator('.ribbon-menu [role="menuitemcheckbox"]', { hasText: 'Insertions and deletions' }).click();
      await rp.keyboard.press('Escape');
      const filtered = await tipAfterHover();
      check(shown.includes('Ada Tip') && !filtered, `a change's tooltip names its author, none once the filter hides it (${JSON.stringify([shown, filtered])})`);
      await rp.close();
    }

    // The alt text pane: opened on a picture it takes the keys, Escape writes the text and
    // gives them back to the page, one undo takes it back; text typed for a picture deleted
    // meanwhile lands on no other picture.
    {
      const ap = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(ap, pageErrors, 'alt: ');
      await ap.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await ap.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 15_000 });
      const alts = () => ap.evaluate(() => {
        const out = [];
        document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((n) => { if (n.type.name === 'image') out.push(n.attrs.alt ?? ''); });
        return out;
      });
      const pick = (i) => ap.evaluate((i) => {
        const ed = document.querySelector('.tiptap-host .tiptap').editor;
        const at = [];
        ed.state.doc.descendants((n, p) => { if (n.type.name === 'image') at.push(p); });
        ed.chain().focus().setNodeSelection(at[i]).run();
      }, i);
      await ap.evaluate(() => {
        const src = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#4a8"/></svg>');
        const img = { type: 'image', attrs: { src, width: 40, height: 30 } };
        document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One ' }, img, img, { type: 'text', text: ' two.' }] }] });
      });
      await pick(0);
      await ap.locator('.ribbon-tab.contextual').first().click();
      await ap.click('.ribbon [data-cmd="altText"]');
      const area = ap.locator('.alt-text-pane textarea');
      await area.waitFor({ timeout: 5000 });
      const focused = await area.evaluate((el) => el === document.activeElement);
      await ap.keyboard.type('A green box');
      await ap.keyboard.press('Escape');
      const written = await alts();
      const back = await ap.evaluate(() => !!document.activeElement?.closest('.tiptap-host'));
      await ap.keyboard.press(`${MOD}+z`);
      await ap.waitForTimeout(300);
      const undone = [await alts(), await area.inputValue()];
      // Typed, then the picture goes before the pause writes it.
      await area.click();
      await ap.keyboard.type('Gone');
      await ap.evaluate(() => {
        const ed = document.querySelector('.tiptap-host .tiptap').editor;
        let at = -1;
        ed.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'image') at = p; });
        ed.view.dispatch(ed.state.tr.delete(at, at + 1));
      });
      await ap.waitForTimeout(1200);
      const left = await alts();
      check(focused && written.join('|') === 'A green box|' && back && undone[0].join('|') === '|' && undone[1] === '' && left.join('|') === '',
        `the alt text pane takes the keys, writes on Escape and gives them back, one undo takes it back, and a deleted picture's text lands on no other (${JSON.stringify({ focused, written, back, undone, left })})`);
      await ap.close();
    }

    // The raster PDF draws margins, page border, emphasis marks, column line and watermark (rasterPdf.mjs).
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkRasterPdf({ page, check });
    await checkRasterSelection({ page, check });
    await checkRasterTurned({ page, check });
    // The vector PDF's print page takes the lists', formulas' and shapes' looks over (rasterPdf.mjs).
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkVectorPage({ page, check });
    await checkTurnedCells({ page, check });
    await checkTurnedAcrossPages({ page, check });
    // The cases count on a new document's spacing, which the samples above replaced; a reload may write that back.
    const spans = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    await spans.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await spans.waitForSelector('.tiptap');
    await checkVectorSpans({ page: spans, check });
    await spans.close();
    await checkVectorIndex({ page, check });
    await checkVectorFrames({ page, check });
    await checkTextBothSides({ page, check, mod: MOD });
    await checkLineEnds({ page, check, browser: process.env.BROWSER });
    await checkVectorNotes({ page, check });
    await checkVectorFill({ page, check });
    // Rows end pages where the page's do (rasterPdf.mjs).
    await checkVectorRows({ page, check });
    await checkVectorDecor({ page, check });
    await checkVectorZones({ page, check });
    await checkVectorNumbers({ page, check });
    await checkVectorWidth({ page, check });
    await checkVectorBreaks({ page, check });
    // RTF carries a formula's picture for a reader without math (rasterPdf.mjs).
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkRtfFormulaPicture({ page, check });

    // A section's lines take the same columns in every engine, LibreOffice's (columnFill.mjs).
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkColumnFill({ page, check });
    await checkColumnBalance({ page, check });
    await checkColumnHyphens({ page, check });
    await checkColumnPageBreak({ page, check });
    await checkColumnPictures({ page, check });
    await checkColumnBands({ page, check });
    await checkColumnNotes({ page, check });
    await checkColumnPrint({ page, check });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkColumnTables({ page, check });
    await checkColumnLists({ page, check });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkSpanAcrossPages({ page, check });
    await checkSpanLines({ page, check });
    await checkSpanKept({ page, check });
    await checkTallSpan({ page, check });
    if ((process.env.BROWSER ?? 'chromium') === 'chromium') await checkTallSpanPdf({ page, check });
    await checkRowLook({ page, check });
    await checkCellWidths({ page, check });
    await checkTallRow({ page, check });
    await checkNotesBelowRows({ page, check });
  }

  if (inPart(3)) {
    // The modules from frameUi on take the page as the views leave it, so they share a part.
    // A note, a page break or a header the caret goes to is shown once laid out (caretReveal.mjs).
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkCaretReveal({ page, check, mod: MOD });
    await checkScrollAnchor({ page, check, mod: MOD });

    // Web, draft and outline view keep the document, the caret and the pages (views.mjs).
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await checkViews({ page, check });
    // Draft view's dotted page starts stand where print layout breaks, and pageless sheets fill the window.
    await checkDraftBreaks({ page, check });
    // Scrollbars that take room bring no second one along, on pages of its own (classicScrollbar.mjs).
    await classicScrollbar(PORT, check, pageErrors).catch((err) => check(false, `classic scrollbar threw: ${err.message ?? err}`));
    // The floating bars leave the caret's row free, and a click in any row lands there.
    await checkFloatingBars({ page, check });
    // Zoomed out, a one-line row and a narrow column take the click, their lines the drag (views.mjs).
    await checkZoomedTable({ page, check });

    // Pointer and dialog work on pictures and tables (frameUi.mjs); last, as it switches the unit and reloads.
    await page.bringToFront();
    await frameAndTableUi(page, check, MOD);
    // Charts, shapes, WordArt, Align and Group, Draw Table (objectsUi.mjs), and the same hidden.
    await objectsUi(page, check, MOD);
    // Its own catch: a throw in it reports itself and leaves the rest of the leg standing.
    await blockSelectUi(page, check).catch((err) => check(false, `block selection threw: ${err.message ?? err}`));
    // Clipboard pane: two copies, the older pasted back with its formatting (clipboardUi.mjs).
    await clipboardUi(page, check, MOD).catch((err) => check(false, `clipboard pane threw: ${err.message ?? err}`));
    // Insert ▸ Quick Parts: the AutoText library in two tabs of its own, a field from Document Property (quickPartsUi.mjs).
    await quickPartsUi(page, check, MOD).catch((err) => check(false, `quick parts threw: ${err.message ?? err}`));
    // The AutoText and templates pane, a folder on the quick access bar, 5,000 entries (textLibraryUi.mjs).
    await textLibraryUi(page, check).catch((err) => check(false, `text library threw: ${err.message ?? err}`));
    // Folders in that pane: made, dragged, moved by keys, deleted (libraryFoldersUi.mjs).
    await libraryFoldersUi(page, check).catch((err) => check(false, `library folders threw: ${err.message ?? err}`));

    // File ▸ Save as my template and the gallery's own section, in a context of its own (ownTemplatesUi.mjs).
    await ownTemplatesUi(page, check).catch((err) => check(false, `own templates threw: ${err.message ?? err}`));
    // Settings, AutoText and templates into one file and back (backupUi.mjs).
    await backupUi(page, check).catch((err) => check(false, `backup threw: ${err.message ?? err}`));
    // File ▸ Version history: restore as one undo step, open as new, the locks (versionHistoryUi.mjs).
    await versionHistoryUi(page, check, PORT + 1).catch((err) => check(false, `version history threw: ${err.message ?? err}`));
    // A full, a filling and a blocked browser storage (versionHistoryUi.mjs).
    await fullStorageUi(page, check).catch((err) => check(false, `full storage threw: ${err.message ?? err}`));
    // The Character dialog's Font features tab on the bundled fonts (fontFeaturesUi.mjs).
    await fontFeaturesUi(page, check, storeDoc).catch((err) => check(false, `font features threw: ${err.message ?? err}`));
    // The mail merge's preview by hand, Replace All's count (mailMergeUi.mjs).
    await mailMergeUi(page, check, MOD).catch((err) => check(false, `mail merge threw: ${err.message ?? err}`));
    // Its address labels, each at its place on two sheets (labelsUi.mjs).
    await labelsUi(page, check).catch((err) => check(false, `labels threw: ${err.message ?? err}`));
    // A list style starting at 3, a list restarted at 1 on it (listStartUi.mjs); last, as it clears the storage.
    await listStartUi(page, check).catch((err) => check(false, `list start threw: ${err.message ?? err}`));
    // Numbered headings in text boxes, on the page and in both PDFs (boxHeadings.mjs); clears the storage too.
    await boxHeadings(page, check).catch((err) => check(false, `box headings threw: ${err.message ?? err}`));
    // A caret set beside or inside a table but not in its text lands in text (tableCaret.mjs).
    await tableCaret(page, check).catch((err) => check(false, `table caret threw: ${err.message ?? err}`));
    await bandClick(page, check).catch((err) => check(false, `band click threw: ${err.message ?? err}`));
    await tableSteps(page, check).catch((err) => check(false, `table steps threw: ${err.message ?? err}`));
    await tableDialogs(page, check).catch((err) => check(false, `table dialogs threw: ${err.message ?? err}`));
    // A click on the ribbon or the status bar gives the keys back to the text (typingGoesOn.mjs).
    await controlTyping(page, check).catch((err) => check(false, `form control typing threw: ${err.message ?? err}`));
    await shapeTyping(page, check).catch((err) => check(false, `typing into a shape threw: ${err.message ?? err}`));
    await commentTyping(page, check).catch((err) => check(false, `typing after a comment threw: ${err.message ?? err}`));
    await chromeFocus(page, check).catch((err) => check(false, `typing goes on threw: ${err.message ?? err}`));
    // The quick access bar: its commands from any tab, menus at its buttons, right click and dialog (quickAccess.mjs); clears the storage too.
    await quickAccess(page, check).catch((err) => check(false, `quick access threw: ${err.message ?? err}`));
    await styleMenu(page, check).catch((err) => check(false, `style menu threw: ${err.message ?? err}`));
    // The Favorites tab: right click, groups, dialog, its commands from closed tabs (favorites.mjs); clears the storage too.
    await favorites(page, check).catch((err) => check(false, `favorites threw: ${err.message ?? err}`));
  }

  if (inPart(4)) {
    // Each on a browser or a page of its own: none needs a check before it.
    // The chrome sweep (chrome.mjs), on a dev server of its own beside the preview: every
    // control, menu entry and window in each selection context, and the hidden features.
    await sweepChrome({ port: PORT + 1, check });
    // After one visit, without a network: start, save, open (phoneOffline.mjs), on a server it stops.
    await phoneOffline(browser, PORT + 1, check);
    // The same windows and menus at a small phone's sizes, each control within reach (phoneScreens.mjs).
    await phoneScreens(browser, PORT + 1, check, pageErrors).catch((err) => check(false, `phone screens threw: ${err.message ?? err}`));
    // The values behind it (values.mjs): length units, keys, settings, field and form windows.
    const valueErrors = await sweepValues({ port: PORT + 1, check });
    check(valueErrors.length === 0, `the values sweep raised no page error${valueErrors.length ? `: ${valueErrors.slice(0, 3).join(' | ')}` : ''}`);
    // Hover hints, menus, balloons and toolbars read at 4.5:1 in each theme (floatingContrast.mjs), on a page of their own.
    await floatingContrast(browser, PORT, check, pageErrors).catch((err) => check(false, `floating contrast threw: ${err.message ?? err}`));
    // A band and a tab strip wider than the window: edge chevrons, the wheel sideways, the open tab in view, right to left too (bandScroll.mjs).
    await bandScroll(browser, PORT, check, pageErrors).catch((err) => check(false, `band scroll threw: ${err.message ?? err}`));
    // Under Restrict Editing every closed ribbon gate's control is disabled, grey and inert, pickers too (readGate.mjs).
    await readGate(browser, PORT, check, pageErrors).catch((err) => check(false, `read gate threw: ${err.message ?? err}`));
    await restrictedRoutes(browser, PORT, check, pageErrors).catch((err) => check(false, `restricted routes threw: ${err.message ?? err}`));
    // Lists, notes and breaks of a DOCX stand where Word puts them (docxPlaces.mjs).
    await docxPlaces(browser, PORT, check, pageErrors).catch((err) => check(false, `DOCX places threw: ${err.message ?? err}`));
    // A header's paragraph frame stands where the file places it, the address beside it and the body under the address (paragraphFrames.mjs).
    await paragraphFrames(browser, PORT, check, pageErrors).catch((err) => check(false, `paragraph frames threw: ${err.message ?? err}`));
    // Frames that follow each other in a header stand side by side, one height each, and end with the sheet.
    await framesInARow(browser, PORT, check, pageErrors).catch((err) => check(false, `frames in a row threw: ${err.message ?? err}`));
    // The page's text keeps clear of the frames of its header and footer (zoneHoles.mjs).
    await zoneHoles(browser, PORT, check, pageErrors).catch((err) => check(false, `header holes threw: ${err.message ?? err}`));
    // A shown header's tabs stand as the opened one's (zoneTabs.mjs).
    await zoneTabs(browser, PORT, check, pageErrors).catch((err) => check(false, `header tabs threw: ${err.message ?? err}`));
    // The floating toolbars leave the rotate grip and a header's logo free (frameTools.mjs).
    await frameTools(browser, PORT, check, pageErrors);
    // A missing western font's text beside an installed asian font (fontPair.mjs).
    await fontPair(browser, PORT, check, pageErrors).catch((err) => check(false, `font pair threw: ${err.message ?? err}`));
    // A line holding only a paragraph mark of its own size is that size (paragraphMark.mjs).
    await paragraphMark(browser, PORT, check, pageErrors).catch((err) => check(false, `paragraph mark threw: ${err.message ?? err}`));
    // The spelling language menu: all text, its submenu the paragraph or selection, undo, headers (languageMenu.mjs).
    await languageMenu(browser, PORT, check, pageErrors).catch((err) => check(false, `language menu threw: ${err.message ?? err}`));
    // The Review tab's Spelling button and its menu: checking off and on, the languages, F7 (spellingButton.mjs).
    await spellingButton(browser, PORT, check, pageErrors).catch((err) => check(false, `spelling button threw: ${err.message ?? err}`));
    // AutoCorrect of a word ended by Enter or Tab, and the dash keys (wordKeys.mjs).
    await wordKeys(browser, PORT, check, pageErrors).catch((err) => check(false, `word keys threw: ${err.message ?? err}`));
    // The dictation menu's languages, Telugu among them (spokenLanguages.mjs).
    await spokenLanguages(browser, PORT, check, pageErrors).catch((err) => check(false, `spoken languages threw: ${err.message ?? err}`));
    // A variable's description, in the dialog and as its field's tooltip (variableNotes.mjs).
    await variableNotes(browser, PORT, check, pageErrors).catch((err) => check(false, `variable descriptions threw: ${err.message ?? err}`));
    // Both reach the app's own modules, which only a dev server hands out.
    const modules = await devServer(PORT + 1);
    // The paragraph fields show the values in force and change nothing unasked (paragraphFields.mjs).
    await paragraphFields(browser, PORT + 1, check, pageErrors).catch((err) => check(false, `paragraph fields threw: ${err.message ?? err}`));
    // The dialogs whose changes wait for OK or Apply (draftDialogs.mjs).
    await draftDialogs(browser, PORT + 1, check, pageErrors).catch((err) => check(false, `draft dialogs threw: ${err.message ?? err}`));
    // The assistant's tool wraps a frame where it shows (frameTools.mjs).
    await toolWrap(browser, PORT + 1, check, pageErrors).catch((err) => check(false, `tool wrap threw: ${err.message ?? err}`));
    if (modules) process.kill(-modules.pid);
    // Contents and index rows carry the printed page number, in RTF and the vector PDF too (printedPages.mjs).
    await printedPages(browser, PORT, check, pageErrors).catch((err) => check(false, `printed pages threw: ${err.message ?? err}`));
  }

  if (inPart(5)) {
    // Endnotes below the text and on pages of their own, on the page and in the vector PDF (endnotes.mjs).
    await endnotes(browser, PORT, check, pageErrors).catch((err) => check(false, `endnotes threw: ${err.message ?? err}`));
    // A footnote longer than its page goes on at the next ones' feet (longNotes.mjs).
    {
      const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      collectErrors(page, pageErrors, 'long notes');
      await page.goto(`http://localhost:${PORT}/`);
      await checkLongNotes({ page, check }).catch((err) => check(false, `long notes threw: ${err.message ?? err}`));
      await page.close();
    }
    // The preview, the thumbnails and the raster pages show each page's own words, notes and pictures (pageCopies.mjs).
    await pageCopies(browser, PORT, check, pageErrors).catch((err) => check(false, `page copies threw: ${err.message ?? err}`));
  }

  if (inPart(4)) {
    // An updated contents keeps the tab behind its chapter numbers and its links (indexUpdate.mjs).
    await indexUpdate(browser, PORT, check, pageErrors).catch((err) => check(false, `index update threw: ${err.message ?? err}`));
    // The font and size boxes over empty cells and paragraphs and over selected cells (emptyMark.mjs).
    await emptyMark(browser, PORT, check, pageErrors).catch((err) => check(false, `empty mark threw: ${err.message ?? err}`));
    // Pasted HTML made to do harm brings its text and nothing that runs, loads or restyles (hostilePaste.mjs).
    await hostilePaste(browser, PORT, check, pageErrors).catch((err) => check(false, `hostile paste threw: ${err.message ?? err}`));
    // A picture the file only links to is never asked for and keeps its address (linkedPicture.mjs).
    await linkedPicture(browser, PORT, check, pageErrors).catch((err) => check(false, `linked picture threw: ${err.message ?? err}`));
    // On a phone (Pixel 7, iPhone 14): its keyboard, and a tab the system ends, its web view and panes (phoneInput.mjs, phoneSafety.mjs, phoneView.mjs).
    await phoneInput(browser, PORT, check, pageErrors).catch((err) => check(false, `phone input threw: ${err.message ?? err}`));
    await phoneSafety(browser, PORT, check, pageErrors).catch((err) => check(false, `phone safety threw: ${err.message ?? err}`));
    await phoneView(browser, PORT, check, pageErrors).catch((err) => check(false, `phone view threw: ${err.message ?? err}`));
    // The installed app: its last document again, the Back button, what other apps share (phoneApp.mjs).
    await phoneApp(browser, PORT, check, pageErrors);
    // A file, a page count and a print from web view, phone and desktop (viewNumbers.mjs).
    await viewNumbers(browser, PORT, check, pageErrors).catch((err) => check(false, `view numbers threw: ${err.message ?? err}`));
    await webSizes(browser, PORT, check, pageErrors).catch((err) => check(false, `web sizes threw: ${err.message ?? err}`));
  }

  if (inPart(1)) {
    // A page filled to its last line keeps its page count through Enter and Backspace (pageFill.mjs).
    await pageFill(browser, PORT, check, pageErrors).catch((err) => check(false, `page fill threw: ${err.message ?? err}`));
    await tallLines(browser, PORT, check, pageErrors).catch((err) => check(false, `tall lines threw: ${err.message ?? err}`));
    await longBlocks(browser, PORT, check, pageErrors).catch((err) => check(false, `long blocks threw: ${err.message ?? err}`));
    await belowFrames(browser, PORT, check, pageErrors).catch((err) => check(false, `below frames threw: ${err.message ?? err}`));
    await leadingFrames(browser, PORT, check, pageErrors).catch((err) => check(false, `leading frames threw: ${err.message ?? err}`));
    await runningTitles(browser, PORT, check, pageErrors).catch((err) => check(false, `running titles threw: ${err.message ?? err}`));
    await titleAtPageFoot(browser, PORT, check, pageErrors).catch((err) => check(false, `title at a page foot threw: ${err.message ?? err}`));
    await chapterNames(browser, PORT, check, pageErrors).catch((err) => check(false, `chapter names threw: ${err.message ?? err}`));
    await mixedZoneLooks(browser, PORT, check, pageErrors).catch((err) => check(false, `mixed zone looks threw: ${err.message ?? err}`));
    await hiddenBoxText(browser, PORT, check, pageErrors).catch((err) => check(false, `hidden box text threw: ${err.message ?? err}`));
    await emptyPaper(browser, PORT, check, pageErrors).catch((err) => check(false, `empty paper threw: ${err.message ?? err}`));
    await continuedSection(browser, PORT, check, pageErrors).catch((err) => check(false, `continued section threw: ${err.message ?? err}`));
    await tallRowInColumns(browser, PORT, check, pageErrors).catch((err) => check(false, `tall row in columns threw: ${err.message ?? err}`));
    // One that starts where no line of it fits leaves no edge on the page it moves from.
    await tallRowAtPageEnd(browser, PORT, check, pageErrors).catch((err) => check(false, `tall row at a page's end threw: ${err.message ?? err}`));
    await tallRows(browser, PORT, check, pageErrors).catch((err) => check(false, `tall rows threw: ${err.message ?? err}`));
    await keptWithNotes(browser, PORT, check, pageErrors).catch((err) => check(false, `blocks kept with noted ones threw: ${err.message ?? err}`));
    await emptyLinesAtPageEnd(browser, PORT, check, pageErrors).catch((err) => check(false, `empty lines at the page end threw: ${err.message ?? err}`));
    await setLinesAtPageEnd(browser, PORT, check, pageErrors).catch((err) => check(false, `lines of a set height at the page end threw: ${err.message ?? err}`));
    await cellLinesAtPageEnd(browser, PORT, check, pageErrors).catch((err) => check(false, `cell lines at the page end threw: ${err.message ?? err}`));
    await ownZoneHeights(browser, PORT, check, pageErrors).catch((err) => check(false, `own zone heights threw: ${err.message ?? err}`));
    await switchedZones(browser, PORT, check, pageErrors).catch((err) => check(false, `switched zones threw: ${err.message ?? err}`));
    await bandsBeside(browser, PORT, check, pageErrors).catch((err) => check(false, `bands side by side threw: ${err.message ?? err}`));
    await spacedAnchors(browser, PORT, check, pageErrors).catch((err) => check(false, `frames of spaced paragraphs threw: ${err.message ?? err}`));
    await framesSharingParagraph(browser, PORT, check, pageErrors).catch((err) => check(false, `frames sharing a paragraph threw: ${err.message ?? err}`));
    await bandsBelowHangingFrame(browser, PORT, check, pageErrors).catch((err) => check(false, `bands below a hanging frame threw: ${err.message ?? err}`));
    await picturesAtTextFoot(browser, PORT, check, pageErrors).catch((err) => check(false, `pictures at the text foot threw: ${err.message ?? err}`));
    await framesHeldInTextArea(browser, PORT, check, pageErrors).catch((err) => check(false, `frames held in the text area threw: ${err.message ?? err}`));
    await draggedEdges(browser, PORT, check, pageErrors).catch((err) => check(false, `dragged edges threw: ${err.message ?? err}`));
    await hyphenAtPageEnd(browser, PORT, check, pageErrors).catch((err) => check(false, `hyphen at the page end threw: ${err.message ?? err}`));
    await insertedPictures(browser, PORT, check, pageErrors).catch((err) => check(false, `inserted pictures threw: ${err.message ?? err}`));
    await captionedPictures(browser, PORT, check, pageErrors).catch((err) => check(false, `captioned pictures threw: ${err.message ?? err}`));
    await spacedBlocksAtPageEnd(browser, PORT, check, pageErrors).catch((err) => check(false, `spaced blocks threw: ${err.message ?? err}`));
    await recordedViews(browser, PORT, check, pageErrors).catch((err) => check(false, `recorded views threw: ${err.message ?? err}`));
    await revisionCards(browser, PORT, check, pageErrors).catch((err) => check(false, `revision cards threw: ${err.message ?? err}`));
    await navigatorViews(browser, PORT, check, pageErrors).catch((err) => check(false, `navigator views threw: ${err.message ?? err}`));
    await recordedGestures(browser, PORT, check, pageErrors).catch((err) => check(false, `recorded gestures threw: ${err.message ?? err}`));
    // Rows added or deleted above a table's page break leave no row in a margin (tableBreak.mjs).
    await tableBreak(browser, PORT, check, pageErrors).catch((err) => check(false, `table break threw: ${err.message ?? err}`));
    await cutTable(browser, PORT, check, pageErrors).catch((err) => check(false, `cut table threw: ${err.message ?? err}`));
  }

  if (inPart(5)) {
    // A phone's finger and screen keyboard (touch.mjs).
    await touchUi(browser, PORT, check, pageErrors).catch((err) => check(false, `touch threw: ${err.message ?? err}`));
    // After each of a seeded series of edits the pages paint as a second tab paints the document afresh.
    await layoutConsistency(browser, PORT, check, pageErrors).catch((err) => check(false, `layout consistency threw: ${err.message ?? err}`));
  }

} catch (err) {
  const at = (err.stack ?? '').split('\n').filter((l) => l.includes('dom/run.mjs')).map((l) => l.trim().replace(/^at /, '')).join(' ← ');
  check(false, `dom run threw: ${err.message ?? err}${at ? ` (at ${at})` : ''}`);
} finally {
  check(pageErrors.length === 0, pageErrors.length ? `no uncaught page errors — got: ${pageErrors.join(' | ')}` : 'no uncaught page errors');
  await browser.close();
  if (server) process.kill(-server.pid);
}
process.exit(failures.length ? 1 : 0);
