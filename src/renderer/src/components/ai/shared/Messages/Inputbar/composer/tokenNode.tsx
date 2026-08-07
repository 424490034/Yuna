import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import React, { useCallback, useEffect, useState } from 'react';
import type { ComposerTokenAttrs } from './types';
import { TokenWrapper, RemoveButton, TokenIcon } from './tokenNodeStyles';
import { fetchTranscript, type TranscriptResult } from './quickPanel/fetchTranscript';

// info Composer Token 节点名称常量
export const COMPOSER_TOKEN_NODE_NAME = 'composerToken';

// info 提示变量编辑事件名称
export const COMPOSER_PROMPT_VARIABLE_EDIT_EVENT = 'composer-prompt-variable-edit';

// info 提示变量编辑事件详情
export interface ComposerPromptVariableEditEventDetail {
  tokenId: string;
  position?: number;
}

// info 请求编辑器中的提示变量进入编辑模式
export function requestComposerPromptVariableEdit(
  editorDom: HTMLElement | null | undefined,
  tokenId: string,
  position?: number,
): void {
  if (!editorDom) return;

  const view = editorDom.ownerDocument.defaultView ?? window;
  const requestFrame = view.requestAnimationFrame.bind(view);
  const dispatchEditRequest = () => {
    editorDom.dispatchEvent(
      new CustomEvent(COMPOSER_PROMPT_VARIABLE_EDIT_EVENT, {
        detail: { tokenId, position },
      }),
    );
  };
  requestFrame(() => {
    dispatchEditRequest();
    requestFrame(dispatchEditRequest);
  });
}

// info 删除指定范围的 token 节点
function deleteComposerTokenRange(editor: Editor, from: number, to: number): boolean {
  editor.view.dispatch(editor.state.tr.delete(from, to).scrollIntoView());
  return true;
}

// info 删除光标附近的 token 节点（Backspace 向左删，Delete 向右删）
function deleteComposerTokenNearSelection(
  editor: Editor,
  nodeName: string,
  direction: -1 | 1,
): boolean {
  const { selection } = editor.state;

  // info 若当前选中了 token 节点，直接删除
  if (selection instanceof NodeSelection && selection.node.type.name === nodeName) {
    return deleteComposerTokenRange(editor, selection.from, selection.to);
  }

  if (!selection.empty) return false;

  // info 查找光标相邻的 token 节点
  const adjacentNode = direction < 0
    ? selection.$from.nodeBefore
    : selection.$from.nodeAfter;

  if (!adjacentNode || adjacentNode.type.name !== nodeName) return false;

  const from = direction < 0
    ? selection.from - adjacentNode.nodeSize
    : selection.from;

  return deleteComposerTokenRange(editor, from, from + adjacentNode.nodeSize);
}

// info 扩展 tiptap 命令类型声明
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    composerToken: {
      // info 插入 composer token 节点
      insertComposerToken: (token: ComposerTokenAttrs) => ReturnType;
    };
  }
}

// info 各类型 token 的默认图标（Unicode 字符）
const DEFAULT_ICONS: Record<string, string> = {
  file: '\u{1F4C4}',       // 📄 文件
  model: '\u{1F916}',      // 🤖 模型
  knowledge: '\u{1F4DA}',  // 📚 知识库
  command: '\u{2699}\u{FE0F}', // ⚙️ 命令
  reference: '\u{1F517}',  // 🔗 引用
  workspace: '\u{1F4C2}',  // 📂 工作区
  skill: '\u{1F4E6}',      // 📦 技能
};

// info 各类型 token 的 aria-label 描述
const KIND_LABELS: Record<string, string> = {
  file: '文件引用',
  model: '模型引用',
  knowledge: '知识库',
  command: '命令',
  skill: '技能',
  reference: '对话引用',
  workspace: '工作区',
};

