// info ToolBlockGroup — 工具调用组折叠组件
// info 嵌套在 MessageProcessGroup 内部，提供独立折叠
// info 支持流式状态（active）和完成状态（completed）
// info 使用 useStableHeaderCandidate 稳定标题切换，避免频繁闪烁

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Collapse } from 'antd';
import { ToolOutlined, LoadingOutlined } from '@ant-design/icons';
import type { ToolCallPart, ToolResultPart, YuanMessagePart } from '../../../types/parts';
import { getMcpToolPresentation, getReadableToolActivity } from '../../utils/mcpSemanticUtils';
import { getToolActivity } from '../ToolRenderers/getToolActivity';
import { getToolIcon } from '../ToolRenderers/toolIconMap';
import { getToolRenderer } from '../ToolRenderers/toolRendererRegistry';
import type { ToolRendererProps } from '../ToolRenderers/ToolRenderer.types';
import {
  LoadingDots,
  StyledCollapsePanel,
  ToolGroupContainer,
  ToolGroupContent,
  ToolGroupElapsed,
  ToolGroupHeader,
  ToolGroupHeaderContent,
  ToolGroupIcon,
  ToolGroupSeparator,
  ToolGroupTitle,
  ToolItemWrapper,
} from './ToolBlockGroup.styles';

// ============ 类型定义 ============

/** ToolBlockGroup Props */
export interface ToolBlockGroupProps {
  /** 工具调用类 parts（tool-call / tool-result） */
  parts: YuanMessagePart[];
  /** 是否正在流式输出 */
  isActive: boolean;
  /** 消息创建时间戳（用于计时） */
  messageCreatedAt?: number;
}

/** 标题候选类型 */
type HeaderCandidateKind = 'summary' | 'activity' | 'tool';

/** 标题候选 */
interface HeaderCandidate {
  /** 唯一标识键 */
  key: string;
  /** 候选类型 */
  kind: HeaderCandidateKind;
  /** 显示标签 */
  label: React.ReactNode;
  /** 工具调用 part（tool 类型时有效） */
  toolCall?: ToolCallPart;
  /** 工具状态（tool 类型时有效） */
  status?: string;
}

// 标题稳定最小持续时间（毫秒）
const LIVE_HEADER_MIN_DURATION_MS = 1200;

// ============ useStableHeaderCandidate Hook ============

/**
 * 标题稳定 hook — 避免流式状态下标题频繁闪烁
 * 在流式过程中，新标题切换至少等待 LIVE_HEADER_MIN_DURATION_MS 毫秒
 * 错误状态和等待状态跳过稳定直接切换
 * @param nextCandidate - 下一个标题候选
 * @param isLiveProgress - 是否正在流式进度中
 * @returns 稳定后的标题候选
 */
