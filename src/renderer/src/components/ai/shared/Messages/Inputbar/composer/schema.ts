import { Node, mergeAttributes } from '@tiptap/core';

// 文档根节点，单段落模型
export const ComposerDocument = Node.create({
  name: 'composerDoc',
  topNode: true,
  content: 'block+',
});

// 段落节点
export const ComposerParagraph = Node.create({
  name: 'composerParagraph',
  group: 'block',
  content: 'inline*',
  parseHTML: () => [{ tag: 'p' }],
  renderHTML: ({ HTMLAttributes }) => ['p', mergeAttributes(HTMLAttributes), 0],
});

// 纯文本节点
export const ComposerText = Node.create({
  name: 'composerText',
  group: 'inline',
});

// 换行节点，Enter 插入 <br>
export const ComposerHardBreak = Node.create({
  name: 'composerHardBreak',
  inline: true,
  group: 'inline',
  selectable: false,
  parseHTML: () => [{ tag: 'br' }],
  renderHTML: () => ['br'],
});
