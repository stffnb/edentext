// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a page's header and footer take from its text, [top, bottom] in px.
export type Reach = readonly [number, number];
type Held = { reach: Reach; heading: string | null };

// Independent circles settle one by one, each two passes; past this many the rest go at once.
const ONE_BY_ONE = 4;
const most = (a: Reach, b: Reach): Reach => [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
const same = (a: Reach, b: Reach) => a[0] === b[0] && a[1] === b[1];

/**
 * A footer naming the chapter begun on its page can grow with a heading at the page's foot,
 * push it to the next page and shrink again. Once the pages' reaches come round like that, the
 * page keeps the most they took: the heading stands on the next page and no text is covered.
 */
export class ReachHold {
  #held = new Map<number, Held>();
  #seen: { key: string; reaches: readonly Reach[] }[] = [];
  #edits: unknown = null;
  #checked: unknown = null;
  #rounds = 0;

  /** The pages held, by number. */
  get pages(): ReadonlyMap<number, Reach> { return new Map(Array.from(this.#held, ([page, h]) => [page, h.reach])); }

  #reachOf(reaches: readonly Reach[], page: number): Reach | null {
    const own = reaches[page - 1], held = this.#held.get(page)?.reach;
    return own ? (held ? most(own, held) : own) : null;
  }

  /**
   * The reaches a layout was measured with or asks for, page 1 first. True when they close a circle and a
   * page is newly held: the first that changes in it, as those after it mostly follow. `edits` stands
   * for the document's content; another one starts a new search.
   */
  meet(reaches: readonly Reach[], edits: unknown): boolean {
    if (edits !== this.#edits) { this.#edits = edits; this.#seen = []; this.#rounds = 0; }
    const key = reaches.join('|');
    if (this.#seen.at(-1)?.key === key) return false;
    const at = this.#seen.findIndex((s) => s.key === key);
    if (at < 0) { this.#seen.push({ key, reaches }); return false; }
    const circle = this.#seen.slice(at).map((s) => s.reaches);
    let found = false;
    for (let page = 1; page <= reaches.length; page++) {
      const own = this.#reachOf(reaches, page)!;
      const all = circle.map((r) => this.#reachOf(r, page) ?? own);
      if (all.every((r) => same(r, own))) continue;
      this.#held.set(page, { reach: all.reduce(most), heading: null });
      found = true;
      if (this.#rounds < ONE_BY_ONE) break;
    }
    this.#rounds++;
    this.#seen = [{ key, reaches }];
    return found;
  }

  /**
   * After an edit was laid out: lets go of each page whose heading no longer waits on the next one.
   * `waiting` names the heading that opens the page after `page` and would fit on `page` with the
   * room its zones ask for now, else null. True when a page was let go.
   */
  check(edits: unknown, reaches: readonly Reach[], waiting: (page: number, reach: Reach) => string | null): boolean {
    const first = edits !== this.#checked;
    this.#checked = edits;
    let freed = false;
    for (const [page, held] of [...this.#held]) {
      const own = reaches[page - 1], heading = own ? waiting(page, own) : null;
      if (heading !== null && held.heading === null) held.heading = heading;
      else if (first && (heading === null || heading !== held.heading)) { this.#held.delete(page); freed = true; }
    }
    if (freed) this.#seen = [];
    return freed;
  }

  clear(): boolean {
    const had = this.#held.size > 0;
    this.#held.clear();
    this.#seen = [];
    return had;
  }
}
