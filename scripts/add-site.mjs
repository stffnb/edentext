// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Adds the pages only edentext.app serves (site/: the product page, the licensing page, the
// legal notice with the privacy policy, the redirect from the licensing page's old address
// and what they share in shared/) to a built dist/, as the Pages deploy does:
// `node scripts/add-site.mjs dist`.
// They stay out of the build itself, so no self-hosted copy, package or image carries them.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = fileURLToPath(new URL('../site', import.meta.url));
const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/add-site.mjs <built dist/ or an empty folder>');
mkdirSync(out, { recursive: true });

// dist/ holds LICENSE and the page lives in license/: Pages tells them apart, a macOS or
// Windows disk does not. There, write into an empty folder and serve it in front of dist/.
const files = readdirSync(SITE, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
const top = new Set(readdirSync(SITE));
for (const name of readdirSync(out)) {
  if (top.has(name)) throw new Error(`${name} is in ${out} already`);
  if ([...top].some((t) => t.toLowerCase() === name.toLowerCase()) && existsSync(join(out, name.toLowerCase())))
    throw new Error(`${out}/${name} and site/${name.toLowerCase()} are one name on this file system; write into an empty folder instead`);
}
cpSync(SITE, out, { recursive: true });

// The postal address of the legal notice is not in the repository: the deploy passes it as
// SITE_LEGAL_ADDRESS, lines separated by ";". A deploy without it fails; a local preview shows the gap.
const address = process.env.SITE_LEGAL_ADDRESS?.trim();
if (!address && process.env.CI) throw new Error('SITE_LEGAL_ADDRESS is not set: the legal notice needs a postal address');
const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const legal = join(out, 'legal', 'index.html');
writeFileSync(legal, readFileSync(legal, 'utf8').replace('{{LEGAL_ADDRESS}}',
  address ? address.split(/\s*[;\n]\s*/).filter(Boolean).map(escape).join('<br />\n            ') : '[address: set SITE_LEGAL_ADDRESS]'));

// The desktop installers carry their version in the name, so the product page's download
// links are filled in here: from the newest release that has every installer (a release gets
// them some time after it is made). Without an answer they stay on the releases page.
const INSTALLERS = { 'mac-arm': /-arm64\.dmg$/, 'mac-intel': /^EdenText-[\d.]+\.dmg$/, windows: /\.exe$/, appimage: /\.AppImage$/, deb: /\.deb$/ };
const FILES = 'https://github.com/stffnb/edentext/releases/download/';
const release = await fetch('https://api.github.com/repos/stffnb/edentext/releases?per_page=10', {
  headers: { accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
  signal: AbortSignal.timeout(10000),
}).then((answer) => (answer.ok ? answer.json() : []), () => [])
  .then((list) => (Array.isArray(list) ? list : []).filter((r) => !r.draft && !r.prerelease)
    .map((r) => ({ version: r.tag_name.replace(/^v/, ''), urls: Object.fromEntries(Object.entries(INSTALLERS).map(([key, name]) => [key, r.assets.find((a) => name.test(a.name))?.browser_download_url])) }))
    .find((r) => Object.values(r.urls).every((url) => url?.startsWith(FILES))));
const about = join(out, 'about', 'index.html');
writeFileSync(about, readFileSync(about, 'utf8')
  .replace(/href="[^"]*" data-installer="([\w-]+)"/g, (link, key) => (release ? `href="${escape(release.urls[key])}"` : link.replace(/ data-installer.*/, '')))
  .replace('{{RELEASE}}', release ? `Version ${escape(release.version)}, about` : 'About'));
console.log(release ? `downloads: version ${release.version}` : 'downloads: no release found, the links lead to the releases page');

// Each page gets a policy that lets only its own inline scripts (by hash) and the site's
// own files run; the product page also frames the editor and fetches its sample document.
// The editor hands a PDF over as a blob: download, which Firefox and WebKit check as a frame.
// The page's collaboration video is media.
const EXTRA = { 'about/index.html': " frame-src 'self' blob:; connect-src 'self'; media-src 'self';" };
const pages = files.filter((e) => e.name.endsWith('.html')).map((e) => relative(SITE, join(e.parentPath, e.name)));
for (const name of pages) {
  const page = join(out, name);
  // The site's scripts and style sheets keep their names across deploys, and the editor's
  // service worker answers such a file from its cache first: a version in the address makes
  // a changed one a new file, so a page never runs with the previous deploy's script.
  const html = readFileSync(page, 'utf8').replace(/\b(src|href)="(\/[^"?#]+\.(?:js|css))"/g, (ref, attr, path) => {
    const file = join(out, path);
    return existsSync(file) && top.has(path.split('/')[1]) ? `${attr}="${path}?v=${createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10)}"` : ref;
  });
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, body]) => ` 'sha256-${createHash('sha256').update(body).digest('base64')}'`);
  const scripts = `${/<script[^>]*\bsrc=/.test(html) ? " 'self'" : ''}${hashes.join('')}` || " 'none'";
  const styles = /<link[^>]*rel="stylesheet"/.test(html) ? " 'self' 'unsafe-inline'" : " 'unsafe-inline'";
  const policy = `default-src 'none'; script-src${scripts}; style-src${styles}; img-src 'self';${EXTRA[name.replaceAll('\\', '/')] ?? ''} base-uri 'none'; form-action 'none'`;
  writeFileSync(page, html.replace(/<head>/, `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`));
}

// The sitemap the build ships names the editor; the product and licensing pages join it
// here. The legal page and the redirect are noindex and stay out.
const sitemap = join(out, 'sitemap.xml');
if (existsSync(sitemap)) {
  let xml = readFileSync(sitemap, 'utf8');
  for (const path of ['/about/', '/license/']) {
    const loc = `https://edentext.app${path}`;
    if (!xml.includes(`<loc>${loc}</loc>`)) xml = xml.replace('</urlset>', `  <url>\n    <loc>${loc}</loc>\n  </url>\n</urlset>`);
  }
  writeFileSync(sitemap, xml);
}
console.log(`${out}: ${files.length} site files added`);
