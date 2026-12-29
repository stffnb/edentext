// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Conditions over the document's user variables, as conditional text tests them:
// comparisons (`name == "x"`, `!=`, `<`, `<=`, `>`, `>=`) joined by `and`, `or`, `not` and
// parentheses. Read in the editor's own spelling, LibreOffice's (`ooow:`, AND, OR, &&, ||,
// !, EQ, NEQ, …) and Word's IF field (nested DOCVARIABLE, COMPARE and `= AND(…)` fields).
// `«First Name»` (also `[First Name]`) reads a column of the mail merge's data source.

export type Operand = { kind: 'var'; name: string } | { kind: 'col'; name: string } | { kind: 'str'; value: string } | { kind: 'num'; value: number };
export type CompareOp = '==' | '!=' | '<' | '<=' | '>' | '>=';
export type Compare = { op: CompareOp; l: Operand; r: Operand };
export type Condition =
  | { op: 'and' | 'or'; a: Condition; b: Condition }
  | { op: 'not'; a: Condition }
  | Compare;

const isCompare = (c: Condition): c is Compare => 'l' in c;

type Tok = { t: 'id' | 'col' | 'str' | 'num' | 'op' | '(' | ')'; v: string };

const WORD_OPS: Record<string, string> = { EQ: '==', NEQ: '!=', L: '<', LT: '<', G: '>', GT: '>', LEQ: '<=', LE: '<=', GEQ: '>=', GE: '>=' };
const KEYWORDS: Record<string, string> = { AND: 'and', OR: 'or', NOT: 'not' };

function tokenize(src: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"') {
      let v = '';
      i++;
      while (i < src.length && src[i] !== '"') { if (src[i] === '\\' && (src[i + 1] === '"' || src[i + 1] === '\\')) i++; v += src[i++]; }
      if (src[i] !== '"') return null;
      i++;
      out.push({ t: 'str', v });
      continue;
    }
    if (c === '(' || c === ')') { out.push({ t: c, v: c }); i++; continue; }
    if (c === '«' || c === '[') {
      const end = src.indexOf(c === '[' ? ']' : '»', i);
      const v = src.slice(i + 1, end).trim();
      if (end < 0 || !v) return null;
      out.push({ t: 'col', v });
      i = end + 1;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '!=', '<>', '<=', '>=', '&&', '||'].includes(two)) {
      out.push({ t: 'op', v: two === '<>' ? '!=' : two === '&&' ? 'and' : two === '||' ? 'or' : two });
      i += 2;
      continue;
    }
    if ('<>=!'.includes(c)) { out.push({ t: 'op', v: c === '=' ? '==' : c === '!' ? 'not' : c }); i++; continue; }
    const num = /^-?\d+(?:[.,]\d+)?/.exec(src.slice(i));
    if (num && (c !== '-' || !out.length || out[out.length - 1].t === 'op')) {
      out.push({ t: 'num', v: num[0].replace(',', '.') });
      i += num[0].length;
      continue;
    }
    const id = /^[\p{L}_][\p{L}\p{N}_.]*/u.exec(src.slice(i));
    if (!id) return null;
    const upper = id[0].toUpperCase();
    if (KEYWORDS[upper]) out.push({ t: 'op', v: KEYWORDS[upper] });
    else if (WORD_OPS[upper]) out.push({ t: 'op', v: WORD_OPS[upper] });
    else out.push({ t: 'id', v: id[0] });
    i += id[0].length;
  }
  return out;
}

const COMPARE_OPS = new Set(['==', '!=', '<', '<=', '>', '>=']);

