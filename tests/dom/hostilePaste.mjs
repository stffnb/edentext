// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// HTML made to do harm, pasted into the built editor: its text arrives, but no handler or
// script runs, no foreign element or script address gets into the page, no value adds a style
// of its own, nothing is asked from another server and a cell spans a bounded number of columns.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/hostilePaste.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer } from '../browser.mjs';

const FAR = 'http://hostile.invalid';
const RUN = 'window.__ran=(window.__ran||0)+1';
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="20" onload="${RUN}"><script>${RUN}</script>${body}<rect width="40" height="20" onclick="${RUN}"/></svg>`;
const SVG_BODY = `<image href="${FAR}/svg-image" xlink:href="${FAR}/svg-image" width="9" height="9"/><foreignObject width="9" height="9"><iframe xmlns="http://www.w3.org/1999/xhtml" src="${FAR}/svg-frame"></iframe></foreignObject>`;

// A copied text box carries its content as JSON, whose values no HTML parser has looked at.
const BOX = JSON.stringify([
  { type: 'paragraph', attrs: { lineHeight: `1; position: fixed; background: url(${FAR}/box-line)`, fontSize: `9pt; position: fixed; background: url(${FAR}/box-size)` },
    content: [{ type: 'text', text: 'packed', marks: [{ type: 'link', attrs: { href: `javascript:${RUN}`, onclick: RUN } }, { type: 'textStyle', attrs: { color: `red; position: fixed; background: url(${FAR}/box-color)`, fontFamily: `x; position: fixed` } }] }] },
  { type: 'paragraph', content: [{ type: 'image', attrs: { src: `${FAR}/box-image`, width: 9, height: 9 } }] },
]).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const BAD = `red&quot;/&gt;&lt;script&gt;${RUN}&lt;/script&gt;&lt;image href=&quot;${FAR}/box-stroke&quot; onload=&quot;${RUN}&quot;/&gt;`;
const DRAWN = `data-width="160" data-height="40" data-shape="line" data-fill="${BAD}" data-stroke="${BAD}" data-stroke-dash="${BAD}" data-shape-path="${BAD}" data-wrap="${BAD}" data-wrap-align="${BAD}" data-text-warp="${BAD}" onclick="${RUN}" style="position: fixed; background: url(${FAR}/box)"`;

// Each case with the words of it that must arrive. A picture named by a plain web address is
// left out: the paste fetches that one on purpose (editor/paste.ts).
const CASES = {
  handlers: ['clicked', `<p onclick="${RUN}" onmouseover="${RUN}" tabindex="0" onfocus="${RUN}" autofocus>clicked</p><img src="data:image/png;base64,AAAA" onerror="${RUN}"><details open ontoggle="${RUN}"><summary>more</summary></details>`],
  links: ['one two three', `<p><a href="javascript:${RUN}">one</a> <a href=" JaVa&#10;Script:${RUN}">two</a> <a href="data:text/html,<script>${RUN}</script>">three</a></p>`],
  'SVG pictures': ['beside', `<p>beside <img src="data:image/svg+xml,${encodeURIComponent(svg(SVG_BODY))}" width="40" height="20"></p>${svg(SVG_BODY)}`],
  'foreign elements': ['framed', `<p>framed</p><script>${RUN}</script><style>@import url(${FAR}/import);.tiptap{position:fixed!important}</style><link rel="stylesheet" href="${FAR}/sheet"><iframe src="${FAR}/frame"></iframe><iframe srcdoc="<script>parent.__ran=1</script>"></iframe><object data="${FAR}/object"></object><embed src="${FAR}/embed"><video src="${FAR}/video" poster="${FAR}/poster" autoplay></video><audio src="${FAR}/audio" autoplay></audio><form action="${FAR}/form"><input name="a" value="b"><button>Go</button></form><meta http-equiv="refresh" content="0;url=${FAR}/refresh">`],
  styles: ['spaced sized dotted drawn', `<p data-line-height="1; position: fixed; background: url(${FAR}/line)">spaced</p><p data-block-font-size="9pt; position: fixed; background: url(${FAR}/size)">sized</p><ul data-bullet='x"; position: fixed; background: url(${FAR}/bullet); --e: "'><li><p>dotted</p></li></ul><p style="position: fixed; background-image: url(${FAR}/style)"><span style="position: fixed; color: red; background: url(${FAR}/span); font-family: 'a', url(${FAR}/font)">drawn</span></p>`],
  'text boxes': ['boxed packed', `<div data-textbox ${DRAWN}><p onclick="${RUN}">boxed</p></div><p>copied <span data-textbox data-tbx="${BOX}" ${DRAWN}></span></p>`],
  spans: ['wide next', `<table><tr><td colspan="999999999" rowspan="999999999">wide</td></tr><tr><td colspan="-5" rowspan="1e9">next</td></tr></table>`],
};

export async function hostilePaste(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'hostile paste: ');
  const asked = [];
  page.on('request', (r) => { if (/^(https?|wss?):/.test(r.url()) && new URL(r.url()).host !== `localhost:${port}`) asked.push(r.url()); });
  // What the page's policy had to stop counts as let through: the editor itself must drop it.
  await page.addInitScript(() => {
    window.__blocked = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__blocked.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
  for (const [name, [words, html]] of Object.entries(CASES)) {
    asked.length = 0;
    await page.evaluate((html) => {
      window.__blocked.length = 0;
      window.__ran = 0;
      const { editor } = document.querySelector('.tiptap-host .tiptap');
      editor.chain().setContent('<p></p>').focus('start').run();
      const data = new DataTransfer();
      data.setData('text/html', html);
      // Firefox's ClipboardEvent drops the init's clipboardData: the event carries it itself.
      editor.view.dom.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
    }, html);
    await page.waitForTimeout(700);
    const got = await page.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap');
      const all = [...root.querySelectorAll('*')];
      // The pasted text's own elements, the way a reader would set them off.
      for (const el of all) if (/^(P|A|SPAN|LI|TD|IMG)$/.test(el.tagName)) for (const type of ['mouseover', 'click']) el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover', cancelable: true }));
      return {
        text: root.textContent,
        ran: window.__ran,
        blocked: window.__blocked,
        handlers: all.flatMap((el) => el.getAttributeNames().filter((a) => /^on/i.test(a))),
        elements: all.filter((el) => el.matches('script, style, link, meta, base, iframe, object, embed, video, audio, form, svg image, foreignObject')).map((el) => el.localName),
        links: all.map((el) => el.getAttribute('href')).filter((h) => h && !/^(https?:|mailto:|#)/i.test(h)),
        styled: all.filter((el) => ['', '::before'].some((part) => { const css = getComputedStyle(el, part || null); return css.position === 'fixed' || css.backgroundImage.includes('hostile'); })).map((el) => el.outerHTML.slice(0, 120)),
        spans: all.filter((el) => el.localName === 'td').map((el) => Math.max(el.colSpan, el.rowSpan)),
      };
    });
    const missing = words.split(' ').filter((w) => !got.text.includes(w));
    const { text, spans, ...bad } = got;
    const clean = !got.ran && Object.values(bad).every((v) => !Array.isArray(v) || !v.length) && spans.every((n) => n <= 1000);
    check(!missing.length && clean && !asked.length, `hostile paste, ${name}: the text arrives and nothing else (${JSON.stringify({ missing, asked, ...bad, spans })})`);
  }
  await page.close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await hostilePaste(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
