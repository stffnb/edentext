<script lang="ts" module>
  export type ExportKind = 'pdf' | 'txt' | 'md' | 'html' | 'rtf' | 'epub';
</script>

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import { featureOn } from '../features';
  import FormatDialog from './FormatDialog.svelte';
  import type { Messages } from '../i18n/locales/en';

  // File ▸ Export…: a copy of the document in another format under a name given here
  // first, as a download never reports the name it was saved under. PDF goes on to its
  // options (PdfExportDialog). Each format carries its old menu entry's command id, so
  // the search opens this dialog with that format chosen.
  let { open = $bindable(false), name = '', placeholder = '', onPick }: {
    open?: boolean;
    name?: string;
    placeholder?: string;
    onPick: (kind: ExportKind, name: string) => void;
  } = $props();

  const FORMATS: { id: ExportKind; cmd: string; label: (a: Messages['app']) => string }[] = [
    { id: 'pdf', cmd: 'pdfOptions', label: (a) => a.fmtPdf },
    { id: 'txt', cmd: 'exportText', label: (a) => a.fmtTxt },
    { id: 'md', cmd: 'exportMarkdown', label: (a) => a.fmtMd },
    { id: 'html', cmd: 'exportHtml', label: (a) => a.fmtHtml },
    { id: 'rtf', cmd: 'exportRtf', label: (a) => a.fmtRtf },
    { id: 'epub', cmd: 'exportEpub', label: (a) => a.fmtEpub },
  ];

  let value = $state('');
  // The last format picked stays chosen for the next export in this tab.
  let chosen = $state<string>('pdf');
  let shown = $derived(FORMATS.filter((f) => featureOn('exportFormats') || (f.id !== 'rtf' && f.id !== 'epub')));
  let kinds = $derived(shown.map((f) => f.id));
  let groups = $derived([{ items: shown.map((f) => ({ id: f.id, label: f.label(t().app), ext: f.id, cmd: f.cmd })) }]);

  // A name typed with the format's extension keeps only one.
  const bare = (s: string, k: string) => s.trim().replace(new RegExp(`\\.${k}$`, 'i'), '').trim();
</script>

<FormatDialog bind:open bind:name={value} bind:chosen cls="export-format" title={t().pdfExport.export} askName {placeholder} {groups} submit={t().pdfExport.export} go="export"
  onopen={() => { value = name; if (!kinds.includes(chosen as ExportKind)) chosen = 'pdf'; }}
  onpick={() => onPick(chosen as ExportKind, bare(value, chosen))} />