/** A condition in any of the spellings above (an `ooow:` prefix dropped), else null. */
export function parseCondition(src: string): Condition | null {
  const toks = tokenize(src.replace(/^\s*ooow:/, ''));
  if (!toks?.length) return null;
  let i = 0;
  const peek = () => toks[i];
  const operand = (): Operand | null => {
    const t = toks[i++];
    if (!t) return null;
    if (t.t === 'id') return { kind: 'var', name: t.v };
    if (t.t === 'col') return { kind: 'col', name: t.v };
    if (t.t === 'str') return { kind: 'str', value: t.v };
    if (t.t === 'num') return { kind: 'num', value: Number(t.v) };
    return null;
  };
  const unary = (): Condition | null => {
    const t = peek();
    if (!t) return null;
    if (t.t === 'op' && t.v === 'not') { i++; const a = unary(); return a && { op: 'not', a }; }
    if (t.t === '(') {
      i++;
      const a = or();
      if (peek()?.t !== ')') return null;
      i++;
      return a;
    }
    const l = operand();
    const op = peek();
    if (!l || op?.t !== 'op' || !COMPARE_OPS.has(op.v)) return null;
    i++;
    const r = operand();
    return r && { op: op.v as CompareOp, l, r };
  };
  const chain = (kind: 'and' | 'or', next: () => Condition | null) => (): Condition | null => {
    let a = next();
    while (a && peek()?.t === 'op' && peek().v === kind) {
      i++;
      const b = next();
      a = b && { op: kind, a, b };
    }
    return a;
  };
  const and = chain('and', unary);
  const or = chain('or', and);
  const c = or();
  return c && i === toks.length ? c : null;
}

const RANK = { or: 1, and: 2, not: 3 } as const;
const rank = (c: Condition) => (c.op === 'or' || c.op === 'and' || c.op === 'not' ? RANK[c.op] : 4);

const quote = (v: string) => `"${v.replace(/[\\"]/g, '\\$&')}"`;
const columnText = (name: string) => (name.includes('»') ? `[${name}]` : `«${name}»`);
export const odfColumn = (path: string) => (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(path) ? path : `[${path}]`);

/** A column as a text names it, on one line. */
export const fieldToken = (name: string): string => `«${name.replace(/\s+/g, ' ')}»`;

/** A text's words and the columns named in them (`«Name»`, any case), which `columns` holds. */
export function columnParts(text: string, columns: readonly string[] | null | undefined): (string | { column: string })[] {
  if (!columns?.length) return text ? [text] : [];
  const names = new Map(columns.map((c) => [fieldToken(c).toLowerCase(), c]));
  const out: (string | { column: string })[] = [];
  for (const part of text.split(/(«[^»]*»+)/)) {
    const column = names.get(part.toLowerCase()), last = out.length - 1;
    if (column !== undefined) out.push({ column });
    else if (part && typeof out[last] === 'string') out[last] += part;
    else if (part) out.push(part);
  }
  return out;
}

/** The table a column is written under where none is known: LibreOffice reads database.table.column. */
export const NO_MERGE_SOURCE = 'Database.Table';

/** The condition written out: the editor's spelling, or LibreOffice's (`ooow:`, AND, OR, NOT,
 *  a column under its `source`, "database.table"). */
export function formatCondition(c: Condition, style: 'ui' | 'odf' = 'ui', source: string = NO_MERGE_SOURCE): string {
  const operandText = (o: Operand) => (o.kind === 'var' ? o.name : o.kind === 'str' ? quote(o.value) : o.kind === 'num' ? String(o.value)
    : style === 'odf' ? odfColumn(`${source}.${o.name}`) : columnText(o.name));
  const kw = (k: 'and' | 'or' | 'not') => (style === 'odf' ? k.toUpperCase() : k);
  const go = (c: Condition, min: number): string => {
    let s: string;
    if (isCompare(c)) s = `${operandText(c.l)} ${c.op} ${operandText(c.r)}`;
    else if (c.op === 'not') s = `${kw('not')} ${go(c.a, 5)}`;
    else s = `${go(c.a, RANK[c.op])} ${kw(c.op)} ${go(c.b, RANK[c.op] + 1)}`;
    return rank(c) < min ? `(${s})` : s;
  };
  const text = go(c, 0);
  return style === 'odf' ? `ooow:${text}` : text;
}

/** Every variable name the condition reads. */
export function conditionVars(c: Condition): string[] {
  if (isCompare(c)) return [c.l, c.r].flatMap((o) => (o.kind === 'var' ? [o.name] : []));
  if (c.op === 'not') return conditionVars(c.a);
  return [...conditionVars(c.a), ...conditionVars(c.b)];
}

