// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import * as Y from 'yjs';

// Bold, a colour, a comment lie in Yjs as two bounds around the text. Another client's Enter,
// note or picture moves the part behind it into a text of its own, and typing can write bounds
// anew: no undo of the first client knows those. So a step also knows which letters it formatted, and how.

type Step = Y.UndoManager['undoStack'][number];
type Value = unknown;
/** The marks on a letter, by key; none is no entry. */
export type Formats = Record<string, Value>;
/** Letters, and the marks they are to have (null: not that one); `all`: and no others. */
export type Mark = { id: Y.ID; len: number; marks: Formats; all?: boolean };
// Letters of one text in order, also those the step left as they were (`was` equals `is`).
type Run = { id: Y.ID; len: number; was: Value; is: Value };
// `seen`: what there was then; any other letter came later.
type Change = { key: string; runs: Run[]; seen: Map<number, number> };

const steps = new WeakMap<Step, Change[]>();
const same = (a: Value, b: Value) => a === b || JSON.stringify(a) === JSON.stringify(b);
const at = (id: Y.ID, n: number) => Y.createID(id.client, id.clock + n);

const isNew = (tr: Y.Transaction, it: Y.Item) => it.id.clock >= (tr.beforeState.get(it.id.client) ?? 0);
const wasThere = (tr: Y.Transaction, it: Y.Item) => !isNew(tr, it) && (!it.deleted || Y.isDeleted(tr.deleteSet, it.id));

/** Tells the marks on an item of a text, before `tr` if given, reading each text once;
 *  undefined outside a text. */
export function formatsOf(tr?: Y.Transaction): (it: Y.Item | Y.GC) => Formats | undefined {
  const texts = new Map<Y.XmlText, Map<Y.Item, Formats>>();
  return (item) => {
    if (!(item instanceof Y.Item) || !(item.parent instanceof Y.XmlText)) return undefined;
    let all = texts.get(item.parent);
    if (!all) {
      texts.set(item.parent, all = new Map());
      let now: Formats = {};
      for (let it = item.parent._start; it; it = it.right) {
        if (tr ? !wasThere(tr, it) : it.deleted) continue;
        if (it.content instanceof Y.ContentFormat) {
          const { [it.content.key]: _, ...rest } = now;
          now = it.content.value === null ? rest : { ...rest, [it.content.key]: it.content.value };
        } else if (it.countable) all.set(it, now);
      }
    }
    return all.get(item);
  };
}

/** The marks that differ, as they are now. */
export const changed = (had: Formats, now: Formats): Formats =>
  Object.fromEntries([...new Set([...Object.keys(had), ...Object.keys(now)])].filter((k) => !same(had[k] ?? null, now[k] ?? null)).map((k) => [k, now[k] ?? null]));

/** Adds what a transaction of this client's formatted to the step it belongs to. */
export function noteFormats(tr: Y.Transaction, step: Step): void {
  const texts = new Map<Y.XmlText, Set<string>>();
  const look = (s: Y.Item | Y.GC) => {
    if (!(s instanceof Y.Item) || !(s.content instanceof Y.ContentFormat) || !(s.parent instanceof Y.XmlText)) return;
    texts.set(s.parent, (texts.get(s.parent) ?? new Set()).add(s.content.key));
  };
  tr.afterState.forEach((clock, client) => {
    const from = tr.beforeState.get(client) ?? 0;
    if (clock === from) return;
    const structs = tr.doc.store.clients.get(client)!;
    for (let i = Y.findIndexSS(structs, from); i < structs.length; i++) look(structs[i] as Y.Item | Y.GC);
  });
  Y.iterateDeletedStructs(tr, tr.deleteSet, look);
  const out: Change[] = [];
  for (const [text, keys] of texts) for (const key of keys) {
    const runs: Run[] = [];
    let was: Value = null, is: Value = null;
    for (let it = text._start; it; it = it.right) {
      const old = wasThere(tr, it);
      if (it.content instanceof Y.ContentFormat) {
        if (it.content.key !== key) continue;
        if (old) was = it.content.value;
        if (!it.deleted) is = it.content.value;
      } else if (old && !it.deleted && it.countable) {
        // Another who deletes it may put it back: only what is not collected can be told again.
        if (!same(was, is)) it.keep = true;
        const last = runs.at(-1);
        if (last && last.id.client === it.id.client && last.id.clock + last.len === it.id.clock && same(last.was, was) && same(last.is, is)) last.len += it.length;
        else runs.push({ id: it.id, len: it.length, was, is });
      }
    }
    out.push({ key, runs, seen: tr.afterState });
  }
  if (out.length) steps.set(step, [...(steps.get(step) ?? []), ...out]);
}

const meet = (a: Run, b: Run) => a.id.client === b.id.client && a.id.clock < b.id.clock + b.len && b.id.clock < a.id.clock + a.len;
const formats = ({ runs }: Change) => runs.some((r) => !same(r.was, r.is));

/**
 * The marks, before a pop, of letters its step left as they were though it wrote bounds beside
 * them (typing where a mark begins): those it puts back may be some another has taken back since.
 */
