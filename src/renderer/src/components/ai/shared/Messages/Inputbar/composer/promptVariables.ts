import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, type Selection } from '@tiptap/pm/state';

import { type ComposerTokenMarkerRule, createComposerTokenMarkerInlineContent } from './composerTokenMarkers';
import { COMPOSER_TOKEN_NODE_NAME, requestComposerPromptVariableEdit } from './tokenNode';
import type { ComposerDraftToken } from './types';
import { normalizeComposerTokenAttrs } from './types';

// info 提示变量段落类型
export type PromptVariableSegment =
  | { type: 'text'; text: string }
  | { type: 'variable'; index: number; raw: string; variableName: string };

// info 提示变量匹配模式（${variableName}）
export const PROMPT_VARIABLE_PATTERN = /\$\{([^}\r\n]+)\}/g;

// info 提示变量 ID 匹配模式（prompt-variable:索引:名称）
const PROMPT_VARIABLE_ID_PATTERN = /^prompt-variable:(\d+):/;

// info 向段落数组中追加文本段落（合并相邻文本）
function pushTextSegment(segments: PromptVariableSegment[], text: string): void {
  if (!text) return;
  const previous = segments[segments.length - 1];
  if (previous?.type === 'text') {
    previous.text += text;
    return;
  }
  segments.push({ type: 'text', text });
}

// info 解析文本中的提示变量段落（${variableName}）
export function parsePromptVariableSegments(text: string): PromptVariableSegment[] {
  const segments: PromptVariableSegment[] = [];
  let cursor = 0;
  let variableIndex = 0;

  for (const match of text.matchAll(PROMPT_VARIABLE_PATTERN)) {
    const raw = match[0];
    const matchIndex = match.index ?? 0;
    const variableName = match[1]?.trim() ?? '';

    if (!variableName) continue;

    pushTextSegment(segments, text.slice(cursor, matchIndex));
    segments.push({ type: 'variable', index: variableIndex, raw, variableName });
    variableIndex += 1;
    cursor = matchIndex + raw.length;
  }

  pushTextSegment(segments, text.slice(cursor));
  return segments.length ? segments : [{ type: 'text', text }];
}

// info 创建提示变量 Token
export function createPromptVariableToken(variableName: string, raw: string, index: number): ComposerDraftToken {
  return {
    id: `prompt-variable:${index}:${variableName}`,
    kind: 'promptVariable',
    label: variableName,
    description: raw,
    promptText: raw,
    payload: { raw, variableName },
  };
}

// info 创建提示变量标记规则
export function createPromptVariableMarkerRule(options: { startIndex?: number } = {}): ComposerTokenMarkerRule {
  const startIndex = options.startIndex ?? 0;
  let variableIndex = 0;

  return {
    id: 'promptVariable',
    pattern: PROMPT_VARIABLE_PATTERN,
    resolve: (match) => {
      const raw = match[0];
      const matchIndex = match.index ?? 0;
      const variableName = match[1]?.trim() ?? '';
      if (!raw || !variableName) return null;

      const token = createPromptVariableToken(variableName, raw, startIndex + variableIndex);
      variableIndex += 1;
      return { from: matchIndex, to: matchIndex + raw.length, token };
    },
  };
}

// info 从 Token 中读取提示变量索引
function readPromptVariableIndex(token: ComposerDraftToken): number | undefined {
  if (token.kind !== 'promptVariable') return undefined;
  const match = PROMPT_VARIABLE_ID_PATTERN.exec(token.id);
  if (!match) return undefined;

  const index = Number.parseInt(match[1], 10);
  return Number.isFinite(index) ? index : undefined;
}

// info 获取编辑器中下一个可用的提示变量索引
export function getNextPromptVariableIndex(editor: Editor): number {
  let nextIndex = 0;

  editor.state.doc.descendants((node) => {
    if (node.type.name !== COMPOSER_TOKEN_NODE_NAME) return;
    const token = normalizeComposerTokenAttrs(node.attrs);
    const index = readPromptVariableIndex(token);
    if (index !== undefined) nextIndex = Math.max(nextIndex, index + 1);
  });

  return nextIndex;
}

// info 创建提示变量内联内容（JSONContent 数组）
export function createPromptVariableInlineContent(
  text: string,
  options: { startIndex?: number } = {},
): JSONContent[] {
  const startIndex = options.startIndex ?? 0;
  return createComposerTokenMarkerInlineContent(text, [createPromptVariableMarkerRule({ startIndex })]).content;
}

// info 创建提示变量文档内容（JSONContent 文档）
export function createPromptVariableContent(text: string): JSONContent {
  const content = createPromptVariableInlineContent(text);

  return {
    type: 'doc',
    content: [{ type: 'paragraph', ...(content.length > 0 && { content }) }],
  };
}