function useStableHeaderCandidate(
  nextCandidate: HeaderCandidate,
  isLiveProgress: boolean | undefined,
): HeaderCandidate {
  const [displayCandidate, setDisplayCandidate] = useState<HeaderCandidate>(nextCandidate);
  const displayCandidateRef = useRef<HeaderCandidate>(nextCandidate);
  const lastChangeAtRef = useRef<number>(Date.now());
  const pendingCandidateRef = useRef<HeaderCandidate | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // 清除待处理的定时器
    const clearPendingTimer = () => {
      if (timerRef.current === null) return;
      clearTimeout(timerRef.current);
      timerRef.current = null;
    };

    // 提交候选标题
    const commitCandidate = (candidate: HeaderCandidate) => {
      displayCandidateRef.current = candidate;
      lastChangeAtRef.current = Date.now();
      setDisplayCandidate(candidate);
    };

    // 如果 key 相同，直接更新
    if (displayCandidateRef.current.key === nextCandidate.key) {
      clearPendingTimer();
      pendingCandidateRef.current = null;
      displayCandidateRef.current = nextCandidate;
      return clearPendingTimer;
    }

    // 非流式状态或需要跳过稳定时，直接切换
    if (!isLiveProgress) {
      clearPendingTimer();
      pendingCandidateRef.current = null;
      commitCandidate(nextCandidate);
      return clearPendingTimer;
    }

    // 流式状态下，等待最小持续时间后再切换
    pendingCandidateRef.current = nextCandidate;
    const elapsedMs = Date.now() - lastChangeAtRef.current;
    const remainingMs = Math.max(0, LIVE_HEADER_MIN_DURATION_MS - elapsedMs);

    clearPendingTimer();
    timerRef.current = setTimeout(() => {
      const pending = pendingCandidateRef.current;
      if (pending === null) return;
      pendingCandidateRef.current = null;
      timerRef.current = null;
      commitCandidate(pending);
    }, remainingMs);

    return clearPendingTimer;
  }, [isLiveProgress, nextCandidate]);

  // 非流式状态直接返回最新候选
  if (!isLiveProgress) {
    return nextCandidate;
  }

  // 如果 key 相同，返回最新候选
  if (displayCandidateRef.current.key === nextCandidate.key) {
    return nextCandidate;
  }

  return displayCandidate;
}

// ============ 子组件 ============

/**
 * 判断工具调用是否已完成
 * @param status - 工具状态
 * @returns 是否已完成
 */
function isToolGroupItemCompleted(status: string | undefined): boolean {
  return status === 'done' || status === 'error' || status === 'cancelled' || status === 'success';
}

/**
 * 判断工具调用是否已完成（有对应的 tool-result）
 * @param part - 工具调用 part
 * @param toolResultMap - toolCallId -> tool-result 的映射
 * @returns 是否已完成
 */
function hasToolResult(
  part: ToolCallPart,
  toolResultMap: Map<string, ToolResultPart>,
): boolean {
  return toolResultMap.has(part.toolCallId);
}

/**
 * 获取工具状态文本
 * @param part - 工具 part
 * @param toolResultMap - toolCallId -> tool-result 的映射
 * @param isStreaming - 是否流式中
 * @returns 状态文本
 */
function getToolPartStatus(
  part: ToolCallPart,
  toolResultMap: Map<string, ToolResultPart>,
  isStreaming: boolean,
): string {
  if (hasToolResult(part, toolResultMap)) {
    const result = toolResultMap.get(part.toolCallId);
    return result?.isError ? 'error' : 'success';
  }
  return isStreaming ? 'pending' : 'success';
}

/**
 * DynamicToolBlockGroupHeaderContent — 动态标题内容组件
 * 根据工具列表状态计算当前应显示的标题候选
 * 使用 useStableHeaderCandidate 稳定标题切换
 */
interface DynamicToolBlockGroupHeaderContentProps {
  /** 工具调用 parts */
  toolCallParts: ToolCallPart[];
  /** toolCallId -> tool-result 的映射 */
  toolResultMap: Map<string, ToolResultPair>;
  /** 是否流式进度中 */
  isLiveProgress: boolean;
  /** 计时器文本 */
  elapsedText?: string;
  /** 是否优先显示摘要 */
  preferSummary?: boolean;
  /** 工具图标 */
  icon?: React.ReactNode;
}

/**
 * 计算下一个标题候选
 * 优先级：waiting > running > latest > summary
 */
