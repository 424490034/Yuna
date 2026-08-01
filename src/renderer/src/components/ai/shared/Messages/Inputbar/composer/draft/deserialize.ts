import type { JSONContent } from '@tiptap/core';
import type { ComposerSerializedDraft, ComposerTokenAttrs } from '../types';

/**
 * 从文本 + 可选快照创建编辑器 JSONContent
 * 将文本按 textOffset 切分，在对应位置插入 composerToken 节点
 */
export function createComposerDocumentContent(
  text: string,
  snapshot?: ComposerSerializedDraft,
): JSONContent {
  const paragraph: JSONContent = {
    type: 'composerParagraph',
    content: [],
  };

  if (snapshot?.tokens?.length) {
    // 按 textOffset 排序
    const sortedTokens = [...snapshot.tokens].sort((a, b) => a.textOffset - b.textOffset);
    let cursor = 0;

    for (const token of sortedTokens) {
      // token 之前的纯文本
      if (token.textOffset > cursor) {
        paragraph.content!.push({
          type: 'text',
          text: text.slice(cursor, token.textOffset),
        });
      }
      // token 节点
      paragraph.content!.push({
        type: 'composerToken',
        attrs: {
          id: token.id,
          kind: token.kind,
          label: token.label,
          promptText: token.promptText ?? '',
          ...(token.icon && { icon: token.icon }),
          ...(token.description && { description: token.description }),
          ...(token.payload != null && { payload: token.payload }),
        } as ComposerTokenAttrs,
      });
      cursor = token.textOffset;
    }

    // 剩余纯文本
    if (cursor < text.length) {
      paragraph.content!.push({
        type: 'text',
        text: text.slice(cursor),
      });
    }
  } else if (text) {
    // 无 token 快照，纯文本
    paragraph.content!.push({ type: 'text', text });
  } else {
    // 空内容
    paragraph.content!.push({ type: 'text', text: '' });
  }

  return {
    type: 'composerDoc',
    content: [paragraph],
  };
}