// info 将编辑器中的文本变量标记替换为 Token 节点
export function tokenizePromptVariablesInEditor(editor: Editor): boolean {
  const replacements: Array<{ from: number; to: number; token: ComposerDraftToken }> = [];
  let variableIndex = getNextPromptVariableIndex(editor);

  editor.state.doc.descendants((node, position) => {
    if (!node.isText) return;
    const text = node.text ?? '';
    const segments = parsePromptVariableSegments(text);
    let offset = 0;

    for (const segment of segments) {
      if (segment.type === 'text') {
        offset += segment.text.length;
        continue;
      }

      replacements.push({
        from: position + offset,
        to: position + offset + segment.raw.length,
        token: createPromptVariableToken(segment.variableName, segment.raw, variableIndex),
      });
      variableIndex += 1;
      offset += segment.raw.length;
    }
  });

  if (!replacements.length) return false;

  const tokenNodeType = editor.schema.nodes[COMPOSER_TOKEN_NODE_NAME];
  if (!tokenNodeType) return false;

  const transaction = editor.state.tr;
  for (const replacement of replacements.reverse()) {
    transaction.replaceWith(replacement.from, replacement.to, tokenNodeType.create(replacement.token));
  }

  if (!transaction.docChanged) return false;
  editor.view.dispatch(transaction);
  return true;
}

// info 获取当前选中的节点
function getSelectionNode(selection: Selection): ProseMirrorNode | null {
  if (selection instanceof NodeSelection) return selection.node;
  if (!('node' in selection)) return null;
  return selection.node as ProseMirrorNode;
}

// info 获取当前选中的提示变量 Token
export function getSelectedPromptVariableToken(
  editor: Editor,
): { position: number; token: ComposerDraftToken } | null {
  const selection = editor.state.selection;
  const node = getSelectionNode(selection);
  if (!node) return null;
  if (node.type.name !== COMPOSER_TOKEN_NODE_NAME) return null;

  const token = normalizeComposerTokenAttrs(node.attrs);
  if (token.kind !== 'promptVariable') return null;

  return {
    position: selection.from,
    token,
  };
}

// info 选择相邻的提示变量 Token（循环切换）
export function selectPromptVariableToken(editor: Editor, direction: 1 | -1): ComposerDraftToken | null {
  const tokens: Array<{ position: number; token: ComposerDraftToken }> = [];

  editor.state.doc.descendants((node, position) => {
    if (node.type.name !== COMPOSER_TOKEN_NODE_NAME) return;
    const token = normalizeComposerTokenAttrs(node.attrs);
    if (token.kind === 'promptVariable') tokens.push({ position, token });
  });

  if (!tokens.length) return null;

  const currentPosition = editor.state.selection.from;
  const currentIndex = tokens.findIndex((t) => t.position === currentPosition);
  const nextIndex =
    direction > 0
      ? currentIndex >= 0
        ? (currentIndex + 1) % tokens.length
        : Math.max(
            0,
            tokens.findIndex((t) => t.position > currentPosition),
          )
      : currentIndex >= 0
        ? (currentIndex - 1 + tokens.length) % tokens.length
        : (() => {
            let found = -1;
            for (let i = tokens.length - 1; i >= 0; i--) {
              if (tokens[i].position < currentPosition) {
                found = i;
                break;
              }
            }
            return found;
          })();

  const target = tokens[nextIndex >= 0 ? nextIndex : tokens.length - 1];
  editor.chain().focus().setNodeSelection(target.position).run();
  // info 尝试使用 editComposerToken 命令，否则回退到 DOM 事件
  const commands = editor.commands as Record<string, unknown>;
  if (typeof commands.editComposerToken === 'function') {
    (commands.editComposerToken as (tokenId: string, position?: number) => void)(target.token.id, target.position);
  } else {
    requestComposerPromptVariableEdit(editor.view?.dom, target.token.id, target.position);
  }
  return target.token;
}

// info 更新当前选中的提示变量 Token 的值
export function updateSelectedPromptVariableToken(editor: Editor, nextValue: string): boolean {
  const selected = getSelectedPromptVariableToken(editor);
  if (!selected) return false;

  const selection = editor.state.selection;
  const node = getSelectionNode(selection);
  if (!node) return false;
  const nextLabel = nextValue || selected.token.label;
  const transaction = editor.state.tr.setNodeMarkup(selected.position, undefined, {
    ...node.attrs,
    label: nextLabel,
    promptText: nextValue,
  });
  if (selection instanceof NodeSelection) {
    transaction.setSelection(NodeSelection.create(transaction.doc, selected.position));
  }
  editor.view.dispatch(transaction);
  return true;
}