export function unchanged(tr: Y.Transaction, step: Step): Mark[] {
  const all = steps.get(step) ?? [], at = formatsOf();
  // Letters formatted twice in one step: only a mark none of its writes changed stays.
  const letters = all.filter((c) => !all.some((d) => d !== c && d.key === c.key && formats(d) && d.runs.some((r) => c.runs.some((q) => meet(r, q)))))
    .flatMap(({ key, runs }) => runs.filter((r) => same(r.was, r.is)).flatMap((run) => [...standing(tr, run)].map((it) => ({ it, key }))));
  // What another joined to such a text was there before the mark, and keeps its own.
  const late = typedSince(tr);
  for (const c of all) if (formats(c)) for (const [text, known] of textsOf(tr, c)) {
    for (let it = text._start; it; it = it.right) if (!it.deleted && it.countable && !known.has(it) && !late(c, it)) letters.push({ it, key: c.key });
  }
  return letters.map(({ it, key }) => ({ id: it.id, len: it.length, marks: { [key]: at(it)?.[key] ?? null } }));
}

/** Tells the step an undo or redo made what that one formatted. */
export function turnFormats(popped: Step, made: Step): void {
  const all = steps.get(popped);
  if (all) steps.set(made, all.toReversed().map(({ runs, ...c }) => ({ ...c, runs: runs.map((r) => ({ ...r, was: r.is, is: r.was })) })));
}

// Where each letter of a run stands now.
function* standing(tr: Y.Transaction, { id, len }: { id: Y.ID; len: number }): Generator<Y.Item> {
  for (let k = 0; k < len;) {
    let it = Y.getItem(tr.doc.store, at(id, k)) as Y.Item | Y.GC, off = id.clock + k - it.id.clock;
    let n = Math.min(len - k, it.length - off);
    for (let c = 0; it instanceof Y.Item && it.redone && c < 1000; c++) {
      const to = at(it.redone, off);
      it = Y.getItem(tr.doc.store, to) as Y.Item | Y.GC;
      off = to.clock - it.id.clock;
      n = Math.min(n, it.length - off);
    }
    if (it instanceof Y.Item && !it.deleted) {
      const x = Y.getItemCleanStart(tr, at(it.id, off));
      if (x.length > n) Y.getItemCleanStart(tr, at(x.id, n));
      yield x;
    }
    k += n;
  }
}

// The texts the letters of a change stand in now, with the run of each letter.
function textsOf(tr: Y.Transaction, { runs }: Change): Map<Y.XmlText, Map<Y.Item, Run>> {
  const out = new Map<Y.XmlText, Map<Y.Item, Run>>();
  for (const run of runs) for (const it of standing(tr, run)) {
    if (it.parent instanceof Y.XmlText) out.set(it.parent, (out.get(it.parent) ?? new Map()).set(it, run));
  }
  return out;
}

// Tells whether a letter was first written after a change was made, back through every copy.
function typedSince(tr: Y.Transaction): (change: Change, it: Y.Item) => boolean {
  let from: Map<number, { clock: number; len: number; src: Y.ID }[]> | null = null;
  const read = () => {
    const out: NonNullable<typeof from> = new Map();
    tr.doc.store.clients.forEach((structs) => { for (const s of structs) {
      if (!(s instanceof Y.Item) || !s.redone || s.parentSub !== null) continue;
      if (!out.has(s.redone.client)) out.set(s.redone.client, []);
      out.get(s.redone.client)!.push({ clock: s.redone.clock, len: s.length, src: s.id });
    } });
    return out;
  };
  return ({ seen }, { id }) => {
    from ??= read();
    for (let n = 0; n < 1000; n++) {
      const r = from.get(id.client)?.find((x) => x.clock <= id.clock && id.clock < x.clock + x.len);
      if (!r) break;
      id = at(r.src, id.clock - r.clock);
    }
    return id.clock >= (seen.get(id.client) ?? 0);
  };
}

/**
 * After an undo or redo took back the bounds it knows: letters it formatted that still have the
 * mark, in a text or by bounds another client wrote, change too, and so does what was typed
 * beside them since.
 */
export function carryFormats(tr: Y.Transaction, step: Step): boolean {
  let did = false;
  const late = typedSince(tr);
  for (const c of (steps.get(step) ?? []).filter(formats).toReversed()) {
    for (const [text, known] of textsOf(tr, c)) {
      const todo: { from: number; len: number; to: Value }[] = [];
      let pos = 0, value: Value = null, run = [...known.values()][0];
      for (let it = text._start; it; it = it.right) {
        if (it.deleted) continue;
        if (it.content instanceof Y.ContentFormat && it.content.key === c.key) value = it.content.value;
        if (!it.countable) continue;
        run = known.get(it) ?? run;
        if (!same(run.was, run.is) && same(value, run.is) && (known.has(it) || late(c, it))) todo.push({ from: pos, len: it.length, to: run.was });
        pos += it.length;
      }
      for (const { from, len, to } of todo) text.format(from, len, { [c.key]: to });
      did ||= !!todo.length;
    }
  }
  return did;
}

/** Gives letters that went back the marks the copy they come from had. */
export function keepFormats(tr: Y.Transaction, all: Mark[]): boolean {
  const at = formatsOf();
  const letters = all.flatMap((m) => [...standing(tr, m)].map((it) => ({ it, m })));
  const todo = letters.map(({ it, m }) => ({ it, set: changed(at(it) ?? {}, m.all ? m.marks : { ...at(it), ...m.marks }) }));
  let did = false;
  for (const { it, set } of todo) {
    if (!(it.parent instanceof Y.XmlText) || !Object.keys(set).length) continue;
    let pos = 0;
    for (let x = it.left; x; x = x.left) if (!x.deleted && x.countable) pos += x.length;
    it.parent.format(pos, it.length, set);
    did = true;
  }
  return did;
}