/** Every column of the data source the condition reads. */
export function conditionColumns(c: Condition): string[] {
  if (isCompare(c)) return [c.l, c.r].flatMap((o) => (o.kind === 'col' ? [o.name] : []));
  return [...conditionColumns(c.a), ...(c.op === 'not' ? [] : conditionColumns(c.b))];
}

// Every operand replaced by what `f` makes of it.
function mapOperands(c: Condition, f: (o: Operand) => Operand): Condition {
  if (isCompare(c)) return { ...c, l: f(c.l), r: f(c.r) };
  return c.op === 'not' ? { ...c, a: mapOperands(c.a, f) } : { ...c, a: mapOperands(c.a, f), b: mapOperands(c.b, f) };
}

/** Whether the condition reads a column of the data source. */
export const readsColumn = (c: Condition): boolean => conditionColumns(c).length > 0;

/** Bare names as the document means them: its variable, else a column of the source. An empty
 *  variable gives way too, as a save declares one for each name it does not know. */
export function bindColumns(c: Condition, vars: ReadonlyMap<string, string>, columns: Iterable<string>): Condition {
  const known = new Map(Array.from(columns, (n) => [n.toLowerCase(), n]));
  if (!known.size) return c;
  return mapOperands(c, (o) => {
    const column = o.kind === 'var' && !vars.get(o.name) ? known.get(o.name.toLowerCase()) : undefined;
    return column === undefined ? o : { kind: 'col', name: column };
  });
}

/** LibreOffice's database.table.column names, none of them a variable of the file, as
 *  columns; `source` is the table they name ("database.table"). */
export function columnsOfOdf(c: Condition, variables: ReadonlySet<string>): { condition: Condition; source: string | null } {
  let source: string | null = null;
  const condition = mapOperands(c, (o) => {
    const path = o.kind === 'col' || (o.kind === 'var' && !variables.has(o.name)) ? /^([^.]*\.[^.]*)\.(.+)$/.exec(o.name) : null;
    if (!path) return o;
    source ??= path[1] === NO_MERGE_SOURCE ? null : path[1];
    return { kind: 'col', name: path[2] };
  });
  return { condition, source };
}

/** A text of LibreOffice's conditional text as the editor holds it, and the column it is, if it
 *  names one of these tables ("database.table"). */
export function textOfOdf(v: string, tables: Iterable<string>): { text: string; column?: string; source?: string } {
  if (/^".*"$/s.test(v)) return { text: v.slice(1, -1) };
  const path = /^\[(.*)\]$/s.exec(v)?.[1] ?? v;
  for (const source of [NO_MERGE_SOURCE, ...tables]) {
    const column = path.startsWith(`${source}.`) ? path.slice(source.length + 1) : '';
    if (column) return { text: fieldToken(column), column, ...(source === NO_MERGE_SOURCE ? {} : { source }) };
  }
  return { text: v };
}

const numeric = (v: string) => v.trim() !== '' && Number.isFinite(Number(v.trim().replace(',', '.')));

type Values = { get: (name: string) => string | undefined };

/** Whether the condition holds for these variables and this record (its columns in lower
 *  case); null where it reads one not defined. */
export function evalCondition(c: Condition, vars: Values, record?: Values | null): boolean | null {
  if (!isCompare(c)) {
    if (c.op === 'not') { const a = evalCondition(c.a, vars, record); return a === null ? null : !a; }
    const a = evalCondition(c.a, vars, record), b = evalCondition(c.b, vars, record);
    return a === null || b === null ? null : c.op === 'and' ? a && b : a || b;
  }
  const value = (o: Operand) => (o.kind === 'var' ? vars.get(o.name) ?? null : o.kind === 'col' ? record?.get(o.name.toLowerCase()) ?? null : String(o.value));
  const l = value(c.l), r = value(c.r);
  if (l === null || r === null) return null;
  // Two numbers compare as numbers ("10" > "9"), anything else as text.
  const [a, b]: [string | number, string | number] = numeric(l) && numeric(r)
    ? [Number(l.trim().replace(',', '.')), Number(r.trim().replace(',', '.'))] : [l, r];
  switch (c.op) {
    case '==': return a === b;
    case '!=': return a !== b;
    case '<': return a < b;
    case '<=': return a <= b;
    case '>': return a > b;
    case '>=': return a >= b;
  }
}

