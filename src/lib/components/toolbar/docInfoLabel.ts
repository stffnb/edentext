import type { Messages } from '../../i18n/locales/en';
import { t } from '../../i18n/i18n.svelte';
import type { DocInfoKind } from '../../editor/extensions/docInfoField';

// The name of a document-information field: the property's own label in File ▸ Properties.
export function docInfoName(m: Messages, kind: DocInfoKind): string {
  return kind === 'fileName' ? m.fields.fileName : kind === 'title' ? m.docProps.docTitle : m.docProps[kind];
}

export const docInfoLabel = (kind: DocInfoKind): string => docInfoName(t(), kind);
