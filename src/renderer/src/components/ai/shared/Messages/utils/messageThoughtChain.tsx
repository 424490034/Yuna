// info 消息思考链工具函数 — 从 parts 构建 ThoughtChain 节点列表
// info 供 BubbleContent 和 SubagentBlock 共用

import React from 'react';
import type { ThoughtChainItemType } from '@ant-design/x';
import { SafeMarkdown } from '../Markdown/SafeMarkdown';
import { markdownComponents } from '../../utils/markdownComponents';
import type {
  YuanMessagePart,
  ReasoningPart,
} from '../../types/parts';
import { extractToolParts } from './messageExtractors';
import {
  formatToolCallContent,
  formatToolResultContent,
} from './formatToolContent';

// info 从 parts 构建 ThoughtChain 节点列表
export const buildThoughtChainItemsFromParts = (
  parts: YuanMessagePart[],
  isLoading: boolean,
): ThoughtChainItemType[] => {
  const items: ThoughtChainItemType[] = [];
  // 推理 parts
  const reasoningParts = parts.filter(
    (p): p is ReasoningPart => p.type === 'reasoning',
  );
  // 工具调用/结果 parts
  const toolParts = extractToolParts(parts);

  // 无推理和工具调用且非加载中
  if (reasoningParts.length === 0 && toolParts.length === 0) {
    if (isLoading) {
      return [
        {
          key: 'thought-0',
          title: '思考中',
          status: 'loading',
          blink: true,
          collapsible: false,
        },
      ];
    }
    return [];
  }

  // 构建推理节点
  reasoningParts.forEach((part, idx) => {
    const isLast = idx === reasoningParts.length - 1 && toolParts.length === 0;
    items.push({
      key: part.id || `reasoning-${idx}`,
      title: idx === 0 ? '推理' : `推理-${idx + 1}`,
      status: isLast && isLoading ? 'loading' : 'success',
      blink: isLast && isLoading,
      collapsible: true,
      content: (
        <SafeMarkdown
          openLinksInNewTab
          components={markdownComponents}
          className="x-markdown-dark"
        >
          {part.text}
        </SafeMarkdown>
      ),
    });
  });

  // 构建工具调用/结果节点 — 使用格式化函数加语言标注、美化 JSON、错误标红、超长截断
  toolParts.forEach((part, idx) => {
    const isLast = idx === toolParts.length - 1;
    // info 错误结果标记 error 状态，ThoughtChain 会展示错误图标
    const isError = part.type === 'tool-result' && Boolean(part.isError);
    const title =
      part.type === 'tool-call'
        ? `工具调用：${part.toolName}`
        : `工具结果：${part.toolName}`;
    // info 按类型调用对应格式化函数（类型守卫自动收窄 part）
    const contentText =
      part.type === 'tool-call'
        ? formatToolCallContent(part.args)
        : formatToolResultContent(part.result, part.isError);
    items.push({
      key: part.id || `${part.type}-${idx}`,
      title,
      status: isError ? 'error' : isLast && isLoading ? 'loading' : 'success',
      blink: isLast && isLoading,
      collapsible: true,
      content: (
        <SafeMarkdown
          openLinksInNewTab
          components={markdownComponents}
          className="x-markdown-dark"
        >
          {contentText}
        </SafeMarkdown>
      ),
    });
  });

  return items;
};
