<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import FormatDialog, { type FormatGroup } from './FormatDialog.svelte';

  type Kind = 'odt' | 'docx' | 'docm' | 'ott' | 'dotx' | 'dotm';

  // The format is settled here, before the bytes are built: a download cannot read one
  // back. Without a save picker the browser never reports the name either, so `askName`
  // asks for it here. Save As (`saveAs`) offers the templates too; the first Save of an
  // untitled document only the document formats.
  let { open = $bindable(false), saveAs = false, current = 'odt', templates = false, askName = false, name = '', placeholder = '', macros = false, onPick }: {
    open?: boolean;
    saveAs?: boolean;
    /** The document's own format, chosen when the dialog opens. */
    current?: 'odt' | 'docx' | 'docm';
    templates?: boolean;
    askName?: boolean;
    name?: string;
    placeholder?: string;
    /** The document has VBA macros, which only a .docm or .dotm keeps. */
    macros?: boolean;
    onPick: (kind: Kind, name?: string) => void;
  } = $props();

  const label = (k: Kind): string => {
    const a = t().app;
    return { odt: a.fmtOdt, docx: a.fmtDocx, docm: a.fmtDocm, ott: a.fmtOtt, dotx: a.fmtDotx, dotm: a.fmtDotm }[k];
  };

  let value = $state('');
  let chosen = $state<string>('odt');
  let title = $derived(saveAs ? t().ribbon.saveAs : askName ? t().dialogs.saveDocument : t().dialogs.chooseFormat);
  let docKinds = $derived<Kind[]>(macros ? ['odt', 'docx', 'docm'] : ['odt', 'docx']);
  let templateKinds = $derived<Kind[]>(!saveAs || !templates ? [] : macros ? ['ott', 'dotx', 'dotm'] : ['ott', 'dotx']);
  let own = $derived<Kind>(docKinds.includes(current) ? current : 'docx');
  const items = (ks: Kind[]) => ks.map((k) => ({ id: k, label: label(k), ext: k }));
  let groups = $derived<FormatGroup[]>(templateKinds.length
    ? [{ heading: t().app.formatDocument, items: items(docKinds) }, { heading: t().app.template, items: items(templateKinds) }]
    : [{ items: items(docKinds) }]);
</script>

<FormatDialog bind:open bind:name={value} bind:chosen cls="save-format" {title} {askName} {placeholder} {groups} submit={t().app.save} go="save"
  onopen={() => { value = name; chosen = own; }}
  onpick={() => onPick(chosen as Kind, askName ? value.trim() : undefined)} />