/**
 * TokenNodeViewComponent — tiptap React node view 组件
 * 在编辑器中内联渲染 Token chip，支持各类型默认图标和加载状态
 * reference token 会自动异步加载对话 transcript
 */
const TokenNodeViewComponent: React.FC<NodeViewProps> = ({
  node,
  editor,
  getPos,
}) => {
  const attrs = node.attrs as unknown as ComposerTokenAttrs;
  const { kind, label, icon, payload } = attrs;

  // info reference token 的 transcript 异步加载状态
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null);
  const [transcriptLoading, setTranscriptLoading] = useState(false);

  // info 判定是否正在加载（reference token 且 transcript 未加载）
  const isLoading =
    kind === 'reference' &&
    transcriptLoading &&
    !transcript;

  // info 获取显示图标：优先使用传入的 icon，否则使用默认图标
  const displayIcon = icon || DEFAULT_ICONS[kind] || '';

  // info 获取显示文本：加载中显示占位文字，加载完成显示摘要
  const displayLabel = isLoading
    ? '加载中...'
    : transcript
      ? transcript.title
      : label;

  // info reference token 异步加载 transcript
  useEffect(() => {
    if (kind !== 'reference') return;
    const conversationId = payload?.conversationId as string | undefined;
    if (!conversationId) return;

    // info 如果已加载 transcript，不再重复加载
    if (transcript || transcriptLoading) return;

    let cancelled = false;
    setTranscriptLoading(true);

    void fetchTranscript(conversationId, 'app').then((result) => {
      if (cancelled) return;
      setTranscriptLoading(false);
      if (result) {
        setTranscript(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [kind, payload?.conversationId, transcript, transcriptLoading]);

  // 点击移除按钮时删除该 token 节点
  const handleRemove = useCallback(() => {
    const pos = getPos();
    if (pos === undefined) return;
    // inline atom 节点，从 pos 到 pos + nodeSize 的范围
    editor
      .chain()
      .focus()
      .deleteRange({ from: pos, to: pos + node.nodeSize })
      .run();
  }, [editor, getPos, node.nodeSize]);

  return (
    <NodeViewWrapper
      as="span"
      className="inline align-baseline"
      contentEditable={false}
      data-composer-token-node=""
    >
      <TokenWrapper
        $kind={kind}
        $loading={isLoading}
        data-composer-token={node.attrs.id}
        aria-label={KIND_LABELS[kind] || kind}
      >
        {displayIcon && <TokenIcon>{displayIcon}</TokenIcon>}
        <span>{displayLabel}</span>
        <RemoveButton onClick={handleRemove} title="移除">
          ×
        </RemoveButton>
      </TokenWrapper>
    </NodeViewWrapper>
  );
};

/**
 * ComposerTokenNode — tiptap inline atom 节点
 * 用于在编辑器中内联显示 Token（文件、模型、知识库、命令、引用）
 */
export const ComposerTokenNode = Node.create({
  name: COMPOSER_TOKEN_NODE_NAME,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      id: { default: '' },
      kind: { default: 'file' as const },
      label: { default: '' },
      icon: { default: undefined },
      description: { default: undefined },
      promptText: { default: '' },
      payload: { default: undefined },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-composer-token]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-composer-token': '' }),
    ];
  },

  renderText({ node }) {
    return (node.attrs as ComposerTokenAttrs).promptText;
  },

  addNodeView() {
    return ReactNodeViewRenderer(TokenNodeViewComponent);
  },

  // info 添加 insertComposerToken 命令
  addCommands() {
    return {
      insertComposerToken:
        (token: ComposerTokenAttrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: token,
          });
        },
    };
  },

  // info 键盘快捷键：Backspace 删除左侧 token，Delete 删除右侧 token
  addKeyboardShortcuts() {
    return {
      Backspace: () => deleteComposerTokenNearSelection(this.editor, this.name, -1),
      Delete: () => deleteComposerTokenNearSelection(this.editor, this.name, 1),
    };
  },
});
