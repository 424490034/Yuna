// MessageProcessGroup — Process 折叠组组件
// 将连续的 reasoning + tool-call parts（思考过程+工具调用）包装为可折叠的 accordion
// 流式中默认展开 + 动态标题 + 实时计时；完成后自动折叠为摘要
// reasoning parts 通过 ThoughtChain 渲染，tool-call parts 通过 ToolBlockGroup 独立折叠
import React, { useCallback, useEffect, useMemo, useState } from 'react';
// @ant-design/x 思考链组件
import { Think, ThoughtChain } from '@ant-design/x';
// Ant Design 图标
import { DownOutlined, RightOutlined } from '@ant-design/icons';
// styled-components
import styled from 'styled-components';
// 思考链构建工具 — 复用现有基础设施
import { buildThoughtChainItemsFromParts } from '../../utils/messageThoughtChain';
// 子智能体输出卡片
import { AgentExecutionTimeline } from '../AgentExecutionTimeline';
import { parseSubagentPart } from '../subagentShared';
import type { SubagentBlockProps } from '../subagentShared';
// 消息 parts 类型
import type { YuanMessagePart, ToolResultPart, SubagentPart, DataAgentTaskEventPart } from '../../../types/parts';
import { isToolResultPart, isSubagentPart, isAgentTaskPart } from '../../../types/parts';
// 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { Spacing } from '../../../../../../styles/Spacing';
import { FontSize } from '../../../../../../styles/FontSize';
// 样式组件
import {
  ProcessHeaderToolbar,
  ProcessExpandButton,
  ProcessTitle,
} from './MessageProcessGroup.styles';
// 工具调用组折叠组件
import { ToolBlockGroup } from '../ToolBlockGroup';
// Part 提取工具
import { extractReasoningParts, extractToolCallParts } from '../../utils/messagePartLayouts';
// ProcessVisibilityContext — 控制思考/工具调用显隐
import { useProcessVisibility } from '../../../context/ProcessVisibilityContext';

/** MessageProcessGroup Props */
export interface MessageProcessGroupProps {
  /** Process parts — reasoning + tool-call + tool-result + subagent */
  entries: YuanMessagePart[];
  /** 是否正在流式输出 */
  isActive: boolean;
  /** 消息创建时间戳（用于计时） */
  messageCreatedAt?: number;
}

/** Process 折叠组容器 — 外层间距 */
const ProcessWrapper = styled.div`
  margin-bottom: ${Spacing.SM};
`;

/**
 * 从 Process entries 中提取子智能体数据
 * 包括独立 SubagentPart、DataAgentTaskEventPart 和 tool-result JSON 中解析的子智能体
 */
function extractSubagentBlocks(entries: YuanMessagePart[]): SubagentBlockProps[] {
  const blocks: SubagentBlockProps[] = [];
  for (const p of entries) {
    // 从 tool-result JSON 中解析子智能体
    if (isToolResultPart(p)) {
      const tr = p as ToolResultPart;
      const subagent = parseSubagentPart(tr.data.result);
      if (subagent) {
        blocks.push(subagent);
      }
    }
    // 独立 SubagentPart（旧格式 + 新格式 data-subagent）
    if (isSubagentPart(p)) {
      const sp = p as SubagentPart;
      blocks.push({
        agentId: sp.data.agentId,
        agentName: sp.data.agentName,
        task: sp.data.task,
        status: sp.data.status,
        error: sp.data.error,
        parts: sp.data.parts,
      });
    }
    // 独立 DataAgentTaskEventPart（新格式）
    if (isAgentTaskPart(p)) {
      const dp = p as DataAgentTaskEventPart;
      blocks.push({
        agentId: dp.data.agentId,
        agentName: dp.data.agentName,
        task: dp.data.task,
        status: dp.data.status === 'error' ? 'failed' : dp.data.status,
        error: dp.data.error,
        parts: dp.data.parts,
      });
    }
  }
  return blocks;
}

