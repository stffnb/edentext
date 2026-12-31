// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import pkg from './package.json' with { type: 'json' };

// The commit the build came from, so a user of the hosted app can identify the
// corresponding source (AGPL §13). Absent when building outside a git checkout.
const commit = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return '';
  }
})();

// Anonymous visit counting, only in a build with GOATCOUNTER set to the count endpoint
// (edentext.app); every other build ships neither the tag nor count.js.
function goatcounter(): Plugin {
  const endpoint = process.env.GOATCOUNTER;
  return {
    name: 'goatcounter',
    apply: 'build',
    transformIndexHtml: () =>
      endpoint
        ? [{ tag: 'script', attrs: { 'data-goatcounter': endpoint, async: true, src: './count.js' }, injectTo: 'head' }]
        : [],
    generateBundle() {
      if (!endpoint) return;
      const source = readFileSync(new URL('./scripts/goatcounter/count.js', import.meta.url), 'utf8');
      this.emitFile({ type: 'asset', fileName: 'count.js', source });
    },
  };
}

// The links to the site (PoweredBy.svelte ?from=embed, AboutDialog.svelte ?from=app) land on the page
// ATTRIBUTION_LANDING names, only in a build that sets it (edentext.app's deploy). First in the page, a
// top-level visit with exactly such a query leaves; the navigation stops the parser, so nothing else runs.
const LANDING_QUERIES = ['?from=embed', '?from=app'];
function attributionLanding(): Plugin {
  const landing = process.env.ATTRIBUTION_LANDING;
  const script = `<script>if (${JSON.stringify(LANDING_QUERIES)}.includes(location.search) && !location.hash && window === top) {
      location.replace(${JSON.stringify(landing)});
    }</script>`;
  return {
    name: 'attribution-landing',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => (landing ? html.replace(/(<meta charset="UTF-8" \/>)/, `$1\n    ${script}`) : html),
    },
  };
}

// Writes each language catalog's built file into index.html's inline script, which
// preloads the picked one; the service worker reads the same names to keep them all.
function localeChunks(): Plugin {
  return {
    name: 'locale-chunks',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const files: Record<string, string> = {};
        for (const chunk of Object.values(ctx.bundle ?? {})) {
          const id = chunk.type === 'chunk' ? chunk.facadeModuleId ?? chunk.moduleIds.at(-1) : null;
          const lang = id?.match(/\/i18n\/locales\/([\w-]+)\.ts$/)?.[1];
          if (lang && lang !== 'en') files[lang] = `./${chunk.fileName}`;
        }
        if (!html.includes('/*LOCALE_CHUNKS*/{}')) throw new Error('index.html lacks the locale chunk placeholder');
        return html.replace('/*LOCALE_CHUNKS*/{}', JSON.stringify(files));
      },
    },
  };
}

// Every build carries its license and the additional terms beside index.html, which names
// them (AGPL §7): the web app, the Docker image, the desktop app and the npm package alike.
function licenseFiles(): Plugin {
  return {
    name: 'license-files',
    apply: 'build',
    generateBundle() {
      for (const fileName of ['LICENSE', 'NOTICE.md']) this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName) });
    },
  };
}

