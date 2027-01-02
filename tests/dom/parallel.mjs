// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The DOM run's five parts side by side on one machine, as CI runs them on five. Vite keeps
// one preview server per project (a lock under node_modules/.vite/lock), so this run builds,
// starts that one server and hands its port to every part; part 4's dev server has a cache,
// and so a lock, of its own. Each part logs to a file; the run ends with each part's count.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../browser.mjs';

const PARTS = [1, 2, 3, 4, 5];
const BROWSER = process.env.BROWSER ?? 'chromium';

// BROWSER=all: one build, then a run of this file per engine at the same time, each on ports of its own.
if (BROWSER === 'all') {
  if (!process.argv.includes('--no-build')) {
    const b = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], timeout: 600_000 });
    if (b.status !== 0) process.exit(1);
  }
  const from = +(process.env.DOM_PORT ?? 4185), dir = process.env.DOM_LOG_DIR;
  const runs = ['chromium', 'webkit', 'firefox'].map((engine, i) => spawn(process.execPath, [join(ROOT, 'tests/dom/parallel.mjs'), '--no-build'], {
    cwd: ROOT, stdio: 'inherit', env: { ...process.env, BROWSER: engine, DOM_PORT: String(from + i * 10), ...(dir ? { DOM_LOG_DIR: join(dir, engine) } : {}) },
  }));
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => runs.forEach((r) => r.kill(sig)));
  const codes = await Promise.all(runs.map((r) => new Promise((done) => r.once('close', (code) => done(code ?? 1)))));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const DEADLINE_MIN = +(process.env.DOM_PARALLEL_MIN ?? 40);
const LOGS = process.env.DOM_LOG_DIR ?? join(tmpdir(), `edentext-dom-${BROWSER}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(LOGS, { recursive: true });
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(1);

// A part's preview port and the dev server's beside it (PORT + 1) must both be free: a server
// already listening would be taken as this checkout's, and it may be another's.
const free = (port) => new Promise((r) => {
  const s = createServer().once('error', () => r(false)).once('listening', () => s.close(() => r(true)));
  s.listen(port);
});
async function pickPort() {
  if (process.env.DOM_PORT) {
    const p = +process.env.DOM_PORT;
    if (!(await free(p) && await free(p + 1))) throw new Error(`DOM_PORT ${p} or ${p + 1} is taken`);
    return p;
  }
  for (let p = 4185; p < 4385; p += 10) if (await free(p) && await free(p + 1)) return p;
  throw new Error('no free port pair from 4185 on');
}

// Everything this run started, by pid and start time, so a pid the system has since handed
// to another process is never signalled. Descendants are collected while their parents live:
// a browser or dev server a part starts runs in a process group of its own.
const own = new Map();
const started = (pid) => {
  try { return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' }).trim(); } catch { return ''; }
};
const track = (pid) => { if (pid && !own.has(pid)) own.set(pid, started(pid)); };
function collectDescendants() {
  let rows;
  try { rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }); } catch { return; }
  const kids = new Map();
  for (const line of rows.trim().split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!kids.has(ppid)) kids.set(ppid, []);
    kids.get(ppid).push(pid);
  }
  for (const root of [...own.keys()]) {
    if (!alive(root)) continue;
    const stack = [root];
    while (stack.length) for (const k of kids.get(stack.pop()) ?? []) { track(k); stack.push(k); }
  }
}
const alive = (pid) => { try { process.kill(pid, 0); return started(pid) === own.get(pid); } catch { return false; } };
async function stopAll(why) {
  collectDescendants();
  const left = [...own.keys()].filter(alive);
  if (!left.length) return;
  console.log(`${secs()} s: stopping ${left.length} process(es) this run started (${why})`);
  for (const pid of left) try { process.kill(pid, 'SIGTERM'); } catch {}
  // Playwright closes its browsers on SIGTERM; what still runs after that is killed.
  for (let i = 0; i < 50 && left.some(alive); i++) await new Promise((r) => setTimeout(r, 100));
  for (const pid of left.filter(alive)) try { process.kill(pid, 'SIGKILL'); } catch {}
}

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => {
  if (stopping) return;
  stopping = true;
  await stopAll(sig);
  process.exit(130);
});

const PORT = await pickPort();
if (!process.argv.includes('--no-build')) {
  console.log('building dist/…');
  const b = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: ['ignore', openSync(join(LOGS, 'build.log'), 'w'), 'pipe'], timeout: 600_000 });
  if (b.status !== 0) { console.error(`build failed (${b.status ?? b.signal}), see ${join(LOGS, 'build.log')}\n${b.stderr}`); process.exit(1); }
} else if (!existsSync(join(ROOT, 'dist/index.html'))) {
  console.error('--no-build without a dist/'); process.exit(1);
}

const serverLog = join(LOGS, 'preview.log');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'],
  { cwd: ROOT, stdio: ['ignore', openSync(serverLog, 'w'), openSync(serverLog, 'a')], detached: true });
track(server.pid);
let up = false;
for (let i = 0; i < 60 && !up && server.exitCode === null; i++) {
  await new Promise((r) => setTimeout(r, 500));
  up = await fetch(`http://localhost:${PORT}/`).then(() => true, () => false);
}
if (!up) {
  console.error(`preview server did not start on ${PORT}:\n${readFileSync(serverLog, 'utf8')}`);
  await stopAll('no server');
  process.exit(1);
}
console.log(`${BROWSER}: parts ${PARTS.join(', ')} on the preview at ${PORT}, the chrome and values sweeps' dev server at ${PORT + 1}; logs in ${LOGS}`);

