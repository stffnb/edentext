// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor, Extensions } from '@tiptap/core';
import type { Component } from 'svelte';
import type { IconName } from '../components/ribbon/icons';

// A module compiled into a build: what it may contribute,
// and what the app hands it. Without one, every use of it is empty.

export interface ModuleHost {
  /** The body's editor, and the one being typed in (an open header's or the body's). */
  body(): Editor | null;
  active(): Editor | null;
  /** The document language as a BCP 47 tag, null where it names none. */
  language(): string | null;
  /** Whether the reader may change nothing. */
  readOnly(): boolean;
  /** An event to the embedding page; false without one. */
  notify(type: string, data?: Record<string, unknown>): boolean;
  /** Runs a change that is no edit of the reader's: a clean document stays clean. */
  unedited(change: () => void): void;
}

export interface ModulePaneProps {
  host: ModuleHost;
  /** Moves with every transaction of the active editor. */
  tick: number;
  onClose: () => void;
}

export interface EditorModule {
  /** Editor extensions, in the body as in headers and footers. */
  extensions?: Extensions;
  /** A button at the end of the Insert tab; it opens and closes the pane. */
  button?: { group: () => string; label: () => string; title: () => string; icon: IconName };
  pane?: Component<ModulePaneProps>;
  /** Embed messages by type; the return value (or promise) is the reply's `result`. */
  messages?: Record<string, (message: Record<string, unknown>) => unknown>;
  /** The editor is up; called once, before any message. */
  start?(host: ModuleHost): void;
  /** Another document was put in front of the reader, or an empty one started. */
  opened?(): void;
  /** The reader asked for every field to be updated (F9, References ▸ Update fields). */
  updateFields?(): void;
  /** Whether the pages show something now that a print must not. */
  screenOnly?(): boolean;
  /** Print or PDF lays the pages out (true), or is done with them (false). */
  printing?(on: boolean): void;
}