function computeNextCandidate(
  toolCallParts: ToolCallPart[],
  toolResultMap: Map<string, ToolResultPair>,
  isLiveProgress: boolean,
  preferSummary: boolean | undefined,
): HeaderCandidate {
  // 所有工具已完成
  const allCompleted = toolCallParts.every((part) => isToolGroupItemCompleted(
    getToolPartStatus(part, toolResultMap as unknown as Map<string, ToolResultPart>, isLiveProgress),
  ));

  // 优先显示摘要
  if (preferSummary) {
    return {
      key: `summary:${toolCallParts.length}`,
      kind: 'summary',
      label: `工具调用（${toolCallParts.length} 个）`,
    };
  }

  // 全部完成时显示摘要
  if (allCompleted) {
    return {
      key: `summary:${toolCallParts.length}`,
      kind: 'summary',
      label: `工具调用（${toolCallParts.length} 个）`,
    };
  }

  // 查找正在运行的工具（流式中无结果）
  const runningParts = toolCallParts.filter((part) => {
    const status = getToolPartStatus(part, toolResultMap as unknown as Map<string, ToolResultPart>, isLiveProgress);
    return status === 'pending';
  });

  // 显示最后一个正在运行的工具
  const lastRunningPart = runningParts[runningParts.length - 1];
  if (lastRunningPart) {
    const activity = getToolActivity(lastRunningPart.toolName, lastRunningPart.args);
    return {
      key: `${lastRunningPart.toolCallId}:pending`,
      kind: 'tool',
      label: activity,
      toolCall: lastRunningPart,
      status: 'pending',
    };
  }

  // 显示最后一个工具
  const lastPart = toolCallParts[toolCallParts.length - 1];
  if (lastPart) {
    const activity = getToolActivity(lastPart.toolName, lastPart.args);
    const status = getToolPartStatus(lastPart, toolResultMap as unknown as Map<string, ToolResultPart>, isLiveProgress);
    return {
      key: `${lastPart.toolCallId}:${status}`,
      kind: 'tool',
      label: activity,
      toolCall: lastPart,
      status,
    };
  }

  // 回退到摘要
  return {
    key: `summary:${toolCallParts.length}`,
    kind: 'summary',
    label: `工具调用（${toolCallParts.length} 个）`,
  };
}

// 工具结果对 — 用于渲染 tool-call + tool-result 配对
interface ToolResultPair {
  result: ToolResultPart;
}

const DynamicToolBlockGroupHeaderContent = React.memo<DynamicToolBlockGroupHeaderContentProps>(
  ({
    toolCallParts,
    toolResultMap,
    isLiveProgress,
    elapsedText,
    preferSummary,
    icon,
  }) => {
    // 计算下一个标题候选
    const nextCandidate = useMemo<HeaderCandidate>(
      () => computeNextCandidate(toolCallParts, toolResultMap, isLiveProgress, preferSummary),
      [toolCallParts, toolResultMap, isLiveProgress, preferSummary],
    );

    // 稳定标题
    const displayCandidate = useStableHeaderCandidate(nextCandidate, isLiveProgress);

    // 渲染标题内容
    const renderToolInfo = useCallback((label: React.ReactNode, candidateIcon?: React.ReactNode) => {
      return (
        <ToolGroupHeader>
          <ToolGroupIcon>
            {candidateIcon || icon || <ToolOutlined />}
          </ToolGroupIcon>
          <ToolGroupHeaderContent>
            <ToolGroupTitle>{label}</ToolGroupTitle>
            {isLiveProgress && (
              <LoadingDots>
                <LoadingOutlined style={{ fontSize: 10, color: 'var(--text-tertiary)' }} />
              </LoadingDots>
            )}
          </ToolGroupHeaderContent>
          {elapsedText && (
            <>
              <ToolGroupSeparator>·</ToolGroupSeparator>
              <ToolGroupElapsed>{elapsedText}</ToolGroupElapsed>
            </>
          )}
        </ToolGroupHeader>
      );
    }, [icon, isLiveProgress, elapsedText]);

    // 根据候选类型渲染
    if (displayCandidate.kind === 'summary') {
      return renderToolInfo(displayCandidate.label);
    }

    if (displayCandidate.kind === 'activity') {
      return renderToolInfo(displayCandidate.label);
    }

    // tool 类型：显示工具活动描述
    if (displayCandidate.toolCall) {
      const mcpPresentation = getMcpToolPresentation(
        displayCandidate.toolCall.toolName,
        displayCandidate.toolCall.args,
      );
      const mcpIcon = mcpPresentation?.icon;
      const activityLabel = getReadableToolActivity(
        displayCandidate.toolCall.toolName,
        displayCandidate.toolCall.args,
        isLiveProgress,
      );
      return renderToolInfo(activityLabel, mcpIcon);
    }

    return renderToolInfo(displayCandidate.label);
  },
);