// The app's stylesheet loads as a preload, which holds back no engine's first paint, so #splash
// shows at once (a script-added sheet would in WebKit); loaded, it turns into the stylesheet, and
// main.ts mounts only once that applies (window.__edentextStyles), so the app never runs unstyled.
// public/sw.js keeps every asset the entry document names. The chunks that open and save a
// file load on demand, so without this list the first offline start could write but not save.
function offlineFiles(): Plugin {
  return {
    name: 'offline-files',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const chunks = Object.values(bundle ?? {}).flatMap((c) => (c.type === 'chunk' ? [c] : []));
        const byName = new Map(chunks.map((c) => [c.fileName, c]));
        const wanted = new Set<string>();
        const add = (name: string) => {
          if (wanted.has(name) || html.includes(name)) return;
          wanted.add(name);
          byName.get(name)?.imports.forEach(add);
        };
        chunks.filter((c) => /\/src\/lib\/(export|import|storage)\/([a-zA-Z]+\/)?(odt|docx|macros|odf|ooxml|legacy|template|document|rtf|lcid)\.ts$/.test(c.facadeModuleId ?? '')).forEach((c) => add(c.fileName));
        Object.keys(bundle ?? {}).filter((n) => /\/zipWorker-[^/]*\.js$/.test(n)).forEach((n) => wanted.add(n));
        if (wanted.size < 4) throw new Error('index.html: the chunks that open and save files were not found');
        return html.replace('</head>', `  <script type="application/json" id="offline-files">${JSON.stringify([...wanted].map((n) => `./${n}`))}</script>\n  </head>`);
      },
    },
  };
}

function appStylesheet(): Plugin {
  return {
    name: 'app-stylesheet',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const links = [...html.matchAll(/\s*<link rel="stylesheet" crossorigin href="([^"]+)">/g)];
        if (!links.length) throw new Error('index.html: no stylesheet link from the build');
        const hrefs = JSON.stringify(links.map((m) => m[1]));
        const script = `<script>window.__edentextStyles = Promise.all(${hrefs}.map((href) => new Promise((done) => {
      const l = Object.assign(document.createElement('link'), { as: 'style', crossOrigin: '', href });
      const use = () => { l.onload = l.onerror = done; l.rel = 'stylesheet'; };
      if (l.relList.supports('preload')) Object.assign(l, { rel: 'preload', onload: use, onerror: use });
      else use();
      document.head.append(l);
    })));</script>`;
        return links.reduce((out, [tag], i) => out.replace(tag, i ? '' : `\n    ${script}`), html);
      },
    },
  };
}

