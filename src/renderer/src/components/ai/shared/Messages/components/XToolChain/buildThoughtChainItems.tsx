// info ThoughtChain 条目构建工具 - 从 parts 构建 ThoughtChain 节点列表
// info 供 XToolChain 组件使用，复用格式化函数和提取工具

import React from 'react';
import type { ThoughtChainItemType } from '@ant-design/x';
import { SafeMarkdown } from '../../../../base/SafeMarkdown';
import { markdownComponents } from '../../../utils/markdownComponents';
import type {
  YuanMessagePart,
  ReasoningPart,
  ToolCallPart,
  ToolResultPart,
} from '../../../types/parts';
import { isToolCallPart, isToolResultPart } from '../../../types/parts';
import { extractToolParts } from '../../utils/messageExtractors';
import {
  formatToolCallContent,
  formatToolResultContent,
} from '../../utils/formatToolContent';
import { getToolIcon } from '../ToolRenderers/toolIconMap';
import { getToolActivity } from '../ToolRenderers/getToolActivity';
import { getToolStatus } from '../ToolRenderers/toolStatusMap';
import { getToolRenderer } from '../ToolRenderers/toolRendererRegistry';
import type { ToolRendererProps } from '../ToolRenderers/ToolRenderer.types';

/** 从 parts 构建 ThoughtChain 节点列表 */
export function buildThoughtChainItems(
  parts: YuanMessagePart[],
  isLoading: boolean,
): ThoughtChainItemType[] {
  const items: ThoughtChainItemType[] = [];

  // info 提取推理 parts
  const reasoningParts = parts.filter(
    (p): p is ReasoningPart => p.type === 'reasoning',
  );
  // info 提取工具调用/结果 parts
  const toolParts = extractToolParts(parts);

  // info 无推理和工具调用且非加载中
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

  // info 构建推理节点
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

  // info 构建 toolCallId -> part 映射，用于配对工具调用和结果
  const toolCallMap = new Map<string, ToolCallPart>();
  const toolResultMap = new Map<string, ToolResultPart>();
  toolParts.forEach((part) => {
    if (isToolCallPart(part)) {
      toolCallMap.set(part.data.toolCallId, part);
    } else if (isToolResultPart(part)) {
      toolResultMap.set(part.data.toolCallId, part);
    }
  });

  // info 已通过 renderer 配对渲染的 tool-result ID（跳过重复渲染）
  const processedResultIds = new Set<string>();

  // info 构建工具调用/结果节点
  toolParts.forEach((part, idx) => {
    const isLast = idx === toolParts.length - 1;

    if (isToolCallPart(part)) {
      // info 工具调用节点
      const matchingResult = toolResultMap.get(part.data.toolCallId);
      const renderer = getToolRenderer(part.data.toolName);
      const status = getToolStatus(part, isLast && isLoading);
      // info ToolStatus 'pending' 映射为 ThoughtChain 'loading'
      const tcStatus = status === 'pending' ? 'loading' : status;
      const rendererProps: ToolRendererProps = {
        toolCall: part,
        toolResult: matchingResult,
        isStreaming: isLast && isLoading,
      };

      if (renderer && matchingResult) {
        // info 有结果时标记已处理，跳过独立结果节点
        processedResultIds.add(part.data.toolCallId);
      }

      items.push({
        key: part.id || `${part.type}-${idx}`,
        title: getToolActivity(part.data.toolName, part.data.args),
        status: tcStatus,
        icon: getToolIcon(part.data.toolName),
        blink: isLast && isLoading,
        collapsible: true,
        content: renderer
          ? React.createElement(renderer, rendererProps)
          : (
              <SafeMarkdown
                openLinksInNewTab
                components={markdownComponents}
                className="x-markdown-dark"
              >
                {formatToolCallContent(part.data.args)}
              </SafeMarkdown>
            ),
      });
    } else if (isToolResultPart(part)) {
      // info 工具结果节点 - 跳过已配对渲染的
      if (processedResultIds.has(part.data.toolCallId)) {
        return;
      }

      const matchingCall = toolCallMap.get(part.data.toolCallId);
      const renderer = matchingCall
        ? getToolRenderer(matchingCall.data.toolName)
        : undefined;
      const status = getToolStatus(part, isLast && isLoading);
      // info ToolStatus 'pending' 映射为 ThoughtChain 'loading'
      const tcStatus = status === 'pending' ? 'loading' : status;

      items.push({
        key: part.id || `${part.type}-${idx}`,
        title: matchingCall
          ? getToolActivity(matchingCall.data.toolName, matchingCall.data.args)
          : `工具结果：${part.data.toolName}`,
        status: tcStatus,
        icon: getToolIcon(part.data.toolName),
        blink: isLast && isLoading,
        collapsible: true,
        content: renderer && matchingCall
          ? React.createElement(renderer, {
              toolCall: matchingCall,
              toolResult: part,
              isStreaming: false,
            } as ToolRendererProps)
          : (
              <SafeMarkdown
                openLinksInNewTab
                components={markdownComponents}
                className="x-markdown-dark"
              >
                {formatToolResultContent(part.data.result, part.data.isError)}
              </SafeMarkdown>
            ),
      });
    }
  });

  return items;
}