// Each line gets the part's seconds in front, as the counts and the slowest step are read from it.
const parts = PARTS.map((n) => {
  const file = join(LOGS, `part-${n}.log`);
  const out = createWriteStream(file);
  const p0 = Date.now();
  const child = spawn(process.execPath, [join(ROOT, 'tests/dom/run.mjs')], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, BROWSER, DOM_PART: String(n), DOM_PORT: String(PORT) },
  });
  track(child.pid);
  const lines = { pass: 0, fail: [], done: false };
  let rest = '';
  const take = (chunk) => {
    const text = rest + chunk;
    const all = text.split('\n');
    rest = all.pop();
    for (const l of all) {
      out.write(`${((Date.now() - p0) / 1000).toFixed(1).padStart(7)} ${l}\n`);
      if (l.startsWith('✓ ')) lines.pass++;
      else if (l.startsWith('✗ ')) lines.fail.push(l);
    }
  };
  child.stdout.setEncoding('utf8').on('data', take);
  child.stderr.setEncoding('utf8').on('data', take);
  const done = new Promise((r) => child.once('close', (code, signal) => {
    if (rest) take('\n');
    lines.done = true;
    out.end();
    r({ code, signal, secs: (Date.now() - p0) / 1000 });
  }));
  return { n, file, lines, done };
});

// Descendants are noted every few seconds, and a heartbeat every minute says where each part is.
const watch = setInterval(collectDescendants, 3000);
const beat = setInterval(() => console.log(`${secs()} s: ${parts.map((p) => `${p.n}: ${p.lines.pass}✓ ${p.lines.fail.length}✗${p.lines.done ? ' done' : ''}`).join(' · ')}`), 60_000);
let timedOut = false;
const deadline = setTimeout(async () => {
  timedOut = true;
  console.log(`${secs()} s: past the ${DEADLINE_MIN}-minute limit`);
  await stopAll('deadline');
}, DEADLINE_MIN * 60_000);

const results = await Promise.all(parts.map((p) => p.done));
clearTimeout(deadline);
clearInterval(watch);
clearInterval(beat);
await stopAll('run over');

let red = timedOut;
console.log(`\n${BROWSER}, ${secs()} s in all${timedOut ? `, stopped at the ${DEADLINE_MIN}-minute limit` : ''}:`);
for (const [i, p] of parts.entries()) {
  const r = results[i];
  // A part that checked nothing, or exited otherwise than its checks say, crashed.
  const crashed = r.signal || p.lines.pass + p.lines.fail.length === 0 || (r.code !== 0) !== (p.lines.fail.length > 0);
  if (crashed || p.lines.fail.length) red = true;
  console.log(`  part ${p.n}: ${p.lines.pass} ✓, ${p.lines.fail.length} ✗, ${r.secs.toFixed(0)} s${crashed ? `, exit ${r.signal ?? r.code}` : ''} (${p.file})`);
  for (const l of p.lines.fail) console.log(`    ${l}`);
}
process.exit(red ? 1 : 0);
