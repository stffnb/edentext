// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Real-world documents that may not be committed live in one folder beside the main
// checkout, which every worktree finds; EDENTEXT_TESTDOCS names another. Their names and
// what a run records about them stay in that folder, never in the repository.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const beside = () => {
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
    return join(dirname(resolve(ROOT, common)), '..', 'edentext-testdocs');
  } catch { return join(ROOT, '..', 'edentext-testdocs'); }
};
export const LOCAL_DOCS = resolve(process.env.EDENTEXT_TESTDOCS ?? beside());

// Documents too long for the everyday run lie in a subfolder, read only on request.
export const LONG_DOCS = join(LOCAL_DOCS, 'long_documents');
const list = (dir) => (existsSync(dir)
  ? readdirSync(dir).filter((f) => /\.(odt|docx)$/i.test(f) && !/^(~\$|\._)/.test(f)).sort().map((f) => join(dir, f))
  : []);
export const localDocs = () => list(LOCAL_DOCS);
export const longDocs = () => list(LONG_DOCS);

// The cheapest documents that between them still show every trait any of them has: each
// pick is the one bringing the most uncovered traits for its load time.
export function coreSet(entries) {
  const left = new Set(entries.flatMap((e) => e.traits));
  const pool = [...entries];
  const picked = [];
  while (left.size && pool.length) {
    const gain = (e) => e.traits.filter((t) => left.has(t)).length / Math.max(e.ms, 500);
    pool.sort((a, b) => gain(b) - gain(a) || a.name.localeCompare(b.name));
    const best = pool.shift();
    const adds = best.traits.filter((t) => left.has(t));
    if (!adds.length) break;
    adds.forEach((t) => left.delete(t));
    picked.push({ ...best, adds });
  }
  return picked;
}