/** Whether it holds, a variable or column without a value read as empty. */
export const conditionHolds = (c: Condition, vars: Values, record?: Values | null): boolean =>
  evalCondition(c, { get: (n) => vars.get(n) ?? '' }, { get: (n) => record?.get(n) ?? '' }) === true;

// ---- Word's IF field ----

/** A field of a DOCX instruction: its parts, nested fields among them, and its result. */
export type WordField = { instr: (string | WordField)[]; result: string };

const wordQuote = (v: string) => `"${v.replace(/[\\"]/g, '\\$&')}"`;
const WORD_OP: Record<CompareOp, string> = { '==': '=', '!=': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };

/** The DOCVARIABLE field reading a variable: its name quoted where it holds a space. */
export function docVariableInstr(name: string): string {
  return `DOCVARIABLE ${/[\s"]/.test(name) ? wordQuote(name) : name}`;
}

/** The MERGEFIELD instruction of a column, without switches. */
export const mergeFieldInstr = (name: string): string =>
  `MERGEFIELD ${/[\s"\\]/.test(name) || !name ? wordQuote(name) : name}`;

/** The column a MERGEFIELD instruction names and what follows the name, else null. */
export function mergeFieldOf(instr: string): { name: string; rest: string } | null {
  const m = /^\s*MERGEFIELD\s+(?:"((?:[^"\\]|\\.)*)"|([^\s"]+))(.*)$/is.exec(instr);
  return m ? { name: m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2], rest: m[3].replace(/\s+$/, '') } : null;
}

/**
 * Conditional text as Word's IF field: one comparison as `IF {DOCVARIABLE a} = "x" "A" "B"`,
 * more as `IF {= AND({COMPARE …}, …)} = 1 "A" "B"`; a column, in the texts too, is a MERGEFIELD. Nested fields carry their result.
 */
export function wordIfField(c: Condition, then: string, otherwise: string, vars: ReadonlyMap<string, string>, result: string, columns?: readonly string[] | null): WordField {
  const merge = (name: string): WordField => ({ instr: [mergeFieldInstr(name)], result: `«${name}»` });
  const side = (o: Operand): (string | WordField)[] => (o.kind === 'var'
    ? [{ instr: [docVariableInstr(o.name)], result: vars.get(o.name) ?? '' }]
    : o.kind === 'col' ? [merge(o.name)]
    : [o.kind === 'str' ? wordQuote(o.value) : String(o.value)]);
  const compare = (c: Compare) => [...side(c.l), ` ${WORD_OP[c.op]} `, ...side(c.r)];
  const text = (v: string) => [' "', ...columnParts(v, columns).map((p) => (typeof p === 'string' ? wordQuote(p).slice(1, -1) : merge(p.column))), '"'];
  const tail = [...text(then), ...text(otherwise)];
  if (isCompare(c)) return { instr: ['IF ', ...compare(c), ...tail], result };
  const formula = (c: Condition): (string | WordField)[] => {
    if (isCompare(c)) return [{ instr: ['COMPARE ', ...compare(c)], result: conditionHolds(c, vars) ? '1' : '0' }];
    if (c.op === 'not') return ['NOT(', ...formula(c.a), ')'];
    return [`${c.op.toUpperCase()}(`, ...formula(c.a), ', ', ...formula(c.b), ')'];
  };
  const held = conditionHolds(c, vars);
  return { instr: ['IF ', { instr: ['= ', ...formula(c)], result: held ? '1' : '0' }, ' = 1', ...tail], result };
}

type WTok = { t: 'field'; code: string } | { t: 'str'; v: string; columns?: string[] } | { t: 'word'; v: string };

