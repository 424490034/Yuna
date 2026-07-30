import type { Editor, JSONContent } from '@tiptap/core';
import type { ComposerSerializedDraft, ComposerSerializedToken } from '../types';

/**
 * 序列化编辑器内容为 { text, tokens[] } 结构
 * 遍历 JSON 树：
 *   - text 节点 → 拼接文本
 *   - hardBreak → 添加 \n
 *   - composerToken → 提取 attrs，记录 textOffset，拼接 promptText
 */
export function serializeComposerDocument(editor: Editor): ComposerSerializedDraft {
  const json = editor.getJSON();
  return serializeJSONContent(json);
}

export function serializeJSONContent(json: JSONContent): ComposerSerializedDraft {
  const tokens: ComposerSerializedToken[] = [];
  let text = '';

  function walk(node: JSONContent): void {
    if (node.type === 'composerToken') {
      const attrs = node.attrs ?? {};
      const promptText = attrs.promptText ?? '';
      tokens.push({
        id: attrs.id ?? '',
        kind: attrs.kind ?? 'file',
        textOffset: text.length,
        length: promptText.length,
        label: attrs.label ?? '',
        promptText,
        payload: attrs.payload,
      });
      text += promptText;
      return;
    }

    if (node.text !== undefined && node.text !== null) {
      text += node.text;
      return;
    }

    if (node.type === 'composerHardBreak') {
      text += '\n';
      return;
    }

    if (node.content) {
      for (const child of node.content) {
        walk(child);
      }
    }
  }

  walk(json);
  return { text, tokens };
}
