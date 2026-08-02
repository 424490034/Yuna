// info Composer 与 QuickPanel 之间的桥接工具函数
// info 提供文本偏移计算、触发上下文获取等能力
// info 参考 quickPanel/bridge.ts 设计

import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

// info 检查触发字符前是否有有效边界
export function hasComposerQuickPanelTriggerBoundary(textBeforeTrigger: string): boolean {
  if (textBeforeTrigger.length === 0) return true;
  return /\s/.test(textBeforeTrigger.slice(-1));
}

// info 获取叶子节点的文本内容（hardBreak 返回 \n，其他返回空）
function getComposerInputLeafText(node: ProseMirrorNode): string {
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
function getComposerTextOffset(editor: Editor, position: number): number {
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