DynamicToolBlockGroupHeaderContent.displayName = 'DynamicToolBlockGroupHeaderContent';

/**
 * ToolBlockGroupHeaderContent — 静态标题内容组件
 * 适用于已完成状态的工具组
 */
interface ToolBlockGroupHeaderContentProps {
  /** 工具调用 parts */
  toolCallParts: ToolCallPart[];
  /** toolCallId -> tool-result 的映射 */
  toolResultMap: Map<string, ToolResultPair>;
  /** 是否流式进度中 */
  isLiveProgress: boolean;
  /** 计时器文本 */
  elapsedText?: string;
  /** 是否优先显示摘要 */
  preferSummary?: boolean;
  /** 是否显示最新工具 */
  showLatestWhenComplete?: boolean;
  /** 工具图标 */
  icon?: React.ReactNode;
}

const ToolBlockGroupHeaderContent = React.memo<ToolBlockGroupHeaderContentProps>(
  ({
    toolCallParts,
    toolResultMap,
    isLiveProgress,
    elapsedText,
    preferSummary,
    showLatestWhenComplete,
    icon,
  }) => {
    // 所有工具已完成
    const allCompleted = toolCallParts.every((part) => isToolGroupItemCompleted(
      getToolPartStatus(part, toolResultMap as unknown as Map<string, ToolResultPart>, isLiveProgress),
    ));

    // 优先显示摘要或全部完成时显示摘要
    if (preferSummary || (allCompleted && !showLatestWhenComplete)) {
      const lastPart = toolCallParts[toolCallParts.length - 1];
      const mcpPresentation = lastPart ? getMcpToolPresentation(lastPart.toolName, lastPart.args) : undefined;
      const displayIcon = mcpPresentation?.icon || icon || <ToolOutlined />;

      return (
        <ToolGroupHeader>
          <ToolGroupIcon>{displayIcon}</ToolGroupIcon>
          <ToolGroupHeaderContent>
            <ToolGroupTitle>工具调用（{toolCallParts.length} 个）</ToolGroupTitle>
          </ToolGroupHeaderContent>
          {elapsedText && (
            <>
              <ToolGroupSeparator>·</ToolGroupSeparator>
              <ToolGroupElapsed>{elapsedText}</ToolGroupElapsed>
            </>
          )}
        </ToolGroupHeader>
      );
    }

    // 动态标题
    return (
      <DynamicToolBlockGroupHeaderContent
        toolCallParts={toolCallParts}
        toolResultMap={toolResultMap}
        isLiveProgress={isLiveProgress}
        elapsedText={elapsedText}
        preferSummary={preferSummary}
        icon={icon}
      />
    );
  },
);

ToolBlockGroupHeaderContent.displayName = 'ToolBlockGroupHeaderContent';

/**
 * ToolBlockGroupContent — 工具列表内容区域
 * 使用现有工具渲染器渲染每个工具调用
 */
interface ToolBlockGroupContentProps {
  /** 工具调用 parts */
  toolCallParts: ToolCallPart[];
  /** toolCallId -> tool-result 的映射 */
  toolResultMap: Map<string, ToolResultPair>;
  /** 是否正在流式输出 */
  isStreaming: boolean;
}

