// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Records the collaboration video of edentext.app/about: Maya's window in a shared session
// while Jonas writes beside her and both chat. The built app (a build of its own, with a
// local relay) runs headless in Chromium at twice the pixels; screencast frames are encoded
// by the ffmpeg given as FFMPEG (default: `ffmpeg` on PATH) into site/about/collab-{theme}.mp4
// (a WebM came out larger), and the opening frame becomes collab-{theme}.webp, the poster.
// THEMES=light|dark limits it; PROBE=1 writes a screenshot per scene and no video.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, devServer, openApp } from '../../tests/browser.mjs';
import { startRelay } from '../../relay/server.mjs';

const PORT = +(process.env.VIDEO_PORT ?? 4871);
const RELAY_PORT = PORT + 1;
const DEV_PORT = PORT + 2;
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const OUT = process.env.VIDEO_OUT ?? join(ROOT, 'site/about');
const CACHE = join(ROOT, 'node_modules/.cache/collab-video');
const DIST = join(CACHE, 'dist');
const DOC = join(CACHE, 'Community garden plan.odt');
const THEMES = (process.env.THEMES ?? 'light,dark').split(',');
const PROBE = !!process.env.PROBE;
// The page shows the video at up to 1120 CSS pixels: this viewport at twice the pixels.
const VIEW = { width: 1120, height: 753 };
const SCALE = 2;
// Recorded at a natural pace, played this much faster.
const SPEED = +(process.env.VIDEO_SPEED ?? 1.4);
const ED = '.tiptap-host .tiptap';
const ORIGIN = `http://localhost:${PORT}`;