// A Content-Security-Policy for the built page, the web app's and the desktop app's alike.
// Scripts come from the app itself (inline ones by hash) and wasm compiles; a document,
// a paste or a model's answer cannot run code. connect-src stays open for the AI endpoint
// and for the pictures of a pasted web page, fetched once; img-src shows no other origin.
function contentSecurityPolicy(): Plugin {
  const counter = process.env.GOATCOUNTER ? ` ${new URL(process.env.GOATCOUNTER).origin}` : '';
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
          .map(([, body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`);
        const policy = [
          "default-src 'self'",
          `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`,
          "style-src 'self' 'unsafe-inline'",
          `img-src 'self' data: blob:${counter}`,
          "font-src 'self' data: blob:",
          "media-src 'self' data: blob:",
          "connect-src 'self' * data: blob:",
          "worker-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ');
        return html.replace(/<head>/, `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}

// html2canvas 1.4.1 sorts a stacking context's negative z-indexes one place too low (its
// positive ones are right), so the page sheets at -200 covered the page border at -1 in the
// raster PDF. The fix is the positive branch's; the build fails if the code changes.
function html2canvasNegativeZ(): Plugin {
  const bad = /if \(order_1 > current\.element\.container\.styles\.zIndex\.order\) \{\s*index_1 = i;/;
  return {
    name: 'html2canvas-negative-z',
    transform(code, id) {
      if (!/[\\/]node_modules[\\/]html2canvas[\\/]/.test(id) || !code.includes('negativeZIndex.splice')) return null;
      if (!bad.test(code)) throw new Error('html2canvas: the negative z-index sort to patch is gone');
      return { code: code.replace(bad, 'if (order_1 >= current.element.container.styles.zIndex.order) {\nindex_1 = i + 1;'), map: null };
    },
  };
}

// EDENTEXT_MODULE names the entry of a module to compile in.
// It may stand outside this checkout: its packages are this one's, `$editor/…` is src/lib.
const root = dirname(fileURLToPath(import.meta.url));
const moduleEntry = process.env.EDENTEXT_MODULE ? resolve(process.env.EDENTEXT_MODULE) : null;
function compiledInModule(): Plugin {
  return {
    name: 'compiled-in-module',
    enforce: 'pre',
    resolveId(source, importer) {
      const outside = importer && !importer.startsWith(root + sep) && !importer.startsWith('\0');
      if (!moduleEntry || !outside || !/^(?:@[\w-]|[a-z])/.test(source)) return null;
      return this.resolve(source, resolve(root, 'src/main.ts'), { skipSelf: true });
    },
  };
}

export default defineConfig({
  // Relative asset URLs, so the same build works at the domain root and under a
  // subpath (GitHub Pages project site). sw.js and the manifest are relative too.
  base: './',
  plugins: [compiledInModule(), svelte(), licenseFiles(), goatcounter(), localeChunks(), appStylesheet(), offlineFiles(), attributionLanding(), contentSecurityPolicy(), html2canvasNegativeZ()],
  // The browsers the bundle promises to parse in; the CI browser matrix runs the
  // engines behind them (docs/headless-testing.md).
  build: { target: 'baseline-widely-available' },
  define: {
    __APP_VERSION__: JSON.stringify(commit ? `${pkg.version} (${commit})` : pkg.version),
  },
  // hunspell-asm's ESM chain calls CJS/UMD deps as functions that a bundler
  // yields as non-callable namespaces (glue → "runtimeModule is not a function";
  // nanoid → CANNOT_CALL_NAMESPACE). The CJS builds' require-interop fixes both.
  resolve: {
    alias: {
      '#module': moduleEntry ?? resolve(root, 'src/lib/modules/none.ts'),
      ...(moduleEntry ? { $editor: resolve(root, 'src/lib') } : {}),
      'hunspell-asm': 'hunspell-asm/dist/cjs/index.js',
      'emscripten-wasm-loader': 'emscripten-wasm-loader/dist/cjs/index.js',
      // Its ES build: unbundled in the dev server (html2canvasNegativeZ), the browser field's UMD has no default export.
      html2canvas: 'html2canvas/dist/html2canvas.esm.js',
    },
  },
  // harper.js/binary resolves its wasm through new URL('…', import.meta.url); the
  // dep optimizer rewrites that and loses the asset.
  // html2canvas stays out of it so html2canvasNegativeZ patches it in the dev server too.
  optimizeDeps: { exclude: ['harper.js', 'html2canvas'] },
  // A test leg's dev server bundles its deps into a cache of its own: another server or a
  // vitest run re-optimizing the shared one reloads the leg's pages mid-run.
  ...(process.env.EDENTEXT_VITE_CACHE ? { cacheDir: process.env.EDENTEXT_VITE_CACHE } : {}),
  // flatpak-builder output is a whole rootfs with symlink loops (var/run → /run).
  server: {
    watch: { ignored: ['**/desktop/flatpak/**'] },
    ...(moduleEntry ? { fs: { allow: [root, searchForWorkspaceRoot(dirname(moduleEntry))] } } : {}),
    // A leg's pages never take a hot update: a source edited mid-run would remount the
    // editor away from what the test bound to it (a collab leg's Yjs doc).
    ...(process.env.EDENTEXT_VITE_CACHE ? { hmr: false } : {}),
    // `npm run relay` beside the dev server, at the path a self-hosted image serves it.
    proxy: { '/relay': { target: `ws://localhost:${process.env.RELAY_PORT ?? 4390}`, ws: true } },
  },
  // Test-only config; never enters the production bundle (vitest is dev-only).
  // jsdom supplies a global DOMParser, so the export/import specs need no setup.
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.ts'],
    globals: false,
    // A build+re-import leg runs ~10s when the whole suite competes for the CPU,
    // well past vitest's 5s default.
    testTimeout: 60000,
    hookTimeout: 60000,
    // `npm run test:coverage` — untested src files appear at 0%, which is the point.
    coverage: {
      include: ['src/**/*.ts', 'src/**/*.svelte'],
      reporter: ['text-summary', 'html'],
    },
  },
});