const ToolBlockGroupContent = React.memo<ToolBlockGroupContentProps>(
  ({ toolCallParts, toolResultMap, isStreaming }) => {
    return (
      <ToolGroupContent>
        {toolCallParts.map((part, idx) => {
          const isLast = idx === toolCallParts.length - 1;
          const matchingResult = toolResultMap.get(part.toolCallId)?.result;
          const renderer = getToolRenderer(part.toolName);

          return (
            <ToolItemWrapper key={part.id || `${part.toolCallId}-${idx}`}>
              {renderer
                ? React.createElement(renderer, {
                    toolCall: part,
                    toolResult: matchingResult,
                    isStreaming: isLast && isStreaming,
                  } as ToolRendererProps)
                : (
                  <ToolGroupHeader>
                    <ToolGroupIcon>
                      {getToolIcon(part.toolName)}
                    </ToolGroupIcon>
                    <ToolGroupHeaderContent>
                      <ToolGroupTitle>
                        {getToolActivity(part.toolName, part.args)}
                      </ToolGroupTitle>
                    </ToolGroupHeaderContent>
                  </ToolGroupHeader>
                )}
            </ToolItemWrapper>
          );
        })}
      </ToolGroupContent>
    );
  },
);

ToolBlockGroupContent.displayName = 'ToolBlockGroupContent';

// ============ 主组件 ============

/**
 * ToolBlockGroup — 工具调用组折叠组件
 * 使用 antd Collapse 实现独立折叠
 * 支持流式态（active）和完成态（completed）
 */
export const ToolBlockGroup: React.FC<ToolBlockGroupProps> = ({
  parts,
  isActive,
  messageCreatedAt,
}) => {
  // 折叠/展开状态 — 默认收起
  const [isExpanded, setIsExpanded] = useState(false);
  // 计时器（秒）
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // 提取 tool-call parts
  const toolCallParts = useMemo<ToolCallPart[]>(
    () => parts.filter((p): p is ToolCallPart => p.type === 'tool-call'),
    [parts],
  );

  // 构建 toolCallId -> tool-result 映射
  const toolResultMap = useMemo<Map<string, ToolResultPair>>(() => {
    const map = new Map<string, ToolResultPair>();
    for (const part of parts) {
      if (part.type === 'tool-result') {
        const tr = part as ToolResultPart;
        map.set(tr.toolCallId, { result: tr });
      }
    }
    return map;
  }, [parts]);

  // 流式中的计时器
  useEffect(() => {
    if (!isActive || !messageCreatedAt) return;

    const updateElapsed = () => {
      const elapsed = Math.floor((Date.now() - messageCreatedAt) / 1000);
      setElapsedSeconds(elapsed);
    };

    updateElapsed();
    const timer = setInterval(updateElapsed, 1000);
    return () => clearInterval(timer);
  }, [isActive, messageCreatedAt]);

  // 无工具调用时返回 null
  if (toolCallParts.length === 0) return null;

  // 计时器文本
  const elapsedText = isActive && elapsedSeconds > 0 ? `${elapsedSeconds}s` : undefined;

  // 流式进度中
  const isLiveProgress = isActive;

  // 渲染标题
  const headerContent = (
    <ToolBlockGroupHeaderContent
      toolCallParts={toolCallParts}
      toolResultMap={toolResultMap}
      isLiveProgress={isLiveProgress}
      elapsedText={elapsedText}
      preferSummary={!isActive}
      showLatestWhenComplete={isActive}
    />
  );

  return (
    <ToolGroupContainer>
      <StyledCollapsePanel>
        <Collapse
          ghost
          expandIconPosition="start"
          activeKey={isExpanded ? ['tools'] : []}
          onChange={(keys) => {
            setIsExpanded(keys.length > 0);
          }}
          items={[
            {
              key: 'tools',
              label: headerContent,
              children: (
                <ToolBlockGroupContent
                  toolCallParts={toolCallParts}
                  toolResultMap={toolResultMap}
                  isStreaming={isActive}
                />
              ),
            },
          ]}
        />
      </StyledCollapsePanel>
    </ToolGroupContainer>
  );
};