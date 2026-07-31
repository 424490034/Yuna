import { History } from '@tiptap/extension-history';
import { Placeholder } from '@tiptap/extension-placeholder';
import { ComposerDocument, ComposerParagraph, ComposerText, ComposerHardBreak } from './schema';
import { ComposerTokenNode } from './tokenNode';
import { createComposerSuggestionExtension, createDefaultSuggestionSources } from './suggestionExtension';
import type { SuggestionKeyDownProps } from '@tiptap/suggestion';
import type { SuggestionActiveChangeOptions } from './suggestionExtension';
import type { CommandActionCallbacks } from './quickPanel/commandItems';

export interface ComposerPresetOptions {
  placeholder?: string;
  historyDepth?: number;
  // info 建议面板激活回调（headless 模式桥接）
  onSuggestionActiveChange?: (options: SuggestionActiveChangeOptions) => void;
  // info 建议面板关闭回调
  onSuggestionExit?: (options: SuggestionActiveChangeOptions) => void;
  // info 建议面板键盘事件回调
  onSuggestionKeyDown?: (props: SuggestionKeyDownProps) => boolean;
  // info / 命令面板 action 回调
  commandCallbacks?: CommandActionCallbacks;
  // info Feature 类型（用于 @ 面板实体引用查询）
  featureType?: string;
}

export function createComposerPreset(options: ComposerPresetOptions = {}) {
  const sources = createDefaultSuggestionSources(
    options.onSuggestionActiveChange
      ? () => options.onSuggestionActiveChange!
      : undefined,
    options.onSuggestionExit
      ? () => options.onSuggestionExit!
      : undefined,
    options.onSuggestionKeyDown
      ? () => options.onSuggestionKeyDown!
      : undefined,
    options.commandCallbacks,
    options.featureType,
  );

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
    createComposerSuggestionExtension(sources),
  ];
}