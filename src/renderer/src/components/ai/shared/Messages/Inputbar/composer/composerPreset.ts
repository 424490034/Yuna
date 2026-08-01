// info Composer 编辑器预设配置
// info 组装所有 tiptap 扩展（Document、Paragraph、Text、HardBreak、TokenNode、UndoRedo、Placeholder、Suggestion）
// info 基于 Cherry Studio composerPreset.ts 设计迁移

import type { EditorOptions } from '@tiptap/core';
import { Placeholder } from '@tiptap/extension-placeholder';
import { ComposerTokenNode } from './tokenNode';
import type { ComposerTokenAttrs } from './types';
import type { ComposerSuggestionSource } from './suggestionExtension';
import { createComposerSuggestionExtension } from './suggestionExtension';
import {
  ComposerDocument,
  ComposerParagraph,
  ComposerText,
  ComposerHardBreak,
  ComposerUndoRedo,
} from './schema';

// info Composer 编辑器预设选项
export interface ComposerEditorPresetOptions {
  // info 占位符文本
  placeholder?: string;
  // info 是否启用撤销/重做
  enableUndoRedo?: boolean;
  // info 自定义 Token 渲染器
  renderToken?: (token: ComposerTokenAttrs) => React.ReactNode;
  // info 建议源列表
  suggestionSources?: ComposerSuggestionSource[];
}

// info 创建 Composer 编辑器预设（返回 tiptap extensions 数组）
export function createComposerEditorPreset({
  placeholder,
  enableUndoRedo = true,
  renderToken: _renderToken,
  suggestionSources = [],
}: ComposerEditorPresetOptions = {}): EditorOptions['extensions'] {
  return [
    ComposerDocument,
    ComposerParagraph,
    ComposerText,
    ComposerHardBreak,
    // info 占位符扩展
    Placeholder.configure({
      placeholder,
      showOnlyWhenEditable: true,
      showOnlyCurrent: true,
      includeChildren: false,
    }),
    // info Token 节点
    ComposerTokenNode,
    // info 建议面板扩展（/ 命令、@ 模型、# 知识库）
    ...(suggestionSources.length > 0 ? [createComposerSuggestionExtension(suggestionSources)] : []),
    // info 撤销/重做扩展
    ...(enableUndoRedo ? [ComposerUndoRedo] : []),
  ];
}