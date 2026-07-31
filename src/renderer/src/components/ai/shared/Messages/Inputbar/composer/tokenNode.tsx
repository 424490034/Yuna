import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import React, { useCallback } from 'react';
import type { ComposerTokenAttrs } from './types';
import { TokenWrapper, RemoveButton } from './tokenNodeStyles';

/**
 * TokenNodeViewComponent — tiptap React node view 组件
 * 在编辑器中内联渲染 Token chip
 */
const TokenNodeViewComponent: React.FC<NodeViewProps> = ({
  node,
  editor,
  getPos,
}) => {
  const attrs = node.attrs as unknown as ComposerTokenAttrs;
  const { kind, label, icon } = attrs;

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
      <TokenWrapper $kind={kind} data-composer-token={node.attrs.id}>
        {icon && <span>{icon}</span>}
        <span>{label}</span>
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
  name: 'composerToken',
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
});
