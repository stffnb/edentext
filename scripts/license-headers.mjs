// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Puts the one-line license header, followed by one empty line, on every source file
// NOTICE.md covers; `--check` only lists the files that lack either and fails. A file whose
// first lines already name the AGPL-3.0-only and NOTICE.md keeps its own header.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const TEXT = 'SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md';
const COMMENT = {
  ts: (t) => `// ${t}`, mjs: (t) => `// ${t}`, js: (t) => `// ${t}`, cjs: (t) => `// ${t}`,
  css: (t) => `/* ${t} */`, svelte: (t) => `<!-- ${t} -->`, html: (t) => `<!-- ${t} -->`,
  sh: (t) => `# ${t}`, conf: (t) => `# ${t}`, py: (t) => `# ${t}`, bas: (t) => `' ${t}`,
};
const ROOTS = ['src', 'scripts', 'desktop', 'relay', 'docker', 'tests', 'index.html', 'vite.config.ts', 'svelte.config.js'];
// Under another license or not ours: the MIT helper and packages, a third-party script.
const EXCLUDE = [/^public\//, /^packages\//, /(^|\/)node_modules\//, /^scripts\/goatcounter\//];

const files = execFileSync('git', ['ls-files', '--', ...ROOTS], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && COMMENT[f.split('.').pop()] && !EXCLUDE.some((re) => re.test(f)));

const has = (src) => {
  const head = src.split('\n', 6).join('\n');
  return head.includes(TEXT) || (head.includes('AGPL-3.0-only') && head.includes('NOTICE.md'));
};

const check = process.argv.includes('--check');
const lacking = [];
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const line = COMMENT[f.split('.').pop()](TEXT);
  const shebang = src.startsWith('#!') ? src.slice(0, src.indexOf('\n') + 1) : '';
  const body = src.slice(shebang.length);
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  let fixed;
  if (body.startsWith(line + eol)) {
    // Our header: one empty line must follow it, unless nothing follows at all.
    const rest = body.slice(line.length + eol.length);
    if (rest === '' || rest.startsWith(eol)) continue;
    fixed = `${shebang}${line}${eol}${eol}${rest}`;
  } else if (has(src)) {
    continue;
  } else {
    fixed = `${shebang}${line}${eol}${body === '' ? '' : eol}${body}`;
  }
  lacking.push(f);
  if (!check) writeFileSync(f, fixed);
}
if (check && lacking.length) {
  console.error(`License header or the empty line after it missing (node scripts/license-headers.mjs adds it):\n  ${lacking.join('\n  ')}`);
  process.exit(1);
}
console.log(`${files.length} source files, ${check ? 'all with the license header' : `${lacking.length} given the header or the empty line after it`}`);