// A merge field standing in a quoted text, of no switches but those keeping its formatting.
const NESTED_MERGE = /^\{ (MERGEFIELD\s+(?:"(?:[^"\\]|\\.)*"|[^\s"{}]+))\s*(?:\\\*\s*(?:MERGE|CHAR)FORMAT\s*)?\}/i;

// A DOCX instruction with its nested fields in braces → its tokens; a quoted string keeps its
// spaces, `\"` is a quote inside one and `\\` a backslash.
function wordTokens(code: string): WTok[] | null {
  const out: WTok[] = [];
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '{') {
      let depth = 0, j = i, inStr = false;
      for (; j < code.length; j++) {
        if (inStr && code[j] === '\\') { j++; continue; }
        if (code[j] === '"') inStr = !inStr;
        if (inStr) continue;
        if (code[j] === '{') depth++;
        else if (code[j] === '}' && --depth === 0) break;
      }
      if (depth) return null;
      out.push({ t: 'field', code: code.slice(i + 1, j).trim() });
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let v = '';
      const columns: string[] = [];
      i++;
      while (i < code.length && code[i] !== '"') {
        const merge = code[i] === '{' ? NESTED_MERGE.exec(code.slice(i)) : null;
        const column = merge && mergeFieldOf(merge[1])?.name;
        if (column) { v += fieldToken(column); columns.push(column); i += merge[0].length; continue; }
        if (code[i] === '\\' && (code[i + 1] === '"' || code[i + 1] === '\\')) i++;
        v += code[i++];
      }
      i++;
      out.push({ t: 'str', v, ...(columns.length ? { columns } : {}) });
      continue;
    }
    const m = /^(?:==|!=|<>|<=|>=|[=<>(),]|[^\s{}"(),=<>]+)/.exec(code.slice(i));
    if (!m) return null;
    out.push({ t: 'word', v: m[0] });
    i += m[0].length;
  }
  return out;
}

