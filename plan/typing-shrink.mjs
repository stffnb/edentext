// usage (repo root, after npm run build -- --outDir dist-x): OUTDIR=dist-x PORT=4720 JUSTIFY=1 SHRINK=1 node plan/typing-shrink.mjs
import { spawn } from 'node:child_process';
const W = process.cwd();
const { openApp, settle } = await import(W + '/tests/browser.mjs');
const PORT = +process.env.PORT;
const proc = spawn('npx', ['vite', 'preview', '--outDir', process.env.OUTDIR, '--port', String(PORT), '--strictPort'], { cwd: W, stdio: 'ignore', detached: true });
for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 500)); if (await fetch(`http://localhost:${PORT}/`).then(() => true).catch(() => false)) break; }
const { browser, page } = await openApp(PORT);
try {
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  const LOREM = 'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua'.split(' ');
  const long = { type: 'doc', content: [] };
  for (let i = 0; i < 1600; i++) {
    let s = '';
    for (let k = i; s.length < 300; k++) s += LOREM[k % LOREM.length] + ' ';
    long.content.push({ type: 'paragraph', ...(process.env.JUSTIFY ? { attrs: { textAlign: 'justify' } } : {}), content: [{ type: 'text', text: s.trim() }] });
  }
  await page.evaluate(([d, sh]) => { localStorage.setItem('edentext-doc', JSON.stringify(d)); if (sh) localStorage.setItem('edentext-justify-shrink', 'true'); }, [long, !!process.env.SHRINK]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });
  await settle(page, true);
  const info = await page.evaluate(() => ({ pages: /of (\d+)/.exec(document.querySelector('.statusbar').textContent)[1], shrink: document.querySelector('.paper').hasAttribute('data-justify-shrink'), spans: document.querySelectorAll('.tiptap [style*=word-spacing]').length }));
  console.log(JSON.stringify(info));
  const blocked = async () => { const t = performance.now(); await page.evaluate(() => new Promise((r) => setTimeout(r, 0))); return performance.now() - t; };
  const all = [];
  const tcdp = process.env.TRACE ? await page.context().newCDPSession(page) : null;
  const evs = [];
  if (tcdp) { tcdp.on('Tracing.dataCollected', (e) => evs.push(...e.value)); await tcdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' }); }
  const cdp = process.env.PROFILE ? await page.context().newCDPSession(page) : null;
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  for (const frac of [0, 0.5, 0, 0.5]) {
    await page.evaluate((f) => { const ed = document.querySelector('.tiptap').editor; const n = ed.state.doc.childCount; let pos = 0; const idx = Math.floor(f * n); for (let i = 0; i < idx; i++) pos += ed.state.doc.child(i).nodeSize; ed.commands.focus(pos + 1); }, frac);
    await page.waitForTimeout(300);
    for (const ch of 'The quick brown fox jumps') { const t = performance.now(); await page.keyboard.type(ch); await blocked(); all.push(performance.now() - t); }
    await settle(page, true);
  }
  if (cdp) {
    const { profile } = await cdp.send('Profiler.stop');
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const fn = new Map();
    profile.samples.forEach((id, i) => { const c = byId.get(id).callFrame; const k = `${c.functionName || '(anon)'} ${c.url.split('/').pop()}:${c.lineNumber + 1}`; fn.set(k, (fn.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000); });
    // inclusive for named functions
    const incl = new Map();
    const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const selfMs = new Map(); profile.samples.forEach((id, i) => selfMs.set(id, (selfMs.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000));
    for (const [id, ms] of selfMs) { const seen = new Set(); for (let x = id; x != null; x = parent.get(x)) { const c = byId.get(x).callFrame; const k = `${c.functionName || '(anon)'} ${c.url.split('/').pop()}:${c.lineNumber + 1}`; if (seen.has(k)) continue; seen.add(k); incl.set(k, (incl.get(k) ?? 0) + ms); } }
    console.log('self:\n' + [...fn].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `  ${v.toFixed(0).padStart(6)} ${k}`).join('\n'));
    console.log('incl:\n' + [...incl].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `  ${v.toFixed(0).padStart(6)} ${k}`).join('\n'));
  }
  if (tcdp) {
    const done = new Promise((r) => tcdp.once('Tracing.tracingComplete', r));
    await tcdp.send('Tracing.end'); await done;
    const agg = new Map();
    for (const e of evs) if (e.ph === 'X' && e.dur) { const a = agg.get(e.name) ?? [0, 0, 0]; a[0] += e.dur / 1000; a[1]++; a[2] += e.args?.elementCount ?? e.args?.beginData?.dirtyObjects ?? 0; agg.set(e.name, a); }
    console.log([...agg].sort((a, b) => b[1][0] - a[1][0]).slice(0, 14).map(([k, [ms, n, c]]) => `  ${ms.toFixed(0).padStart(6)} ms ${String(n).padStart(5)}x ${k} ${c || ''}`).join('\n'));
  }
  const s = [...all].sort((a, b) => a - b);
  const mean = all.reduce((a, b) => a + b, 0) / all.length;
  console.log(`keys ${all.length} mean ${mean.toFixed(1)} median ${s[s.length >> 1].toFixed(1)} p90 ${s[Math.floor(s.length * 0.9)].toFixed(1)} max ${s[s.length - 1].toFixed(1)}`);
  console.log('spans after', await page.evaluate(() => document.querySelectorAll('.tiptap [style*=word-spacing]').length));
  console.log(JSON.stringify(await page.evaluate(() => globalThis.__js?.slice(-60))));
} finally { await browser.close(); try { process.kill(-proc.pid); } catch {} }
