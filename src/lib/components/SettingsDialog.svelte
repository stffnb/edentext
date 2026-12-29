<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script module lang="ts">
  export type { Section } from './settingsIndex';
</script>

<script lang="ts">
  import { onRestored, storageBlocked } from '../storage/prefs';
  import { loadRetention, saveRetention, volatile, type Retention } from '../storage/docScope';
  import { embedded } from '../embed/mode';
  import { wordCompletion, setWordCompletion } from '../storage/wordCompletion.svelte';
  import { spellingChosen, spellingHostOff } from '../spell/spelling.svelte';
  import { grammarEnabled, grammarServer, grammarServerHost, grammarServerSettings, setGrammarEnabled, setGrammarServer } from '../spell/grammar.svelte';
  import { autoLanguage, setAutoLanguage } from '../spell/detect.svelte';
  import { numberRecognition, setNumberRecognition } from '../storage/tableOptions.svelte';
  import { floatingToolbars, setFloatingToolbars } from '../storage/floatingToolbars.svelte';
  import { defaultFont, setDefaultFont } from '../storage/defaultFont.svelte';
  import { recentFonts, WEB_SAFE_FONTS } from './ribbon/fontList.svelte';
  import { dictationHostOff, dictationSettings, setDictation, type DictationService } from '../storage/dictation.svelte';
  import { inDesktopApp } from '../storage/desktopFiles';
  import { dictationServer, dictationService, dictationServices, dictationSupported } from '../dictation/session.svelte';
  import { checkSpeechServer, SpeechServerError } from '../dictation/speechServer';
  import {
    showComments, setShowComments, showChanges, setShowChanges,
    commentPlace, setCommentPlace, changePlace, setChangePlace, MARKUP_PLACES, type MarkupPlace,
    showResolved, setShowResolved,
  } from '../storage/markup.svelte';
  import { clipsKeepable, clipTrouble, keepClips, setKeepClips } from '../storage/clips.svelte';
  import { ACCENTS, loadAccent, saveAccent, applyAccent, isCustomAccent, parseAccentHex, type Accent, type ChromeMode, type ThemeMode, modernChromeAvailable } from '../storage/theme';
  import { LOCALES, LOCALE_LABELS, isLocale } from '../i18n/config';
  import { dockSide } from '../storage/panes.svelte';
  import { t, locale, setLocale } from '../i18n/i18n.svelte';
  import { featureOn } from '../features';
  import { DATE_FORMATS, dateFormat, formatMoment, setDateFormat, type DateFormat } from '../storage/dateFormat.svelte';
  import { localeTag } from '../utils/dateTime';
  import { userName, setUserName } from '../storage/userName.svelte';
  import { UI_SCALES, uiScale, setUiScale } from '../storage/uiScale.svelte';
  import { ICON_COLOR_MODES, iconColors, setIconColors } from '../storage/iconColors.svelte';
  import { LENGTH_UNITS, lengthUnit, setLengthUnit, type LengthUnit } from '../i18n/lengthUnit.svelte';
  import { CHAT_PREVIEWS, collabSettings, setCollabSettings, type ChatPreviews } from '../storage/collab.svelte';
  import { collabRelay, collabView, renameCollab } from '../collab/appSession.svelte';
  import Icon from './ribbon/Icon.svelte';
  import ShortcutsList from './ShortcutsList.svelte';
  import SettingsSearch from './SettingsSearch.svelte';
  import { SETTINGS, shortcutEntries, type Section, type SettingEntry } from './settingsIndex';
  import { onDestroy, tick } from 'svelte';
  import type { ShortcutId } from '../editor/shortcuts';
  import ReadGate from './ReadGate.svelte';
  import Toggle from './Toggle.svelte';
  import CustomColorPanel from './CustomColorPanel.svelte';
  import { LANGUAGES, NO_LANGUAGE, type DocumentLanguage } from '../storage/documentLanguage';
  import { quickAccess, changeQuickAccess } from '../storage/quickAccess.svelte';
  import { BAR_POSITIONS, type BarPosition } from './ribbon/commandLists';
  import { OPEN_BACKUP_EVENT, OPEN_CUSTOMIZE_EVENT } from './ribbon/commands';
  import { hostAi, hostDictation, hostGrammar } from '../storage/hostConfig.svelte';
  import { aiSettings, setAi, aiConfig, aiHostOff, aiInUse, aiFromHost, plainHttpEndpoint, AI_PRESETS, presetOf, DEFAULT_CONTEXT_TOKENS, type CustomCommand } from '../storage/ai.svelte';
  import { COMMANDS, commandName } from '../ai/commands';
  import { streamChat, aiErrorText } from '../ai/client';

  function openBackup(detail: 'backup' | 'restore') { open = false; window.dispatchEvent(new CustomEvent(OPEN_BACKUP_EVENT, { detail })); }

  // Spaces stay while typing, or the one between two names would go; the store trims.
  let nameField = $state(userName());
  onDestroy(onRestored('edentext-user-name', () => { nameField = userName(); }));

  // App-wide settings, one section per side-bar entry. Each control writes through the
  // store that already owns the setting, so the ribbon and the dialogs stay in step.
  let {
    open = $bindable(false),
    section = $bindable('general'),
    themeMode,
    onSelectTheme,
    showRuler = $bindable(),
    showFormattingMarks = $bindable(),
    showFieldShading = $bindable(),
    showPageLabels = $bindable(),
    chromeMode = $bindable(),
    recentCount,
    onClearRecent,
    onAutoCorrect,
    documentLanguage,
    onLanguage,
    checksSpelling,
    onSpelling,
    onCollabOff,
  }: {
    open?: boolean;
    /** The side-bar entry shown; the AI pane opens the dialog on 'ai'. */
    section?: Section;
    themeMode: ThemeMode;
    onSelectTheme: (mode: ThemeMode) => void;
    showRuler: boolean;
    showFormattingMarks: boolean;
    showFieldShading: boolean;
    showPageLabels: boolean;
    chromeMode: ChromeMode;
    recentCount: number;
    onClearRecent: () => void;
    onAutoCorrect: () => void;
    documentLanguage: DocumentLanguage;
    onLanguage: (code: DocumentLanguage) => void;
    /** Whether this document is checked, and its switch. */
    checksSpelling: boolean;
    onSpelling: (on: boolean) => void;
    /** Collaboration switched off: a running session ends. */
    onCollabOff?: () => void;
  } = $props();

  // Each choice named by its region and shown on a day past the 12th, so the order of day
  // and month reads at a glance.
  const SAMPLE_MOMENT = new Date(2026, 11, 31, 14, 30);
  function dateFormatLabel(f: DateFormat): string {
    const sample = formatMoment(SAMPLE_MOMENT, f);
    if (f === 'auto') return `${t().settings.dateFormatAuto} – ${sample}`;
    if (f === 'iso') return `ISO 8601 – ${sample}`;
    let name: string = f;
    try { name = new Intl.DisplayNames([localeTag(locale())], { type: 'language' }).of(f) ?? f; } catch { /* the tag itself */ }
    return `${name} – ${sample}`;
  }

  const SECTIONS: { id: Section; icon: 'settings' | 'autoCorrect' | 'ruler' | 'comment' | 'people' | 'sparkle' | 'save' | 'keyboard' }[] = [
    { id: 'general', icon: 'settings' },
    { id: 'editing', icon: 'autoCorrect' },
    { id: 'view', icon: 'ruler' },
    { id: 'review', icon: 'comment' },
    { id: 'collab', icon: 'people' },
    { id: 'ai', icon: 'sparkle' },
    { id: 'storage', icon: 'save' },
    { id: 'shortcuts', icon: 'keyboard' },
  ];
  // Embedded, the host keeps the document, so the browser-storage choices say nothing true;
  // a host that switched the assistant off leaves nothing to set up, nor does a build without a relay.
  const shown = (id: Section) => !(id === 'storage' && embedded) && !(id === 'ai' && aiHostOff()) && !(id === 'collab' && !collabRelay());
  // The rows the markup shows only under a condition, by their `data-setting`: the search
  // offers a row only where it is there. The dom check compares each section with the index.
  const AVAILABLE: Record<string, () => boolean> = {
    iconColors: () => featureOn('iconAccents'),
    quickAccess: () => chromeMode === 'ribbon',
    quickAccessCommands: () => chromeMode === 'ribbon',
    favorites: () => chromeMode === 'ribbon',
    chrome: () => modernChromeAvailable,
    grammarServer: () => featureOn('languageTool') && !hostGrammar().locked,
    grammarServerAll: () => featureOn('languageTool') && !!grammarServer(),
    dictation: () => !dictationHostOff(),
    dictationService: () => !dictationHostOff() && dictationServices().length > 1,
    dictationConsent: () => !dictationHostOff() && dictationService() === 'browser',
    dictationServer: () => !dictationHostOff() && !hostDictation().locked,
    dictationModel: () => !dictationHostOff() && dictationService() === 'own',
    aiApiKey: () => !aiFromHost(),
  };
  let searchable = $derived(open ? [...SETTINGS, ...shortcutEntries()].filter((e) => shown(e.section) && (AVAILABLE[e.id]?.() ?? true)) : []);
  let search = $state<SettingsSearch>();

  // A picked hit: its section, the row scrolled to the middle and lit up briefly, then its
  // first usable control focused (the row itself where it has none, a shortcut's row say).
  async function reveal(e: SettingEntry) {
    section = e.section;
    await tick();
    const row = dialogEl?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(e.id)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    row.classList.remove('setting-found');
    void row.offsetWidth;
    row.classList.add('setting-found');
    setTimeout(() => row.classList.remove('setting-found'), 1600);
    let target = row.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)');
    if (!target) {
      row.tabIndex = -1;
      target = row;
    }
    target.focus({ preventScroll: true });
  }

  // On a phone the sections are a row of tabs: the one shown scrolls into it.
  $effect(() => {
    void section;
    if (open) tick().then(() => dialogEl?.querySelector('.nav-item.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  });

  const THEMES: ThemeMode[] = ['light', 'dark', 'allBlack', 'auto'];
  const LEVELS: Retention[] = ['keep', 'closed', 'none'];

  let dialogEl = $state<HTMLDialogElement | null>(null);
  // A key being captured for a shortcut: Escape ends the capture, not the dialog.
  let capturing = $state<ShortcutId | null>(null);
  let retention = $state<Retention>(loadRetention());
  let accent = $state<Accent>(loadAccent());

  function pickAccent(a: Accent) {
    accent = a;
    saveAccent(a);
    applyAccent(a);
  }
  // The custom panel starts from the accent on screen, so a preset can be fine-tuned; it
  // previews live, Cancel restores the accent it opened over.
  const shownAccent = () => parseAccentHex(getComputedStyle(document.documentElement).getPropertyValue('--brand-slate')) ?? '#4c6c8a';
  let mixingFrom = $state<Accent | null>(null);
  let customBtn = $state<HTMLButtonElement>();
  const revealMixer = (node: HTMLElement) => {
    node.scrollIntoView({ block: 'nearest' });
    node.querySelector('input')?.focus();
  };
  function closeMixer(restore: boolean) {
    if (restore && mixingFrom) pickAccent(mixingFrom);
    mixingFrom = null;
    customBtn?.focus();
  }
  function typeAccentHex(e: Event & { currentTarget: HTMLInputElement }) {
    const hex = parseAccentHex(e.currentTarget.value);
    if (hex) pickAccent(hex);
  }
  let wc = $derived(wordCompletion());
  let cs = $derived(collabSettings());
  let ai = $derived(aiSettings());
  // The installation's provider shows in the fields it fills; locked, they cannot be edited.
  let aiUse = $derived(aiInUse());
  let aiHost = $derived(aiFromHost());
  let aiLocked = $derived(!!hostAi().locked);

  // One short request, so a wrong address, key or a CORS refusal shows here and not
  // in the middle of a chat.
  let aiTest = $state<{ busy: boolean; ok: boolean; text: string } | null>(null);
  async function testAi() {
    const cfg = aiConfig();
    if (!cfg) { aiTest = { busy: false, ok: false, text: t().ai.notConfigured }; return; }
    aiTest = { busy: true, ok: false, text: t().ai.testing };
    try {
      await streamChat(cfg, { system: 'Reply with the single word OK.', messages: [{ role: 'user', content: 'OK?' }] }, () => {});
      aiTest = { busy: false, ok: true, text: t().ai.testOk };
    } catch (e) {
      aiTest = { busy: false, ok: false, text: aiErrorText(e, t().ai.errors, cfg.endpoint) };
    }
  }

  // The speech server gets half a second of silence, so a wrong address, model or a
  // missing CORS header shows here and not at the first dictated phrase.
  let speechTest = $state<{ busy: boolean; ok: boolean; text: string } | null>(null);
  async function testSpeech() {
    const server = dictationServer();
    if (!server) return;
    speechTest = { busy: true, ok: false, text: t().dictation.testing };
    try {
      await checkSpeechServer(server, 'en');
      speechTest = { busy: false, ok: true, text: t().dictation.testOk };
    } catch (e) {
      const code = e instanceof SpeechServerError ? e.code : 'failed';
      const said = e instanceof Error && e.message ? ` (${e.message})` : '';
      speechTest = { busy: false, ok: false, text: t().dictation.errors[code] + said };
    }
  }

  const editCommand = (i: number, patch: Partial<CustomCommand>) => setAi({ commands: ai.commands.map((c, k) => (k === i ? { ...c, ...patch } : c)) });

  function pickPreset(id: string) {
    const p = AI_PRESETS.find((x) => x.id === id);
    if (id === 'host') setAi({ endpoint: '', model: '' });
    else if (p) setAi({ provider: p.provider, endpoint: p.endpoint });
    else setAi({ provider: 'openai' });
    aiTest = null;
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    // An embedding host may have set the accent since: the dialog stays mounted.
    if (open && !el.open) { retention = loadRetention(); accent = loadAccent(); el.showModal(); search?.reset(); }
    else if (!open && el.open) el.close();
  });
</script>

<!-- Where one kind's cards go, beside the page or in the pane. -->
{#snippet placeRow(id: string, name: string, at: MarkupPlace, setAt: (p: MarkupPlace) => void)}
  <div class="row stack" data-setting={id}>
    <div class="info"><div class="name">{name}</div><div class="desc">{t().settings.placeHint}</div></div>
    <div class="segmented two" role="radiogroup" aria-label={name}>
      {#each MARKUP_PLACES as p (p)}
        <button role="radio" aria-checked={at === p} class:on={at === p} onclick={() => setAt(p)}>
          {p === 'balloons' ? t().revisions.placeBalloons : t().revisions.placePane}
        </button>
      {/each}
    </div>
  </div>
{/snippet}

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  oncancel={(e) => { if (capturing) e.preventDefault(); }}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().settings.title}
>
  <!-- On the dialog, not in the scrolling pane, so it stays in view. -->
  <button class="close" onclick={() => (open = false)} aria-label={t().common.close} title={t().common.close}>
    <Icon name="close" size={16} />
  </button>
  <div class="shell">
    <div class="side">
      <h2>{t().settings.title}</h2>
      <SettingsSearch bind:this={search} entries={searchable} onPick={reveal} />
      <nav aria-label={t().settings.title}>
        {#each SECTIONS.filter((s) => shown(s.id)) as s (s.id)}
          <button class="nav-item" class:active={section === s.id} aria-current={section === s.id} onclick={() => (section = s.id)}>
            <Icon name={s.icon} size={16} />
            <span>{t().settings.sections[s.id]}</span>
          </button>
        {/each}
      </nav>
    </div>

    <div class="pane">
      <h3>{t().settings.sections[section]}</h3>
      <div class="scroll">

        {#if section === 'general'}
          <div class="row" data-setting="language">
            <div class="info"><div class="name">{t().appearance.language}</div><div class="desc">{t().settings.languageHint}</div></div>
            <select value={locale()} onchange={(e) => isLocale(e.currentTarget.value) && setLocale(e.currentTarget.value)}>
              {#each LOCALES as l (l)}<option value={l}>{LOCALE_LABELS[l]}</option>{/each}
            </select>
          </div>
          <div class="row" data-setting="dateFormat">
            <div class="info"><div class="name">{t().settings.dateFormat}</div><div class="desc">{t().settings.dateFormatHint}</div></div>
            <select value={dateFormat()} onchange={(e) => setDateFormat(e.currentTarget.value as DateFormat)}>
              {#each DATE_FORMATS as f (f)}<option value={f}>{dateFormatLabel(f)}</option>{/each}
            </select>
          </div>
          <div class="row stack" data-setting="theme">
            <div class="info"><div class="name">{t().appearance.title}</div><div class="desc">{t().settings.themeHint}</div></div>
            <div class="segmented" role="radiogroup" aria-label={t().appearance.title}>
              {#each THEMES as m (m)}
                <button role="radio" aria-checked={themeMode === m} class:on={themeMode === m} onclick={() => onSelectTheme(m)}>
                  {#if m === 'dark'}<Icon name="themeDark" size={14} />{:else if m === 'light'}<Icon name="themeLight" size={14} />{:else}<span class="swatch {m}" aria-hidden="true"></span>{/if}{t().appearance[m]}
                </button>
              {/each}
            </div>
          </div>
          <div class="row" data-setting="accent">
            <div class="info"><div class="name">{t().settings.accent}</div><div class="desc">{t().settings.accentHint}</div></div>
            <div class="accents" role="radiogroup" aria-label={t().settings.accent}>
              {#each ACCENTS as a (a)}
                <button role="radio" aria-checked={accent === a} class:on={accent === a} data-accent={a} title={t().settings.accents[a]} aria-label={t().settings.accents[a]} onclick={() => pickAccent(a)}></button>
              {/each}
              <button class="custom" class:on={isCustomAccent(accent)} style:background={isCustomAccent(accent) ? accent : null} bind:this={customBtn} aria-expanded={mixingFrom !== null} title={t().settings.accents.custom} aria-label={t().settings.accents.custom} onclick={() => (mixingFrom === null ? (mixingFrom = accent) : closeMixer(false))}></button>
              {#if isCustomAccent(accent)}
                <input class="field accent-hex" type="text" dir="ltr" maxlength="7" spellcheck="false" value={accent} aria-label={t().settings.accentHex} oninput={typeAccentHex} onblur={(e) => (e.currentTarget.value = accent)} />
              {/if}
            </div>
            {#if mixingFrom !== null}
              <div class="accent-mixer" use:revealMixer>
                <CustomColorPanel color={isCustomAccent(mixingFrom) ? mixingFrom : shownAccent()}
                  onInput={(hex) => pickAccent(parseAccentHex(hex) ?? accent)}
                  onConfirm={(hex) => { pickAccent(parseAccentHex(hex) ?? accent); closeMixer(false); }}
                  onCancel={() => closeMixer(true)} />
              </div>
            {/if}
          </div>
          {#if featureOn('iconAccents')}
          <div class="row stack" data-setting="iconColors">
            <div class="info"><div class="name">{t().settings.iconColors}</div><div class="desc">{t().settings.iconColorsHint}</div></div>
            <div class="segmented three" role="radiogroup" aria-label={t().settings.iconColors}>
              {#each ICON_COLOR_MODES as m (m)}
                <button role="radio" aria-checked={iconColors() === m} class:on={iconColors() === m} onclick={() => setIconColors(m)}>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 3.25h12v9.5H2z" /><path class="mode-{m}" d="M2 10.5 5.75 7l3 2.75L11 7.5l3 3" /></svg>{m === 'accent' ? t().settings.accent : t().settings.iconColorModes[m]}
                </button>
              {/each}
            </div>
          </div>
          {/if}
          <div class="row" data-setting="uiScale">
            <div class="info"><div class="name">{t().settings.uiScale}</div><div class="desc">{t().settings.uiScaleHint}</div></div>
            <select value={uiScale()} onchange={(e) => setUiScale(Number(e.currentTarget.value))}>
              {#each UI_SCALES as s (s)}<option value={s}>{new Intl.NumberFormat(localeTag(locale()), { style: 'percent' }).format(s)}</option>{/each}
            </select>
          </div>
          {#if chromeMode === 'ribbon'}
            <div class="row" data-setting="quickAccess">
              <div class="info"><div class="name">{t().quickAccess.title}</div><div class="desc">{t().quickAccess.hint}</div></div>
              <select value={quickAccess().position} aria-label={t().quickAccess.title}
                onchange={(e) => { const position = e.currentTarget.value as BarPosition; changeQuickAccess(() => ({ position })); }}>
                {#each BAR_POSITIONS as p (p)}<option value={p}>{t().quickAccess[p]}</option>{/each}
              </select>
            </div>
            <div class="row sub" data-setting="quickAccessCommands">
              <div class="info"><div class="name">{t().quickAccess.customize.replace('…', '')}</div></div>
              <button class="btn" onclick={() => { open = false; window.dispatchEvent(new Event(OPEN_CUSTOMIZE_EVENT)); }}>{t().settings.open}</button>
            </div>
            <div class="row" data-setting="favorites">
              <div class="info"><div class="name">{t().ribbon.tabs.favorites}</div><div class="desc">{t().favorites.hint}</div></div>
              <button class="btn" aria-label={t().favorites.customize} onclick={() => { open = false; window.dispatchEvent(new CustomEvent(OPEN_CUSTOMIZE_EVENT, { detail: 'favorites' })); }}>{t().settings.open}</button>
            </div>
          {/if}
          <!-- The modern chrome is still a beta, so only a development build offers the choice. -->
          {#if modernChromeAvailable}
            <div class="row stack" data-setting="chrome">
              <div class="info"><div class="name">{t().ribbon.chrome.title}</div></div>
              <div class="segmented two" role="radiogroup" aria-label={t().ribbon.chrome.title}>
                {#each (['ribbon', 'modern'] as const) as c (c)}
                  <button role="radio" aria-checked={chromeMode === c} class:on={chromeMode === c} onclick={() => (chromeMode = c)}>
                    <span class="chrome-opt">{t().ribbon.chrome[c]}<small>{t().ribbon.chrome[`${c}Hint`]}</small></span>
                  </button>
                {/each}
              </div>
            </div>
          {/if}

        {:else if section === 'editing'}
          <div class="row" data-setting="wordCompletion">
            <div class="info">
              <div class="name">{t().wordCompletion.enabled}</div>
              <div class="desc">{volatile ? t().wordCompletion.offUnstored : t().wordCompletion.hint}</div>
            </div>
            <Toggle label={t().wordCompletion.enabled} checked={wc.enabled && !volatile} disabled={volatile}
              onchange={(on) => setWordCompletion({ ...wc, enabled: on })} />
          </div>
          <div class="row sub" data-setting="wordSpace" class:dim={!wc.enabled || volatile}>
            <div class="info"><div class="name">{t().wordCompletion.appendSpace}</div><div class="desc">{t().wordCompletion.appendSpaceHint}</div></div>
            <Toggle label={t().wordCompletion.appendSpace} checked={wc.appendSpace} disabled={!wc.enabled || volatile}
              onchange={(on) => setWordCompletion({ ...wc, appendSpace: on })} />
          </div>
          <div class="row sub" data-setting="wordLength" class:dim={!wc.enabled || volatile}>
            <div class="info"><div class="name">{t().wordCompletion.minLength}</div><div class="desc">{t().wordCompletion.minLengthHint}</div></div>
            <input class="num" type="number" min="5" max="20" value={wc.minLength} disabled={!wc.enabled || volatile}
              onchange={(e) => setWordCompletion({ ...wc, minLength: Math.min(20, Math.max(5, Number(e.currentTarget.value) || wc.minLength)) })} />
          </div>
          <div class="row sub" data-setting="wordClear">
            <div class="info"><div class="name">{t().wordCompletion.clear}</div><div class="desc">{t().wordCompletion.collected(wc.words.length)}</div></div>
            <button class="btn" disabled={!wc.words.length} onclick={() => setWordCompletion({ ...wc, words: [] })}>{t().browserDocs.delete}</button>
          </div>
          {#if !dictationHostOff()}
          {@const service = dictationService()}
          {@const offered = dictationServices()}
          {@const server = dictationServer()}
          {@const locked = !!hostDictation().locked}
          {@const off = !dictationSettings().enabled}
          <div class="row" data-setting="dictation" id="settings-dictation">
            <div class="info"><div class="name">{t().dictation.enable}</div><div class="desc">{dictationSupported() ? t().dictation.enableHint : `${t().dictation.unsupported(inDesktopApp)}${locked ? '' : `. ${t().dictation.unsupportedServer}`}`}</div></div>
            <Toggle label={t().dictation.enable} checked={dictationSettings().enabled} onchange={(on) => setDictation({ enabled: on })} />
          </div>
          {#if offered.length > 1}
            <div class="row sub" data-setting="dictationService" class:dim={off}>
              <div class="info"><div class="name">{t().dictation.service}</div><div class="desc">{t().dictation.serviceHint}</div></div>
              <select value={service} disabled={off} onchange={(e) => { setDictation({ service: e.currentTarget.value as DictationService }); speechTest = null; }}>
                {#each offered as s (s)}<option value={s}>{t().dictation.services[s]}</option>{/each}
              </select>
            </div>
          {/if}
          {#if service === 'browser'}
            <div class="row sub" data-setting="dictationConsent" class:dim={off}>
              <div class="info"><div class="name">{t().dictation.consent}</div><div class="desc">{t().dictation.consentHint}</div></div>
              <Toggle label={t().dictation.consent} checked={dictationSettings().consent} disabled={off} onchange={(on) => setDictation({ consent: on })} />
            </div>
          {/if}
          {#if service === 'installation' && server}
            <div class="row sub" data-status class:dim={off}>
              <div class="info"><div class="name">{t().dictation.fromHost}</div><div class="desc">{t().dictation.fromHostHint(server.model, locked)}</div></div>
            </div>
          {/if}
          {#if !locked}
            <div class="row sub" data-setting="dictationServer" class:dim={off}>
              <div class="info"><div class="name">{t().dictation.server}</div><div class="desc">{t().dictation.serverHint}</div></div>
              <input class="field" type="url" spellcheck="false" value={dictationSettings().server} disabled={off} placeholder="http://localhost:8000"
                onchange={(e) => { const v = e.currentTarget.value.trim(); setDictation({ server: v, service: v ? 'own' : '' }); speechTest = null; }} />
            </div>
          {/if}
          {#if service === 'own'}
            <div class="row sub" data-setting="dictationModel" class:dim={off}>
              <div class="info"><div class="name">{t().dictation.serverModel}</div><div class="desc">{t().dictation.serverModelHint}</div></div>
              <input class="field" type="text" dir="ltr" spellcheck="false" value={dictationSettings().model} disabled={off}
                onchange={(e) => { setDictation({ model: e.currentTarget.value.trim() }); speechTest = null; }} />
            </div>
          {/if}
          {#if server}
            <div class="row sub" data-status class:dim={off}>
              <div class="info">
                <div class="desc" class:ok={speechTest?.ok} role="status">{speechTest?.text ?? ''}</div>
              </div>
              <button class="btn" disabled={off || speechTest?.busy} onclick={testSpeech}>{t().dictation.test}</button>
            </div>
          {/if}
          {/if}
          <div class="row" data-setting="defaultFont">
            <div class="info"><div class="name">{t().settings.defaultFont}</div><div class="desc">{t().settings.defaultFontHint}</div></div>
            <div class="pair">
              <input class="field short" type="text" dir="ltr" spellcheck="false" list="settings-default-fonts" placeholder="Liberation Serif"
                aria-label={t().toolbarExpanded.fontName} value={defaultFont().fontFamily ?? ''}
                onchange={(e) => setDefaultFont({ ...defaultFont(), fontFamily: e.currentTarget.value })} />
              <datalist id="settings-default-fonts">
                {#each [...new Set([...recentFonts(), ...WEB_SAFE_FONTS])] as f (f)}<option value={f}></option>{/each}
              </datalist>
              <input class="num" type="number" min="1" max="400" step="0.5" placeholder="12" aria-label={t().toolbarExpanded.fontSize}
                value={defaultFont().fontSizePt ?? ''}
                onchange={(e) => setDefaultFont({ ...defaultFont(), fontSizePt: Number(e.currentTarget.value) || undefined })} />
            </div>
          </div>
          <div class="row" data-setting="numberRecognition">
            <div class="info"><div class="name">{t().table.numberRecognition}</div><div class="desc">{t().table.numberRecognitionHint}</div></div>
            <Toggle label={t().table.numberRecognition} checked={numberRecognition()} onchange={setNumberRecognition} />
          </div>
          <div class="row" data-setting="autoCorrect">
            <div class="info"><div class="name">{t().ribbon.autoCorrect}</div><div class="desc">{t().settings.autoCorrectHint}</div></div>
            <button class="btn" onclick={() => { open = false; onAutoCorrect(); }}>{t().settings.open}</button>
          </div>

        {:else if section === 'view'}
          <div class="row" data-setting="ruler">
            <div class="info"><div class="name">{t().ruler.show}</div><div class="desc">{t().settings.rulerHint}</div></div>
            <Toggle label={t().ruler.show} checked={showRuler} onchange={(on) => (showRuler = on)} />
          </div>
          <div class="row" data-setting="lengthUnit">
            <div class="info"><div class="name">{t().ruler.unit}</div><div class="desc">{t().ruler.unitHint}</div></div>
            <select value={lengthUnit()} aria-label={t().ruler.unit} onchange={(e) => setLengthUnit(e.currentTarget.value as LengthUnit)}>
              {#each LENGTH_UNITS as u (u)}<option value={u}>{t().ruler.unitNames[u]}</option>{/each}
            </select>
          </div>
          <div class="row" data-setting="formattingMarks">
            <div class="info"><div class="name">{t().toolbarExpanded.formattingMarks}</div><div class="desc">{t().settings.formattingMarksHint}</div></div>
            <Toggle label={t().toolbarExpanded.formattingMarks} checked={showFormattingMarks} onchange={(on) => (showFormattingMarks = on)} />
          </div>
          <div class="row" data-setting="fieldShading">
            <div class="info"><div class="name">{t().view.fieldShadings}</div><div class="desc">{t().view.fieldShadingsTitle}</div></div>
            <Toggle label={t().view.fieldShadings} checked={showFieldShading} onchange={(on) => (showFieldShading = on)} />
          </div>
          <div class="row" data-setting="pageLabels">
            <div class="info"><div class="name">{t().settings.pageLabels}</div><div class="desc">{t().settings.pageLabelsHint}</div></div>
            <Toggle label={t().settings.pageLabels} checked={showPageLabels} onchange={(on) => (showPageLabels = on)} />
          </div>
          <div class="row" data-setting="floatingToolbars">
            <div class="info"><div class="name">{t().settings.floatingToolbars}</div><div class="desc">{t().settings.floatingToolbarsHint}</div></div>
            <Toggle label={t().settings.floatingToolbars} checked={floatingToolbars()} onchange={setFloatingToolbars} />
          </div>

        {:else if section === 'review'}
          {@const spellingOff = spellingHostOff()}
          <div class="row" data-setting="spelling">
            <div class="info"><div class="name">{t().settings.spelling}</div><div class="desc">{spellingOff ? t().settings.spellingHostOff : t().settings.spellingHint}</div></div>
            <Toggle label={t().settings.spelling} checked={!spellingOff && checksSpelling} disabled={spellingOff} onchange={onSpelling} />
          </div>
          <!-- The grammar check goes by the language too. -->
          {@const checksOff = (spellingOff || !spellingChosen()) && !grammarEnabled()}
          <div class="row sub" data-setting="spellLanguage" class:dim={checksOff}>
            <div class="info"><div class="name">{t().spellPicker.label}</div><div class="desc">{t().settings.spellLanguageHint}</div></div>
            <ReadGate><select value={documentLanguage} disabled={checksOff} onchange={(e) => onLanguage(e.currentTarget.value)}>
              {#each LANGUAGES as l (l.code)}<option value={l.code}>{l.noDict ? `${l.label} ${t().spellPicker.noDictionary}` : l.label}</option>{/each}
              <option value={NO_LANGUAGE}>{t().spellPicker.noSpellCheck}</option>
            </select></ReadGate>
          </div>
          <div class="row sub" data-setting="autoLanguage" class:dim={checksOff}>
            <div class="info"><div class="name">{t().spellPicker.autoDetect}</div><div class="desc">{t().spellPicker.autoDetectHint}</div></div>
            <Toggle label={t().spellPicker.autoDetect} checked={autoLanguage()} disabled={checksOff} onchange={setAutoLanguage} />
          </div>
          {@const grammarHost = hostGrammar()}
          {@const grammarRemote = grammarServer()}
          <div class="row" data-setting="grammar">
            <div class="info"><div class="name">{t().settings.grammar}</div><div class="desc">{t().grammar.hint}{grammarRemote ? '' : ` ${t().grammar.unavailable}`}</div></div>
            <Toggle label={t().settings.grammar} checked={grammarEnabled()} onchange={setGrammarEnabled} />
          </div>
          <!-- A LanguageTool server for the other languages: the installation's, else one the user enters. -->
          {#if featureOn('languageTool')}
          {#if grammarHost.server && (grammarHost.locked || !grammarServerSettings().server)}
            <div class="row sub" data-status class:dim={!grammarEnabled()}>
              <div class="info"><div class="name">{t().grammar.server}</div><div class="desc">{t().grammar.fromHost(grammarHost.server, !!grammarHost.locked)}</div></div>
            </div>
          {/if}
          {#if !grammarHost.locked}
            <div class="row sub" data-setting="grammarServer" class:dim={!grammarEnabled()}>
              <div class="info"><div class="name">{t().grammar.server}</div><div class="desc">{t().grammar.serverHint}</div></div>
              <input class="field" type="url" spellcheck="false" value={grammarServerSettings().server} disabled={!grammarEnabled()} placeholder="http://localhost:8081" aria-label={t().grammar.server}
                onchange={(e) => setGrammarServer({ server: e.currentTarget.value })} />
            </div>
          {/if}
          {#if grammarRemote}
            <div class="row sub" data-setting="grammarServerAll" class:dim={!grammarEnabled()}>
              <div class="info"><div class="name">{t().grammar.serverAll}</div><div class="desc">{t().grammar.serverAllHint}</div></div>
              <Toggle label={t().grammar.serverAll} checked={grammarServerSettings().all} disabled={!grammarEnabled()} onchange={(on) => setGrammarServer({ all: on })} />
            </div>
            <div class="row sub" data-status>
              <div class="info"><div class="desc" role="note">{t().grammar.serverNotice(grammarServerHost())}</div></div>
            </div>
          {/if}
          {/if}
          <div class="row" data-setting="userName">
            <div class="info"><div class="name">{t().settings.userName}</div><div class="desc">{t().settings.userNameHint}</div></div>
            <input class="field" type="text" autocomplete="name" spellcheck="false" aria-label={t().settings.userName} bind:value={nameField} oninput={() => setUserName(nameField)}
              onchange={() => collabView() && renameCollab(nameField)} />
          </div>
          <!-- The Review tab's show buttons and their carets, as settings; the same store. -->
          <div class="row" data-setting="showComments">
            <div class="info"><div class="name">{t().comments.showPane}</div><div class="desc">{t().settings.commentsHint}</div></div>
            <Toggle label={t().comments.showPane} checked={showComments()} onchange={setShowComments} />
          </div>
          {@render placeRow('commentPlace', t().settings.commentPlace, commentPlace(), setCommentPlace)}
          <div class="row" data-setting="showResolved">
            <div class="info"><div class="name">{t().comments.showResolved}</div><div class="desc">{t().settings.resolvedHint}</div></div>
            <Toggle label={t().comments.showResolved} checked={showResolved()} onchange={setShowResolved} />
          </div>
          <div class="row" data-setting="showChanges">
            <div class="info"><div class="name">{t().revisions.showPane}</div><div class="desc">{t().settings.changesHint}</div></div>
            <Toggle label={t().revisions.showPane} checked={showChanges()} onchange={setShowChanges} />
          </div>
          {@render placeRow('changePlace', t().settings.changePlace, changePlace(), setChangePlace)}

        {:else if section === 'collab' && shown('collab')}
          <div class="row" data-setting="collabOffer">
            <div class="info"><div class="name">{t().settings.collabOffer}</div><div class="desc">{t().settings.collabOfferHint}</div></div>
            <Toggle label={t().settings.collabOffer} checked={cs.offer} onchange={(on) => { setCollabSettings({ offer: on }); if (!on) onCollabOff?.(); }} />
          </div>
          <div class="row sub" data-setting="chatPreviews" class:dim={!cs.offer}>
            <div class="info"><div class="name">{t().settings.chatPreviews}</div><div class="desc">{t().settings.chatPreviewsHint}</div></div>
            <select value={cs.previews} disabled={!cs.offer} onchange={(e) => setCollabSettings({ previews: e.currentTarget.value as ChatPreviews })}>
              {#each CHAT_PREVIEWS as p (p)}<option value={p}>{t().settings.chatPreviewsOption[p]}</option>{/each}
            </select>
          </div>
          <div class="row sub" data-setting="titleCount" class:dim={!cs.offer}>
            <div class="info"><div class="name">{t().settings.titleCount}</div><div class="desc">{t().settings.titleCountHint}</div></div>
            <Toggle label={t().settings.titleCount} checked={cs.titleCount} disabled={!cs.offer} onchange={(on) => setCollabSettings({ titleCount: on })} />
          </div>
          <div class="row sub" data-setting="chatOnJoin" class:dim={!cs.offer}>
            <div class="info"><div class="name">{t().settings.chatOnJoin}</div><div class="desc">{t().settings.chatOnJoinHint}</div></div>
            <Toggle label={t().settings.chatOnJoin} checked={cs.chatOnJoin} disabled={!cs.offer} onchange={(on) => setCollabSettings({ chatOnJoin: on })} />
          </div>
          <div class="row sub" data-setting="arrivals" class:dim={!cs.offer}>
            <div class="info"><div class="name">{t().settings.arrivals}</div><div class="desc">{t().settings.arrivalsHint}</div></div>
            <Toggle label={t().settings.arrivals} checked={cs.arrivals} disabled={!cs.offer} onchange={(on) => setCollabSettings({ arrivals: on })} />
          </div>

        {:else if section === 'ai' && shown('ai')}
          <div class="row" data-setting="aiEnable">
            <div class="info"><div class="name">{t().ai.enable}</div><div class="desc">{t().ai.enableHint}</div></div>
            <Toggle label={t().ai.enable} checked={ai.enabled} onchange={(on) => setAi({ enabled: on })} />
          </div>
          <div class="row sub" data-setting="aiSide" class:dim={!ai.enabled}>
            <div class="info"><div class="name">{t().ai.side}</div><div class="desc">{t().ai.sideHint}</div></div>
            <select value={dockSide(ai.side)} disabled={!ai.enabled} onchange={(e) => setAi({ side: e.currentTarget.value === 'left' ? 'left' : 'right' })}>
              <option value="right">{t().ai.sideRight}</option>
              <option value="left">{t().ai.sideLeft}</option>
            </select>
          </div>
          {#if aiHost}
            <div class="row sub" data-status class:dim={!ai.enabled}>
              <div class="info"><div class="name">{t().ai.fromHost}</div><div class="desc">{t().ai.fromHostHint(aiUse.model, aiUse.endpoint, aiLocked)}</div></div>
            </div>
          {/if}
          <div class="row sub" data-setting="aiProvider" class:dim={!ai.enabled}>
            <div class="info"><div class="name">{t().ai.provider}</div><div class="desc">{t().ai.providerHint}</div></div>
            <select value={aiHost ? 'host' : presetOf(ai)} disabled={!ai.enabled || aiLocked} onchange={(e) => pickPreset(e.currentTarget.value)}>
              {#if hostAi().endpoint || aiLocked}<option value="host">{t().ai.hostPreset}</option>{/if}
              {#each AI_PRESETS as p (p.id)}<option value={p.id}>{p.label}</option>{/each}
              <option value="custom">{t().ai.custom}</option>
            </select>
          </div>
          <div class="row sub" data-setting="aiEndpoint" class:dim={!ai.enabled}>
            <div class="info"><div class="name">{t().ai.endpoint}</div><div class="desc">{plainHttpEndpoint(aiUse.endpoint) ? t().ai.endpointPlain : t().ai.endpointHint}</div></div>
            <input class="field" type="url" spellcheck="false" value={aiLocked ? aiUse.endpoint : ai.endpoint} disabled={!ai.enabled || aiLocked}
              placeholder={hostAi().endpoint || 'https://…/v1'} onchange={(e) => { setAi({ endpoint: e.currentTarget.value.trim() }); aiTest = null; }} />
          </div>
          <div class="row sub" data-setting="aiModel" class:dim={!ai.enabled}>
            <div class="info"><div class="name">{t().ai.model}</div><div class="desc">{t().ai.modelHint}</div></div>
            <input class="field" type="text" dir="ltr" spellcheck="false" value={aiLocked ? aiUse.model : ai.model} disabled={!ai.enabled || aiLocked}
              placeholder={aiHost ? hostAi().model ?? '' : ''} onchange={(e) => { setAi({ model: e.currentTarget.value.trim() }); aiTest = null; }} />
          </div>
          <div class="row sub" data-setting="aiContext" class:dim={!ai.enabled}>
            <div class="info"><div class="name">{t().ai.contextSize}</div><div class="desc">{t().ai.contextSizeHint}</div></div>
            <input class="field short" type="number" min="2048" step="1024" value={aiUse.contextTokens} disabled={!ai.enabled || aiLocked}
              onchange={(e) => { const n = Math.round(Number(e.currentTarget.value)); setAi({ contextTokens: n >= 2048 ? n : DEFAULT_CONTEXT_TOKENS }); }} />
          </div>
          {#if !aiHost}
            <div class="row sub" data-setting="aiApiKey" class:dim={!ai.enabled}>
              <div class="info"><div class="name">{t().ai.apiKey}</div><div class="desc">{t().ai.apiKeyHint}</div></div>
              <input class="field" type="password" autocomplete="off" spellcheck="false" value={ai.apiKey} disabled={!ai.enabled}
                onchange={(e) => { setAi({ apiKey: e.currentTarget.value.trim() }); aiTest = null; }} />
            </div>
          {/if}
          <div class="row sub" data-status class:dim={!ai.enabled}>
            <div class="info">
              <div class="desc" class:ok={aiTest?.ok} role="status">{aiTest?.text ?? ''}</div>
            </div>
            <button class="btn" disabled={!ai.enabled || aiTest?.busy} onclick={testAi}>{t().ai.test}</button>
          </div>
          <div class="row stack sub" data-setting="aiCommands" class:dim={!ai.enabled}>
            <div class="info"><div class="name">{t().ai.customCommands}</div><div class="desc">{t().ai.customCommandsHint}</div></div>
            {#each ai.commands as c, i (i)}
              {@const name = commandName(c.name)}
              <div class="command">
                <input class="field" type="text" spellcheck="false" placeholder={t().ai.commandName} aria-label={t().ai.commandName}
                  value={c.name ? `/${name}` : ''} disabled={!ai.enabled} onchange={(e) => editCommand(i, { name: commandName(e.currentTarget.value) })} />
                <textarea class="field" rows="2" placeholder={t().ai.commandPrompt} aria-label={t().ai.commandPrompt}
                  value={c.prompt} disabled={!ai.enabled} onchange={(e) => editCommand(i, { prompt: e.currentTarget.value })}></textarea>
                <button class="btn icon" disabled={!ai.enabled} onclick={() => setAi({ commands: ai.commands.filter((_, k) => k !== i) })}
                  title={t().ai.removeCommand} aria-label={t().ai.removeCommand}><Icon name="close" size={12} /></button>
                {#if COMMANDS.some((b) => b.name === name)}<div class="desc taken">{t().ai.commandTaken(name)}</div>{/if}
              </div>
            {/each}
            <div><button class="btn" disabled={!ai.enabled} onclick={() => setAi({ commands: [...ai.commands, { name: '', prompt: '' }] })}>{t().ai.addCommand}</button></div>
          </div>

        {:else if section === 'shortcuts'}
          <!-- Mounted afresh on each opening, so edit mode never outlasts the dialog. -->
          {#if open}<ShortcutsList bind:capturing />{/if}

        {:else if shown('storage')}
          <div class="row stack" data-setting="documents">
            <div class="info"><div class="name">{t().settings.documents}</div><div class="desc">{t().settings.autosaveHint}</div></div>
            <div class="choices" role="radiogroup" aria-label={t().settings.documents}>
              {#each LEVELS as level (level)}
                <label class="choice" class:on={retention === level}>
                  <input type="radio" name="retention" checked={retention === level} onchange={() => saveRetention((retention = level))} />
                  <span><span class="name">{t().settings.retention[level]}</span><em>{t().settings.retentionHint[level]}</em></span>
                </label>
              {/each}
            </div>
            <div class="desc">{t().settings.protectedHint}</div>
            {#if !storageBlocked && (retention === 'none') !== volatile}<div class="notice">{t().settings.restartNeeded}</div>{/if}
          </div>
          <div class="row" data-setting="keepClips" class:dim={!clipsKeepable}>
            <div class="info">
              <div class="name">{t().clipboardHistory.keep}</div>
              <div class="desc">{clipsKeepable ? t().clipboardHistory.keepHint : t().clipboardHistory.keepOff}</div>
              {#if clipTrouble()}<div class="notice" role="status">{clipTrouble() === 'store' ? t().clipboardHistory.keepFailed : t().clipboardHistory.deleteFailed}</div>{/if}
            </div>
            <Toggle label={t().clipboardHistory.keep} checked={keepClips()} disabled={!clipsKeepable} onchange={setKeepClips} />
          </div>
          <div class="row" data-setting="backup" class:dim={embedded || storageBlocked}>
            <div class="info">
              <div class="name">{t().backup.title}</div>
              <div class="desc">{embedded || storageBlocked ? t().backup.unavailable : t().backup.hint}</div>
            </div>
            <div class="pair">
              <button class="btn" data-cmd="backupSettings" disabled={embedded || storageBlocked} aria-label={t().backup.backupTitle} onclick={() => openBackup('backup')}>{t().backup.backup}</button>
              <button class="btn" data-cmd="restoreSettings" disabled={embedded || storageBlocked} aria-label={t().backup.restoreTitle} onclick={() => openBackup('restore')}>{t().backup.restore}</button>
            </div>
          </div>
          <div class="row" data-setting="recentFiles">
            <div class="info"><div class="name">{t().app.recentFiles}</div><div class="desc">{t().settings.recentFilesHint}</div></div>
            <button class="btn" disabled={!recentCount} onclick={onClearRecent}>{t().app.clearRecentFiles}</button>
          </div>
        {/if}
      </div>
    </div>
  </div>
</dialog>

<style>
  /* A row the search picked lights up and fades. */
  :global(.setting-found) { animation: setting-found 1.6s ease-out; }
  @keyframes -global-setting-found { from, 30% { background: var(--w-accent-soft); } to { background: transparent; } }
  dialog {
    overflow: hidden;
    font-size: 0.85rem;
  }

  .shell {
    display: flex;
    width: min(760px, calc(100vw / var(--zoomed, 1) - 32px));
    height: min(560px, calc(100vh / var(--zoomed, 1) - 64px));
  }

  .side {
    flex: none;
    width: 190px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 18px 10px;
    background: var(--w-hover);
    border-inline-end: 1px solid var(--w-border);
  }
  nav { display: flex; flex-direction: column; gap: 2px; }
  h2 { font-size: 1rem; padding: 0 10px 2px; }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 10px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--w-text-dim);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .nav-item:hover { background: var(--w-pressed); color: var(--color-text); }
  .nav-item.active { background: var(--w-accent-soft); color: var(--w-accent); font-weight: 600; }

  /* Only the content scrolls; the title stays put with the close button, overscroll too. */
  .pane {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    padding: 0 28px 24px;
  }
  h3 {
    margin: 0 28px;
    font-size: 1.15rem;
    padding-block: 18px 10px;
    padding-inline: 0 40px;
    border-bottom: 1px solid var(--w-border);
  }
  .close {
    position: absolute;
    top: 14px;
    inset-inline-end: 14px;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--w-text-dim);
    cursor: pointer;
  }
  .close:hover { background: var(--w-hover); color: var(--color-text); }

  .row {
    display: flex;
    align-items: center;
    gap: 24px;
    padding: 14px 0;
    border-bottom: 1px solid var(--w-border);
  }
  .row:last-child { border-bottom: 0; }
  .row.stack { flex-direction: column; align-items: stretch; gap: 10px; }
  .row.sub { padding-inline-start: 16px; }
  .row.dim .name { color: var(--w-text-tertiary); }
  .info { flex: 1; min-width: 0; }
  .name { font-weight: 500; }
  .desc, em { color: var(--color-text-muted); font-size: 0.78rem; line-height: 1.4; margin-top: 2px; }
  em { display: block; font-style: normal; }
  .notice {
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--w-accent-soft);
    color: var(--w-accent);
    font-size: 0.78rem;
    font-weight: 600;
  }

  .btn, select, .num, .field {
    flex: none;
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 12px;
    font: inherit;
  }
  .btn { cursor: pointer; }
  .btn:hover:not(:disabled) { background: var(--color-btn-hover); }
  .btn:disabled, .num:disabled { opacity: 0.45; cursor: default; }
  select { max-width: 200px; cursor: pointer; }
  .num { width: 64px; padding: 5px 8px; }
  .field { width: 230px; padding: 5px 8px; }
  .field.short { width: 100px; }
  .pair { display: flex; gap: 6px; flex-shrink: 0; }
  .pair .field.short { width: 150px; }
  .field:disabled, select:disabled { opacity: 0.45; cursor: default; }
  .desc.ok { color: var(--w-accent); font-weight: 600; }
  .command { display: grid; grid-template-columns: 150px 1fr auto; gap: 6px; align-items: start; }
  .command .field { width: auto; min-width: 0; font: inherit; }
  .command textarea { resize: vertical; }
  .command .taken { grid-column: 1 / -1; color: var(--color-danger); }

  .segmented {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
    padding: 3px;
    border-radius: 8px;
    background: var(--w-hover);
  }
  .segmented button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px 8px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--w-text-dim);
    font: inherit;
    cursor: pointer;
  }
  .segmented button:hover { color: var(--color-text); }
  .segmented button.on { background: var(--color-surface); color: var(--color-text); box-shadow: 0 1px 3px rgb(0 0 0 / 15%); }
  .segmented.two { grid-template-columns: repeat(2, 1fr); }
  .segmented.three { grid-template-columns: repeat(3, 1fr); }
  /* Each choice's sample shows its own colouring, whatever is picked. */
  .mode-colorful { stroke: var(--w-icon-blue); }
  .mode-accent { stroke: var(--w-accent); }
  @media (forced-colors: active) { .mode-colorful, .mode-accent { stroke: currentColor; } }
  .chrome-opt { display: flex; flex-direction: column; align-items: center; }
  .chrome-opt small { font-size: 0.72rem; color: var(--color-text-muted); }
  .swatch { width: 12px; height: 12px; border-radius: 50%; border: 1px solid var(--w-border-strong); }
  .swatch.allBlack { background: #000; }
  .swatch.auto { background: linear-gradient(135deg, #fff 50%, #2b2f36 50%); }
  .accents { display: flex; flex-wrap: wrap; gap: 6px; }
  .accents button { width: 22px; height: 22px; padding: 0; border: 2px solid var(--color-surface); border-radius: 50%; outline: 1px solid var(--w-border-strong); background: var(--brand-slate); cursor: pointer; }
  .accents { align-items: center; }
  .accents button.on, .accents .custom.on { outline: 2px solid var(--color-text); }
  .accents .custom { appearance: none; width: 22px; height: 22px; padding: 0; border: 2px solid var(--color-surface); border-radius: 50%; outline: 1px solid var(--w-border-strong); background: conic-gradient(#e0483e, #e0b43e, #4caf50, #3ea6e0, #6a5ae0, #e03ea6, #e0483e); cursor: pointer; }
  .row:has(> .accent-mixer) { flex-wrap: wrap; }
  .accent-mixer { display: flex; flex-basis: 100%; justify-content: flex-end; }
  .field.accent-hex { width: 6.5em; font-family: ui-monospace, monospace; }

  .choices { display: flex; flex-direction: column; gap: 6px; }
  .choice {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 9px 12px;
    border: 1px solid var(--w-border);
    border-radius: 8px;
    cursor: pointer;
  }
  .choice:hover { background: var(--w-hover); }
  .choice.on { border-color: var(--w-accent-fill); background: var(--w-accent-soft); }

  /* A phone held sideways: the sections scroll. */
  @media (max-height: 460px) {
    nav { min-height: 0; overflow-y: auto; }
    .nav-item { flex: none; }
  }
  /* A phone: the side bar becomes a row of tabs above the pane. */
  @media (max-width: 600px) {
    .shell { flex-direction: column; }
    .side { width: auto; padding: 10px; border-inline-end: 0; border-bottom: 1px solid var(--w-border); }
    .side > :global(.search) { margin-inline-end: 40px; }
    nav { flex-direction: row; overflow-x: auto; }
    h2 { display: none; }
    .nav-item { flex: none; }
    .scroll { padding: 0 16px 20px; }
    h3 { margin: 0 16px; padding-top: 14px; }
    .segmented { grid-template-columns: repeat(2, 1fr); }
  }
</style>