/** The variable a DOCVARIABLE instruction reads, else null. */
export function docVariableOf(instr: string): string | null {
  const m = /^\s*DOCVARIABLE\s+(?:"((?:[^"\\]|\\.)*)"|([^\s\\"]+))\s*((?:\\[*@#]\s*(?:"[^"]*"|[^\s\\"][^\s\\]*)\s*)*)$/i.exec(instr);
  return m ? (m[1] ?? m[2]).replace(/\\(["\\])/g, '$1') : null;
}

const fromWordOp: Record<string, CompareOp> = { '=': '==', '<>': '!=', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };

function wordOperand(t: WTok | undefined): Operand | null {
  if (!t) return null;
  if (t.t === 'field') {
    const name = docVariableOf(t.code), column = mergeFieldOf(t.code)?.name;
    return name !== null ? { kind: 'var', name } : column ? { kind: 'col', name: column } : null;
  }
  if (t.t === 'str') return { kind: 'str', value: t.v };
  if (/^-?\d+(?:\.\d+)?$/.test(t.v)) return { kind: 'num', value: Number(t.v) };
  return fromWordOp[t.v] || /[(),]/.test(t.v) ? null : { kind: 'str', value: t.v };
}

// `COMPARE a op b` or `= AND(…)/OR(…)/NOT(…)` over COMPARE fields → a condition.
function wordBoolField(code: string): Condition | null {
  const toks = wordTokens(code);
  if (!toks?.length) return null;
  const head = toks[0];
  if (head.t === 'word' && /^COMPARE$/i.test(head.v)) {
    const l = wordOperand(toks[1]), op = toks[2], r = wordOperand(toks[3]);
    return l && r && op?.t === 'word' && fromWordOp[op.v] && toks.length === 4 ? { op: fromWordOp[op.v], l, r } : null;
  }
  if (head.t !== 'word' || head.v !== '=') return null;
  let i = 1;
  const expr = (): Condition | null => {
    const t = toks[i++];
    if (t?.t === 'field') return wordBoolField(t.code);
    if (t?.t !== 'word' || !/^(AND|OR|NOT)$/i.test(t.v) || (toks[i] as { v?: string })?.v !== '(') return null;
    i++;
    const fn = t.v.toLowerCase() as 'and' | 'or' | 'not';
    const args: Condition[] = [];
    for (;;) {
      const a = expr();
      if (!a) return null;
      args.push(a);
      const sep = toks[i++] as { v?: string } | undefined;
      if (sep?.v === ')') break;
      if (sep?.v !== ',') return null;
    }
    if (fn === 'not') return args.length === 1 ? { op: 'not', a: args[0] } : null;
    return args.length >= 2 ? args.reduce((a, b) => ({ op: fn, a, b })) : null;
  };
  const c = expr();
  return c && i === toks.length ? c : null;
}

/**
 * Word's IF field (nested fields in braces) → its condition and two texts, where every
 * operand is a DOCVARIABLE or MERGEFIELD field or a literal; LibreOffice's export of its own condition
 * (`IF a == "x" "A" "B"`, bare names) is read too. Anything else: null. `columns`: those
 * the texts name (a MERGEFIELD in them, `«Name»` in the string).
 */
export function conditionFromWordIf(code: string): { condition: Condition; then: string; otherwise: string; columns?: string[] } | null {
  const toks = wordTokens(code);
  if (!toks || toks.length < 3 || toks[0].t !== 'word' || !/^IF$/i.test(toks[0].v)) return null;
  // Its texts: the last two tokens, or one where the false text is left out. One holding any
  // field but a plain merge field is no text to keep.
  const text = (t: WTok | undefined) => (t?.t === 'str' ? (/\{ [A-Z]{2,}\b[^}]*\}/.test(t.v) ? null : t.v) : t?.t === 'word' && !fromWordOp[t.v] ? t.v : null);
  const rest = toks.slice(1);
  const attempt = (n: number) => {
    const head = rest.slice(0, rest.length - n);
    const tail = rest.slice(rest.length - n).map((t) => (t.t === 'field' ? wordTokens(`"{ ${t.code} }"`)?.[0] ?? t : t));
    const texts = tail.map(text);
    const named = [...new Set(tail.flatMap((t) => (t.t === 'str' ? t.columns ?? [] : [])))];
    const columns = named.length ? { columns: named } : {};
    if (texts.some((x) => x === null)) return null;
    const [then = '', otherwise = ''] = texts as string[];
    if (head.length === 3) {
      const op = head[1];
      if (op.t === 'word' && fromWordOp[op.v]) {
        const boolField = head[0].t === 'field' ? wordBoolField(head[0].code) : null;
        const lit = wordOperand(head[2]);
        if (boolField && lit?.kind === 'num' && (op.v === '=' || op.v === '<>')) {
          const holds = (lit.value === 1) === (op.v === '=');
          return { condition: holds ? boolField : { op: 'not' as const, a: boolField }, then, otherwise, ...columns };
        }
        const l = wordOperand(head[0]), r = wordOperand(head[2]);
        if (l && r && (l.kind !== 'str' && l.kind !== 'num' || r.kind !== 'str' && r.kind !== 'num')) return { condition: { op: fromWordOp[op.v], l, r }, then, otherwise, ...columns };
      }
    }
    // LibreOffice's own spelling, written without nested fields.
    if (head.length && head.every((t) => t.t !== 'field')) {
      const src = head.map((t) => (t.t === 'str' ? wordQuote(t.v) : (t as { v: string }).v)).join(' ');
      const condition = /==|!=|&&|\|\||\b(?:AND|OR|EQ|NEQ)\b/i.test(src) ? parseCondition(src) : null;
      if (condition) {
        const read = columnsOfOdf(condition, new Set());
        const [yes, no] = [then, otherwise].map((v) => textOfOdf(v, read.source ? [read.source] : []));
        const own = [yes, no].flatMap((v) => v.column ?? []);
        return { condition: read.condition, then: yes.text, otherwise: no.text, ...(own.length ? { columns: own } : columns) };
      }
    }
    return null;
  };
  return attempt(2) ?? attempt(1);
}