/** MessageProcessGroup 组件 */
export const MessageProcessGroup: React.FC<MessageProcessGroupProps> = ({
  entries,
  isActive,
  messageCreatedAt,
}) => {
  // 折叠/展开状态
  const [expanded, setExpanded] = useState(isActive);
  // ThoughtChain 节点展开状态
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  // 计时器（秒）
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  // 思考/工具调用显隐控制
  const { showThinking, showTools } = useProcessVisibility();

  // 提取 reasoning parts（仅用于 ThoughtChain 渲染）
  const reasoningParts = useMemo(
    () => extractReasoningParts(entries),
    [entries],
  );

  // 提取 tool-call parts（用于 ToolBlockGroup 独立折叠渲染）
  const toolCallParts = useMemo(
    () => extractToolCallParts(entries),
    [entries],
  );

  // 构建 ThoughtChain 节点 — 仅使用 reasoning parts
  const thoughtChainItems = useMemo(
    () => buildThoughtChainItemsFromParts(reasoningParts, isActive),
    [reasoningParts, isActive],
  );

  // 提取子智能体块
  const subagentBlocks = useMemo(
    () => extractSubagentBlocks(entries),
    [entries],
  );

  // 根据显隐控制判断各区域是否展示
  const shouldShowReasoning = showThinking && thoughtChainItems.length > 0;
  const shouldShowTools = showTools && toolCallParts.length > 0;
  const shouldShowSubagent = subagentBlocks.length > 0;

  // 是否有内容可展示
  const hasContent = shouldShowReasoning || shouldShowTools || shouldShowSubagent;

  // 判断是否全部展开
  const isAllExpanded = useMemo(() => {
    const collapsibleKeys = thoughtChainItems
      .filter((item) => item.collapsible !== false)
      .map((item) => item.key || '');
    return (
      collapsibleKeys.length > 0 &&
      collapsibleKeys.every((key) => expandedKeys.includes(key))
    );
  }, [thoughtChainItems, expandedKeys]);

  // 流式完成后自动折叠
  useEffect(() => {
    if (!isActive) {
      setExpanded(false);
    }
  }, [isActive]);

  // 流式中的计时器
  useEffect(() => {
    if (!isActive || !messageCreatedAt) return;
    // 计算初始已用时间
    const updateElapsed = () => {
      const elapsed = Math.floor((Date.now() - messageCreatedAt) / 1000);
      setElapsedSeconds(elapsed);
    };
    updateElapsed();
    // 每秒更新一次
    const timer = setInterval(updateElapsed, 1000);
    return () => clearInterval(timer);
  }, [isActive, messageCreatedAt]);

  // 处理折叠/展开
  const handleExpand = useCallback((exp: boolean) => {
    setExpanded(exp);
  }, []);

  // 处理 ThoughtChain 节点展开/收起
  const handleThoughtChainExpand = useCallback((keys: string[]) => {
    setExpandedKeys(keys);
  }, []);

  // 全部展开
  const handleExpandAll = useCallback(() => {
    const allKeys = thoughtChainItems
      .filter((item) => item.collapsible !== false)
      .map((item) => item.key || '');
    setExpandedKeys(allKeys);
  }, [thoughtChainItems]);

  // 全部收起
  const handleCollapseAll = useCallback(() => {
    setExpandedKeys([]);
  }, []);

  // 构建 Process 标题
  const processTitle = useMemo(() => {
    // 流式中显示动态标题 + 计时
    if (isActive) {
      const reasoningCount = showThinking ? thoughtChainItems.length : 0;
      const toolCount = showTools ? toolCallParts.length : 0;
      const parts: string[] = [];
      if (reasoningCount > 0) {
        parts.push(`${reasoningCount} 步思考`);
      }
      if (toolCount > 0) {
        parts.push(`${toolCount} 个工具`);
      }
      const stepStr = parts.length > 0 ? ` · ${parts.join(' · ')}` : '';
      const timeStr = elapsedSeconds > 0 ? ` · ${elapsedSeconds}s` : '';
      return `正在处理${stepStr}${timeStr}`;
    }
    // 完成后显示摘要
    const reasoningCount = showThinking ? thoughtChainItems.length : 0;
    const toolCount = showTools ? toolCallParts.length : 0;
    const parts: string[] = [];
    if (reasoningCount > 0) {
      parts.push(`${reasoningCount} 步思考`);
    }
    if (toolCount > 0) {
      parts.push(`${toolCount} 个工具`);
    }
    const stepStr = parts.length > 0 ? ` · 共 ${parts.join(' · ')}` : '';
    const timeStr = elapsedSeconds > 0 ? ` · ${elapsedSeconds}s` : '';
    return `已处理${stepStr}${timeStr}`;
  }, [isActive, thoughtChainItems.length, toolCallParts.length, elapsedSeconds, showThinking, showTools]);

  // 无内容时不渲染
  if (!hasContent) return null;

  return (
    <ProcessWrapper>
      <Think
        title={
          <ProcessTitle>
            <span>{processTitle}</span>
            {showThinking && thoughtChainItems.length > 1 && (
              <ProcessHeaderToolbar>
                <ProcessExpandButton
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isAllExpanded) {
                      handleCollapseAll();
                    } else {
                      handleExpandAll();
                    }
                  }}
                >
                  {isAllExpanded ? (
                    <>
                      <DownOutlined style={{ fontSize: 10 }} />
                      全部收起
                    </>
                  ) : (
                    <>
                      <RightOutlined style={{ fontSize: 10 }} />
                      全部展开
                    </>
                  )}
                </ProcessExpandButton>
              </ProcessHeaderToolbar>
            )}
          </ProcessTitle>
        }
        loading={isActive}
        blink={isActive}
        expanded={expanded}
        onExpand={handleExpand}
        styles={{
          root: {
            background: 'var(--background-secondary)',
            border: `1px solid var(--border-color)`,
            borderRadius: Radius.Large,
            padding: Spacing.MD,
            fontSize: FontSize.Small,
            color: 'var(--text-secondary)',
            maxWidth: '100%',
            overflow: 'auto',
          },
        }}
      >
        {/* 子智能体执行时间线 — 使用 AgentExecutionTimeline 替代旧 SubagentBlock */}
        {subagentBlocks.length > 0 && (
          <AgentExecutionTimeline agents={subagentBlocks} />
        )}

        {/* ToolBlockGroup — 工具调用组独立折叠 */}
        {showTools && toolCallParts.length > 0 && (
          <ToolBlockGroup
            parts={entries}
            isActive={isActive}
            messageCreatedAt={messageCreatedAt}
          />
        )}

        {/* ThoughtChain — 思维链渲染（仅 reasoning parts） */}
        {showThinking && thoughtChainItems.length > 0 && (
          <ThoughtChain
            items={thoughtChainItems}
            line="dashed"
            expandedKeys={expandedKeys}
            onExpand={handleThoughtChainExpand}
          />
        )}
      </Think>
    </ProcessWrapper>
  );
};