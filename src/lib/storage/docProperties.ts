// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { localDay } from '../utils/changeTime';
import { docKey, docStore } from './docScope';
import type { UserVariable } from '../editor/extensions/userFields';

// The document's descriptive metadata — LibreOffice's File ▸ Properties, Word's
// File ▸ Info. Written to ODF meta.xml and DOCX docProps/core.xml, read back on import.

export type DocProperties = {
  title: string;
  subject: string;
  // ODF dc:creator / meta:initial-creator, Word's dc:creator ("Author").
  author: string;
  // Comma-separated in the UI; ODF stores one meta:keyword per keyword.
  keywords: string;
  // LibreOffice calls it Comments, Word Comments too (dc:description).
  description: string;
  // LibreOffice's Custom Properties, Word's Advanced ▸ Custom: ODF meta:user-defined,
  // DOCX docProps/custom.xml. Absent when there are none.
  custom?: CustomProperty[];
  // User variables (ODF text:user-field-decl, DOCX w:docVars) that variable fields and
  // conditional text read. Absent when there are none.
  variables?: UserVariable[];
};

// A value is kept as text: a number in JavaScript form, `true`/`false`, a date as ISO.
export type CustomPropertyType = 'text' | 'number' | 'boolean' | 'date';
export type CustomProperty = { name: string; type: CustomPropertyType; value: string };
export const CUSTOM_PROPERTY_TYPES: CustomPropertyType[] = ['text', 'number', 'boolean', 'date'];

const KEY = docKey('edentext-doc-properties');

export const EMPTY_DOC_PROPERTIES: DocProperties = {
  title: '', subject: '', author: '', keywords: '', description: '',
};

export function loadDocProperties(): DocProperties {
  try {
    const raw = docStore.getItem(KEY);
    if (!raw) return { ...EMPTY_DOC_PROPERTIES };
    const data = JSON.parse(raw) as Partial<DocProperties>;
    return { ...EMPTY_DOC_PROPERTIES, ...pickStrings(data) };
  } catch {
    return { ...EMPTY_DOC_PROPERTIES };
  }
}

export function saveDocProperties(props: DocProperties): void {
  if (isEmptyDocProperties(props)) docStore.removeItem(KEY);
  else docStore.setItem(KEY, JSON.stringify(props));
}

export function isEmptyDocProperties(props: DocProperties): boolean {
  return !props.custom?.length && !props.variables?.length && (Object.keys(EMPTY_DOC_PROPERTIES) as (keyof DocProperties)[]).every((k) => !String(props[k] ?? '').trim());
}

// Keeps a file's own values from landing as `undefined` or a number.
function pickStrings(data: Partial<DocProperties>): Partial<DocProperties> {
  const out: Partial<DocProperties> = {};
  for (const key of Object.keys(EMPTY_DOC_PROPERTIES) as (keyof DocProperties)[]) {
    if (typeof data[key] === 'string') (out as Record<string, string>)[key] = data[key] as string;
  }
  const custom = cleanCustom(data.custom);
  if (custom.length) out.custom = custom;
  const variables = cleanVariables(data.variables);
  if (variables.length) out.variables = variables;
  return out;
}

/** The custom properties worth keeping: named, of a known type, each name once. */
export function cleanCustom(list: unknown): CustomProperty[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: CustomProperty[] = [];
  for (const p of list) {
    const name = typeof p?.name === 'string' ? p.name.trim() : '';
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const type = CUSTOM_PROPERTY_TYPES.includes(p.type) ? p.type as CustomPropertyType : 'text';
    out.push({ name, type, value: typeof p.value === 'string' ? p.value : String(p.value ?? '') });
  }
  return out;
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const numberOf = (v: string) => (v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : 0);
const dateOf = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? v : localDay(new Date()));

export const VARIABLE_DESCRIPTION_MAX = 300;

// One bounded line of plain text, whatever a file or the storage held.
const cleanDescription = (v: unknown): string => typeof v !== 'string' ? ''
  : Array.from(v.slice(0, 4 * VARIABLE_DESCRIPTION_MAX).replace(/[\s\p{Cc}\p{Cs}\uFFFE\uFFFF]+/gu, ' ').trim()).slice(0, VARIABLE_DESCRIPTION_MAX).join('').trim();

/** The user variables worth keeping: named, each name once, the value as text. */
export function cleanVariables(list: unknown): UserVariable[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: UserVariable[] = [];
  for (const v of list) {
    const name = typeof v?.name === 'string' ? v.name.trim() : '';
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const description = cleanDescription(v.description);
    out.push({ name, value: typeof v.value === 'string' ? v.value : String(v.value ?? ''), ...(description ? { description } : {}) });
  }
  return out;
}

