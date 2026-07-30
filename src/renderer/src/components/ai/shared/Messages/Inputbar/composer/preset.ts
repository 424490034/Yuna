import { Extension } from '@tiptap/core';
import { History } from '@tiptap/extension-history';
import { Placeholder } from '@tiptap/extension-placeholder';
import { ComposerDocument, ComposerParagraph, ComposerText, ComposerHardBreak } from './schema';
import { ComposerTokenNode } from './tokenNode';

export interface ComposerPresetOptions {
  placeholder?: string;
  historyDepth?: number;
}

export function createComposerPreset(options: ComposerPresetOptions = {}) {
  return [
    ComposerDocument,
    ComposerParagraph,
    ComposerText,
    ComposerHardBreak,
    History.configure({
      depth: options.historyDepth ?? 100,
      newGroupDelay: 500,
    }),
    Placeholder.configure({
      placeholder: options.placeholder ?? '输入消息…',
    }),
    ComposerTokenNode,
  ];
}