// The document, written with the app's exporter on a dev server of its own.
async function writeDocument() {
  const server = await devServer(DEV_PORT);
  const { browser, page } = await openApp(DEV_PORT);
  try {
    await page.goto(`http://localhost:${DEV_PORT}/`, { waitUntil: 'load' });
    await page.waitForSelector('.tiptap', { timeout: 60_000 });
    const b64 = await page.evaluate(async () => {
      const [{ buildOdt }, { exportArgs }, mod] = await Promise.all([
        import('/src/lib/export/odt.ts'), import('/scripts/showcase/lib.ts'), import('/scripts/site/collab.ts'),
      ]);
      const u8 = await buildOdt(...exportArgs(await mod.build()));
      let out = '';
      for (let i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return btoa(out);
    });
    await writeFile(DOC, Buffer.from(b64, 'base64'));
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
}

// A build that knows the local relay, apart from dist/, so no build with a localhost relay is left.
function buildApp() {
  execFileSync('npx', ['vite', 'build', '--outDir', DIST, '--emptyOutDir', '--logLevel', 'warn'],
    { cwd: ROOT, stdio: 'inherit', env: { ...process.env, VITE_COLLAB_RELAY: `ws://localhost:${RELAY_PORT}/relay` } });
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.xml': 'application/xml' };
function serve(root, port) {
  const server = createServer((req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, ORIGIN).pathname));
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

const ready = (page) => page.waitForFunction((q) => document.querySelector(q)?.getAttribute('contenteditable') === 'true', ED, { timeout: 30_000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, PROBE ? Math.min(ms, 200) : ms));

// Where `text` lies in the first paragraph holding it, and where that paragraph ends.
const find = (page, text) => page.evaluate(([q, text]) => {
  const ed = document.querySelector(q).editor;
  let hit = null;
  ed.state.doc.descendants((node, pos) => {
    if (hit || !node.isTextblock) return;
    const i = node.textContent.indexOf(text);
    if (i >= 0) hit = { from: pos + 1 + i, to: pos + 1 + i + text.length, end: pos + node.nodeSize - 1 };
  });
  return hit;
}, [ED, text]);
const select = (page, from, to = from) => page.evaluate(([q, from, to]) => {
  document.querySelector(q).editor.chain().focus(null, { scrollIntoView: false }).setTextSelection({ from, to }).run();
}, [ED, from, to]);

// A pointer for Maya, as a headless page draws none.
const pointer = (page) => page.evaluate(() => {
  document.body.insertAdjacentHTML('beforeend', `<svg id="video-pointer" viewBox="0 0 22 22" style="position: fixed; z-index: 99999; left: 0; top: 0; width: 22px; height: 22px; pointer-events: none; filter: drop-shadow(0 1px 2px rgb(0 0 0 / 35%)); transform: translate(797px, 618px)"><path d="M3 2l15 8.5-6.5 1.6L8.6 19z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>`);
  addEventListener('mousemove', (e) => { document.getElementById('video-pointer').style.transform = `translate(${e.clientX - 3}px, ${e.clientY - 2}px)`; }, true);
});
function mover(page) {
  let at = { x: 800, y: 620 };
  const moveTo = async (x, y) => {
    const steps = PROBE ? 1 : Math.max(10, Math.round(Math.hypot(x - at.x, y - at.y) / 18));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, e = t * t * (3 - 2 * t);
      await page.mouse.move(at.x + (x - at.x) * e, at.y + (y - at.y) * e);
      await page.waitForTimeout(PROBE ? 0 : 16);
    }
    at = { x, y };
  };
  const click = async (sel) => {
    const box = await page.locator(sel).locator('visible=true').first().boundingBox();
    await moveTo(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(150);
    await page.mouse.click(at.x, at.y);
    await sleep(200);
  };
  return { moveTo, click, park: () => page.mouse.move(at.x, at.y) };
}

async function record(browser, theme) {
  const tmp = join(CACHE, theme);
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  const person = async (name, opts) => {
    const ctx = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block', colorScheme: theme, ...opts });
    await ctx.addInitScript(([name, theme]) => {
      localStorage.setItem('edentext-user-name', name);
      localStorage.setItem('edentext-theme', theme);
      localStorage.setItem('edentext-length-unit', 'in');
    }, [name, theme]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(`  ${name}: page error: ${e}`));
    page.on('dialog', (d) => d.accept().catch(() => {}));
    return page;
  };
  const maya = await person('Maya', { viewport: null });
  const jonas = await person('Jonas', { viewport: null });
  const shot = async (name) => { if (PROBE) await maya.screenshot({ path: join(tmp, `probe-${name}.png`) }); };

  await maya.goto(`${ORIGIN}/`, { waitUntil: 'load' });
  await ready(maya);
  await maya.setInputFiles('input.file-input', DOC);
  await maya.waitForFunction((q) => document.querySelector(q).textContent.includes('Next steps'), ED, { timeout: 30_000 });
  await maya.click('.ribbon [data-cmd="share"]');
  await maya.click('dialog[open] [data-cmd="collabStart"]');
  const link = await maya.getAttribute('dialog[open] [data-link="edit"] [data-url]', 'data-url', { timeout: 20_000 });
  await maya.click('dialog[open] .actions .primary');
  await jonas.goto(link, { waitUntil: 'load' });
  await ready(jonas);
  await jonas.waitForFunction((q) => document.querySelector(q).textContent.includes('Next steps'), ED, { timeout: 30_000 });
  await maya.waitForSelector('.statusbar .session-group .person', { timeout: 20_000 });

  // Maya's window settles: the session's pointer-out shown, the chat open, the strip at its
  // start, no line on who joined, no spelling marks; Jonas's chat is open as he joined.
  await maya.click('.statusbar .session-group .collab-btn');
  await maya.keyboard.press('Escape');
  await maya.click('.statusbar [data-cmd="chatToggle"]');
  await maya.waitForSelector('.chat-pane textarea:not([disabled])');
  if (!(await jonas.isVisible('.chat-pane textarea'))) await jonas.click('.statusbar [data-cmd="chatToggle"]');
  await maya.waitForSelector('.collab-news [data-news]', { state: 'detached', timeout: 20_000 }).catch(() => {});
  await maya.addStyleTag({ content: '::highlight(spell-error), ::highlight(grammar-error) { text-decoration: none !important; }' });
  await maya.evaluate(() => { for (const el of document.querySelectorAll('header *, .ribbon *')) if (el.scrollLeft) el.scrollLeft = 0; });
  await maya.evaluate(() => { document.querySelector('.editor').scrollTop = 70; });
  await pointer(maya);
  const mouse = mover(maya);
  await mouse.park();
  await select(jonas, (await find(jonas, 'a summer fair')).end);
  await select(maya, (await find(maya, 'in daylight hours')).end);
  await maya.waitForTimeout(1500);
  await shot('start');

  // Screencast frames with the time each was drawn; the concat list holds each that long.
  const frames = [];
  const cdp = await maya.context().newCDPSession(maya);
  if (!PROBE) {
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = join(tmp, `${String(frames.length).padStart(5, '0')}.jpg`);
      frames.push({ file, t: metadata.timestamp, write: writeFile(file, Buffer.from(data, 'base64')) });
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: VIEW.width * SCALE, maxHeight: VIEW.height * SCALE, everyNthFrame: 1 });
  }
  const type = (page, text, delay) => page.keyboard.type(text, { delay: PROBE ? 0 : delay });
  const chat = async (page, text, delay = 0) => {
    if (delay) await type(page, text, delay);
    else await page.fill('.chat-pane textarea', text);
    await page.keyboard.press('Enter');
  };
  const t0 = Date.now() / 1000;
  await sleep(1400);

  // Both write at once, each in a paragraph of their own.
  await Promise.all([
    type(jonas, ' Anything left over goes into a fund for seeds and repairs.', 70),
    (async () => { await sleep(500); await type(maya, ' We still need volunteers for the first two weekends, when the beds are built and the soil is delivered.', 48); })(),
  ]);
  await shot('typed');
  await sleep(500);
  await jonas.focus('.chat-pane textarea');
  await chat(jonas, 'The timber quote came in a little higher. I’ll fix the total.');
  await sleep(1200);

  // Jonas corrects the figure while Maya makes her sentence bold from the ribbon.
  await Promise.all([
    (async () => {
      const hit = await find(jonas, '2,400');
      await select(jonas, hit.from, hit.to);
      await sleep(1600);
      await type(jonas, '2,650', 140);
    })(),
    (async () => {
      await sleep(300);
      const hit = await find(maya, 'We still need volunteers');
      await select(maya, hit.from, hit.end);
      await sleep(500);
      await mouse.click('.ribbon [data-cmd="bold"]');
      await sleep(600);
      await select(maya, hit.end);
    })(),
  ]);
  await shot('bold');
  await sleep(700);

  // Maya answers in the chat; Jonas adds a line to the next steps.
  await mouse.click('.chat-pane textarea');
  await sleep(200);
  await chat(maya, 'Thanks! Could you also ask whether they deliver?', 45);
  await sleep(1300);
  await chat(jonas, 'Sure, I’ll add it to the next steps.');
  await sleep(600);
  await select(jonas, (await find(jonas, 'water connection go.')).end);
  await Promise.all([
    type(jonas, ' Jonas will ask the hardware store about delivery.', 60),
    (async () => { await sleep(1200); await chat(maya, 'Perfect. I’ll send the draft round on Friday.', 45); })(),
  ]);
  await mouse.moveTo(980, 600);
  await shot('end');
  await sleep(2800);
  const t1 = Date.now() / 1000;
  if (!PROBE) await cdp.send('Page.stopScreencast');
  await Promise.all(frames.map((f) => f.write));
  await maya.context().close();
  await jonas.context().close();
  return { frames, t0, t1, tmp };
}

// Frames from t0 to t1 played SPEED times faster at 30 fps, then a short fade back into the
// opening frame, so the loop starts again where it ended.
async function encode(theme, { frames, t0, t1, tmp }) {
  const kept = frames.filter((f) => f.t < t1);
  const first = kept.findLastIndex((f) => f.t <= t0);
  const run = kept.slice(Math.max(0, first));
  const list = run.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, (run[i + 1]?.t ?? t1) - Math.max(f.t, t0)).toFixed(4)}`).join('\n');
  const concat = join(tmp, 'frames.txt');
  await writeFile(concat, `${list}\nfile '${run.at(-1).file}'\n`);
  const length = (t1 - t0) / SPEED;
  const FADE = 0.6;
  const graph = `[0:v]setpts=(PTS-STARTPTS)/${SPEED},fps=30,format=yuv420p,trim=duration=${length.toFixed(3)}[run];`
    + `[1:v]fps=30,format=yuv420p,trim=duration=${FADE + 0.1}[still];`
    + `[run][still]xfade=transition=fade:duration=${FADE}:offset=${(length - FADE).toFixed(3)},settb=1/30000[v]`;
  const inputs = ['-f', 'concat', '-safe', '0', '-i', concat, '-loop', '1', '-framerate', '30', '-i', run[0].file];
  const mp4 = join(OUT, `collab-${theme}.mp4`);
  const ff = (args) => execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
  ff([...inputs, '-filter_complex', graph, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', process.env.VIDEO_CRF ?? '20',
    '-profile:v', 'high', '-level', '5.0', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
  ff(['-i', run[0].file, '-c:v', 'libwebp', '-quality', '88', join(OUT, `collab-${theme}.webp`)]);
  for (const f of [mp4]) console.log(`${f}: ${(statSync(f).size / 1024).toFixed(0)} kB, ${length.toFixed(1)} s`);
}

await mkdir(CACHE, { recursive: true });
await writeDocument();
buildApp();
const server = await serve(DIST, PORT);
const relay = await startRelay({ port: RELAY_PORT });
// The screencast gives a frame in CSS pixels under an emulated scale, in device pixels under a real one.
const browser = await chromium.launch({ args: ['--no-sandbox', `--force-device-scale-factor=${SCALE}`, `--window-size=${VIEW.width},${VIEW.height}`] });
try {
  for (const theme of THEMES) {
    const take = await record(browser, theme);
    if (!PROBE) await encode(theme, take);
  }
} finally {
  await browser.close();
  await relay.close?.();
  server.close();
}
process.exit(0);
