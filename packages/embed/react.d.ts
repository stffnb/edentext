// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Steffen Becker
import type { ForwardRefExoticComponent, HTMLAttributes, RefAttributes } from 'react';
import type { EdenTextFrame, EdenTextSettings } from './index.js';

export interface EdenTextProps extends EdenTextSettings, Omit<HTMLAttributes<HTMLDivElement>, keyof EdenTextSettings | 'onError'> {
  /** The EdenText instance, '/edentext/' by default. A new url starts a new editor. */
  url?: string;
  /** 'lazy' (default) loads the editor once it nears the viewport, 'eager' at once. */
  loading?: 'lazy' | 'eager';
  /** The first `load` follows `onReady`: the start screen waits for it (sent within 10 s, then 30 s at most). Read at mount. */
  awaitLoad?: boolean;
  onReady?: (editor: EdenTextFrame) => void;
  onDirty?: (dirty: boolean) => void;
  /** The reader pressed Save or Ctrl+S. */
  onSaveRequest?: () => void;
  /** What an import could not keep. */
  onWarning?: (warnings: string[]) => void;
  /** The reader started a new document from a template, which has no file of yours yet. */
  onTemplate?: (template: string, name: string) => void;
  /** The editor turned the page away or speaks another protocol. */
  onError?: (error: Error) => void;
}

export type EdenTextHandle = Pick<EdenTextFrame, 'ready' | 'version' | 'configure' | 'load' | 'newDocument' | 'export' | 'markSaved'>;

export const EdenText: ForwardRefExoticComponent<EdenTextProps & RefAttributes<EdenTextHandle>>;
