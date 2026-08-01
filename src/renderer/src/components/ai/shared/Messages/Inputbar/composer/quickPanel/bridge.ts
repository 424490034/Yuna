// info Composer 与 QuickPanel 之间的桥接工具函数
// info 提供文本偏移计算、触发上下文获取、建议项转换等能力
// info 基于 Cherry Studio quickPanel/bridge.ts 设计迁移

import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { QuickPanelListItem } from './types';

// info 根面板允许的前缀字符（空格、换行、制表符）
export const ROOT_QUICK_PANEL_ALLOWED_PREFIXES = [' ', '\n', '\t'];

// info 建议项接口（与 suggestionExtension 共享）
export interface ComposerSuggestionItem {
  id: string;
  label: React.ReactNode | string;
  description?: React.ReactNode | string;
  icon?: React.ReactNode | string;
  filterText?: string;
  selected?: boolean;
  disabled?: boolean;
  isMenu?: boolean;
  suffix?: React.ReactNode | string;
  searchAliases?: readonly string[];
  command: (options: {
    editor: Editor;
    range: { from: number; to: number };
    item: ComposerSuggestionItem;
    query: string;
  }) => void;
}

// info 检查触发字符前是否有有效边界
export function hasComposerQuickPanelTriggerBoundary(textBeforeTrigger: string): boolean {
  if (textBeforeTrigger.length === 0) return true;
  return /\s/.test(textBeforeTrigger.slice(-1));
}

// info 获取叶子节点的文本内容（hardBreak 返回 \n，其他返回空）
export function getComposerInputLeafText(node: ProseMirrorNode): string {
  if (node.type.name === 'composerHardBreak') return '\n';
  return '';
}

// info 获取编辑器全部纯文本内容
export function getComposerInputText(editor: Editor): string {
  return editor.state.doc.textBetween(
    0,
    editor.state.doc.content.size,
    '\n',
    getComposerInputLeafText,
  );
}

// info 计算指定 ProseMirror 位置的文本偏移
export function getComposerTextOffset(editor: Editor, position: number): number {
  return editor.state.doc.textBetween(
    0,
    position,
    '\n',
    getComposerInputLeafText,
  ).length;
}

// info 获取光标位置的文本偏移
export function getComposerCursorTextOffset(editor: Editor): number {
  return getComposerTextOffset(editor, editor.state.selection.from);
}

// info 获取建议触发上下文
// info 返回查询锚点、光标偏移、触发前文本和触发文本
export function getComposerSuggestionTriggerContext(
  editor: Editor,
  options: {
    range: { from: number };
    query: string;
    text?: string;
    triggerChar: string;
  },
): {
  cursorOffset: number;
  queryAnchor: number;
  textBeforeTrigger: string;
  triggerText: string;
} {
  const textBeforeTrigger = editor.state.doc.textBetween(
    0,
    options.range.from,
    '\n',
    getComposerInputLeafText,
  );
  const queryAnchor = textBeforeTrigger.length;
  const triggerText = options.text || `${options.triggerChar}${options.query}`;
  const cursorOffset = options.range.from
    ? getComposerCursorTextOffset(editor)
    : queryAnchor + triggerText.length;

  return {
    cursorOffset,
    queryAnchor,
    textBeforeTrigger,
    triggerText,
  };
}

// info 根据文本偏移计算 ProseMirror 位置（二分查找）
export function getComposerPositionAtTextOffset(editor: Editor, textOffset: number): number {
  const targetOffset = Math.max(0, textOffset);
  let low = 0;
  let high = editor.state.doc.content.size;

  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (getComposerTextOffset(editor, mid) < targetOffset) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  return Math.max(1, Math.min(low, editor.state.doc.content.size));
}

// info 将 Composer 建议项转换为 QuickPanel 列表项
export function createComposerSuggestionQuickPanelItem(
  item: ComposerSuggestionItem,
  options: {
    editor: Editor;
    query: string;
    range: { from: number; to: number };
  },
): QuickPanelListItem {
  return {
    id: item.id,
    label: item.label,
    description: item.description,
    icon: item.icon,
    suffix: item.suffix,
    filterText: item.filterText,
    searchAliases: item.searchAliases,
    isSelected: item.selected,
    isMenu: item.isMenu,
    disabled: item.disabled,
    action: () => {
      item.command({
        editor: options.editor,
        range: options.range,
        item,
        query: options.query,
      });
    },
  };
}