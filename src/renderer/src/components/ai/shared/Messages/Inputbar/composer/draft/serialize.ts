import type { Editor, JSONContent } from '@tiptap/core';
import type { ComposerSerializedDraft, ComposerSerializedToken, ComposerTokenKind } from '../types';

/**
 * 序列化编辑器内容为 { text, tokens[] } 结构
 * 遍历 JSON 树：
 *   - text 节点 → 拼接文本
 *   - hardBreak → 添加 \n
 *   - composerToken → 提取 attrs，记录 textOffset + index，拼接 promptText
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
      const promptText = typeof attrs.promptText === 'string' ? attrs.promptText : '';
      const kindValue = attrs.kind;
      const kind: ComposerTokenKind =
        typeof kindValue === 'string' && isValidKind(kindValue) ? kindValue : 'file';
      tokens.push({
        id: typeof attrs.id === 'string' ? attrs.id : '',
        kind,
        textOffset: text.length,
        index: tokens.length,
        label: typeof attrs.label === 'string' ? attrs.label : '',
        promptText: promptText || undefined,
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

// info 验证 kind 是否为合法值
function isValidKind(value: string): value is ComposerTokenKind {
  const validKinds = ['file', 'model', 'knowledge', 'command', 'reference', 'promptVariable', 'quote', 'folder', 'skill', 'agent', 'workspace'];
  return validKinds.includes(value);
}
