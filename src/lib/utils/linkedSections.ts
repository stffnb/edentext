// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A linked section: a run of top-level blocks carrying the same `linkSource`, the text of
// another document inserted with a link back to it (Insert ▸ Text from File). ODF keeps it
// as a `<text:section>` with `<text:section-source xlink:href>`, Word as an INCLUDETEXT
// field around the paragraphs; both hold the source's text as last inserted.

/** The top-level blocks that can carry a link (`linkedSection.ts`). */
export const LINK_CARRIERS = new Set(['paragraph', 'heading', 'table', 'bulletList', 'orderedList']);

type Block = { type?: string; attrs?: Record<string, unknown> | null };

export const linkOf = (b: Block): string | null =>
  LINK_CARRIERS.has(b.type ?? '') && typeof b.attrs?.linkSource === 'string' && b.attrs.linkSource ? b.attrs.linkSource : null;

/** The runs of consecutive blocks linked to one source, as [start, end) indexes. */
export function linkedRuns(blocks: readonly Block[]): { href: string; start: number; end: number }[] {
  const runs: { href: string; start: number; end: number }[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const href = linkOf(blocks[i]);
    if (!href) continue;
    const last = runs[runs.length - 1];
    if (last && last.href === href && last.end === i) last.end = i + 1;
    else runs.push({ href, start: i, end: i + 1 });
  }
  return runs;
}

/** The source of an INCLUDETEXT field instruction, or null for any other field. */
export function includeTextSource(instr: string): string | null {
  const m = /^\s*INCLUDETEXT\s+(?:"((?:[^"\\]|\\.)*)"|(\S+))/i.exec(instr);
  if (!m) return null;
  return (m[1] ?? m[2]).replace(/\\\\/g, '\\') || null;
}

/** The INCLUDETEXT instruction naming `href`; Word doubles a path's backslashes. */
export const includeTextInstr = (href: string) => `INCLUDETEXT "${href.replace(/\\/g, '\\\\').replace(/"/g, '')}"`;

// The editor (and Word) names a source by its path from the document's folder, as typed.
// ODF resolves a relative IRI against the package as if it were a folder: a file beside
// the document is `../name`, its spaces escaped (LibreOffice writes it so, probed).
const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i;

// A Windows drive path is no IRI (its drive reads as a scheme, its backslashes as name
// characters): ODF names it as a file URL, else LibreOffice resolves it beside the package.
const DRIVE = /^[a-z]:\\/i;
// LibreOffice saves it relative to the document even across the root, so on any other
// system it comes back as ../../C:/…: a first segment like "C:" can only be a drive.
const DRIVE_URL = /^(?:file:\/\/\/|(?:\.\.\/)+)([a-z]:\/.*)$/i;

/** A source as ODF's xlink:href. */
export function odfLinkHref(href: string): string {
  if (DRIVE.test(href)) return `file:///${encodeURI(href.replace(/\\/g, '/'))}`;
  return ABSOLUTE.test(href) ? href : `../${encodeURI(href.replace(/\\/g, '/'))}`;
}

/** An ODF xlink:href as the source the editor names. */
export function linkOfOdfHref(href: string): string {
  const drive = DRIVE_URL.exec(href);
  if (drive) { try { return decodeURI(drive[1]).replace(/\//g, '\\'); } catch { return href; } }
  if (!href.startsWith('../')) return href;
  try { return decodeURI(href.slice(3)); } catch { return href.slice(3); }
}

/** The document name a link's source is found under: its file name without folder or extension. */
export const linkDocName = (href: string) =>
  decodeURIComponent(href.split(/[\\/]/).pop() ?? href).replace(/\.(?:od[tm]|ott|do[ct][xm]|txt|md|markdown|html?|rtf)$/i, '');

/** Sets (or clears, with null) the link on every top-level block of `blocks` that can carry one. */
export function withLink<T extends Block>(blocks: T[], href: string | null): T[] {
  return blocks.map((b) => (LINK_CARRIERS.has(b.type ?? '') ? { ...b, attrs: { ...(b.attrs ?? {}), linkSource: href } } : b));
}