// Word's document variables have no description: a custom XML part of the editor's own holds
// them by name, which Word and LibreOffice carry along unread.
export const VARIABLE_NOTES_NS = 'urn:edenoffice:names:edentext:variables:1.0';
export const VARIABLE_NOTES_ID = '{6D0B7C52-3E0F-4B7B-9C5B-7B1E6F2A9D41}';

/** The descriptions as that part's XML; empty where no variable has one. */
export function variableNotesDocx(list: UserVariable[] = []): string {
  const rows = cleanVariables(list).filter((v) => v.description).map((v) => `<variable name="${esc(v.name)}">${esc(v.description!)}</variable>`);
  return rows.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<variables xmlns="${VARIABLE_NOTES_NS}">${rows.join('')}</variables>` : '';
}

/** `{ variables }` where a file holds any, else nothing. */
export function withVariables(list: UserVariable[]): { variables?: UserVariable[] } {
  const variables = cleanVariables(list);
  return variables.length ? { variables } : {};
}

/** `{ custom }` where a file holds any, else nothing, so a document without keeps no key. */
export function withCustom(list: CustomProperty[]): { custom?: CustomProperty[] } {
  const custom = cleanCustom(list);
  return custom.length ? { custom } : {};
}

/** ODF meta.xml's meta:user-defined elements. */
export function customPropsOdf(list: CustomProperty[] = []): string {
  const odfType = { text: 'string', number: 'float', boolean: 'boolean', date: 'date' } as const;
  const value = (p: CustomProperty) => p.type === 'number' ? String(numberOf(p.value))
    : p.type === 'boolean' ? String(p.value === 'true') : p.type === 'date' ? dateOf(p.value) : p.value;
  return list.map((p) => `<meta:user-defined meta:name="${esc(p.name)}" meta:value-type="${odfType[p.type]}">${esc(value(p))}</meta:user-defined>`).join('');
}

/** A meta:user-defined element read back. */
export function customPropFromOdf(name: string, valueType: string | null, text: string): CustomProperty {
  const type: CustomPropertyType = valueType === 'float' || valueType === 'percentage' ? 'number'
    : valueType === 'boolean' ? 'boolean' : valueType === 'date' ? 'date' : 'text';
  // Midnight is a plain date: LibreOffice writes a DOCX date property back with a time.
  return { name, type, value: type === 'date' ? text.trim().replace(/T00:00:00(?:\.0+)?Z?$/, '') : text };
}

const VT_NUMBER = /^(?:i[1248]|ui[1248]|int|uint|r[48]|decimal)$/;

/** DOCX docProps/custom.xml, whole. */
export function customPropsDocx(list: CustomProperty[] = []): string {
  const vt = (p: CustomProperty) => {
    if (p.type === 'number') {
      const n = numberOf(p.value);
      return Number.isInteger(n) && Math.abs(n) < 2 ** 31 ? `<vt:i4>${n}</vt:i4>` : `<vt:r8>${n}</vt:r8>`;
    }
    if (p.type === 'boolean') return `<vt:bool>${p.value === 'true'}</vt:bool>`;
    if (p.type === 'date') { const d = dateOf(p.value); return `<vt:filetime>${d.length === 10 ? `${d}T00:00:00Z` : d}</vt:filetime>`; }
    return `<vt:lpwstr>${esc(p.value)}</vt:lpwstr>`;
  };
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
    + list.map((p, i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${esc(p.name)}">${vt(p)}</property>`).join('')
    + '</Properties>';
}

/** A custom.xml property read back from its value element's local name and text. */
export function customPropFromDocx(name: string, vtName: string, text: string): CustomProperty {
  if (VT_NUMBER.test(vtName)) return { name, type: 'number', value: text.trim() };
  if (vtName === 'bool') return { name, type: 'boolean', value: String(text.trim() === 'true' || text.trim() === '1') };
  // Midnight is a plain date, however the writer spells it.
  if (vtName === 'filetime' || vtName === 'date') return { name, type: 'date', value: text.trim().replace(/T00:00:00(?:\.0+)?Z?$/, '') };
  return { name, type: 'text', value: text };
}

// ODF keeps one meta:keyword per keyword, Word one comma-separated string.
export function keywordList(keywords: string): string[] {
  return keywords.split(',').map(k => k.trim()).filter(Boolean);
}
