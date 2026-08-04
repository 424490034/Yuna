/**
 * Chat 聊天页面
 * 使用 styled-components 和 antd Design Token
 * 集成执行图功能
 */
import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import {
  DownOutlined,
  ExclamationCircleOutlined,
  LoadingOutlined,
  StarFilled,
} from '@ant-design/icons';
import { useChatStore, type RawMessage } from '../../stores/chat';
import { useGatewayStore } from '../../stores/gateway';
import { useAgentsStore } from '../../stores/agents';
import { useSettingsStore } from '../../stores/settings';
import { useAgentList } from '../../apis/agent';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { ChatMessage } from './ChatMessage';
import { ChatInput } from './ChatInput';
import { ChatToolbar } from './ChatToolbar';
import { ExecutionGraphCard } from './ExecutionGraphCard';
import { GeneratedFilesPanel } from '../../components/file-preview/GeneratedFilesPanel';
import { ArtifactPanel } from '../../components/file-preview/ArtifactPanel';
import { extractGeneratedFiles } from '../../lib/generated-files';
import { getBaseline, buildBaselineRunKey } from '../../stores/chat/baseline-cache';
import { hasDeliveredImageGenerationResult, isImageGenerationPending } from './image-generation-status';
import {
  extractImages,
  extractText,
  extractThinking,
  extractToolUse,
  stripProcessMessagePrefix,
} from './message-utils';
import {
  deriveTaskSteps,
  findReplyMessageIndex,
  parseSubagentCompletionInfo,
  type TaskStep,
} from './task-visualization';
import { useStickToBottomInstant } from '../../hooks/use-stick-to-bottom-instant';
import { useMinLoading } from '../../hooks/use-min-loading';
import { ChatContainer,
  ChatLayoutRow,
  MessagesContainer,
  MessagesContent,
  WelcomeContainer,
  WelcomeTitle,
  QuickActionsContainer,
  QuickActionButton,
  MessageRow,
  AvatarContainer,
  MessageBubble,
  TypingDotsContainer,
  TypingDot,
  ActivityContent,
  ErrorBar,
  ErrorContent,
  ErrorText,
  CloseButton,
  LoadingOverlay,
  LoadingBox,
  TruncationNotice,
  HistoryLoadMoreContainer,
  HistoryLoadMoreButton,
  ScrollToBottomButton,
  ScreenReaderOnly,
} from './styles';
import { resolveEffectiveWorkspace, getWorkspaceDisplayLabel } from '../../lib/workspace-context';
import { ensureAcpChatSubscriptions, useAcpChatSessionStore } from '../../stores/acp-chat-session';
import { AcpTimeline } from './AcpTimeline';
import { AcpErrorBanner } from './AcpErrorBanner';
import { WorkspaceUnavailableBanner } from './WorkspaceUnavailableBanner';
import { hostApi } from '../../lib/host-api';
import type { AcpTurnTiming } from '../../lib/acp/turn-timings';
import { useWorkspaceAvailability } from '../../hooks/use-workspace-availability';
import { invokeIpc } from '../../lib/api-client';
import { projectOpenClawFileActivities } from '../../lib/acp/openclaw-file-activities';
import type { AcpFileActivityProjection } from '../../lib/acp/openclaw-file-activities';

/* 消息渲染上限 */
const CHAT_RENDER_LIMIT = 1000;

/* 执行图步骤缓存条目 */
type GraphStepCacheEntry = {
  steps: ReturnType<typeof deriveTaskSteps>;
  agentLabel: string;
  sessionLabel: string;
  segmentEnd: number;
  replyIndex: number | null;
  triggerIndex: number;
};

/* 问题目录项 */
export type QuestionDirectoryItem = {
  key: string;
  index: number;
  title: string;
};

/* 用户运行卡片 */
type UserRunCard = {
  triggerIndex: number;
  replyIndex: number | null;
  active: boolean;
  agentLabel: string;
  sessionLabel: string;
  segmentEnd: number;
  steps: TaskStep[];
  messageStepTexts: string[];
  streamingReplyText: string | null;
};

/** 获取主要消息步骤文本 */
function getPrimaryMessageStepTexts(steps: TaskStep[]): string[] {
  return steps
    .filter(
      (step) =>
        step.kind === 'message' &&
        step.parentId === 'agent-run' &&
        !!step.detail,
    )
    .map((step) => step.detail!);
}

/** 生成问题目录标题 */
function buildQuestionDirectoryTitle(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '未命名问题';
  return normalized.length > 48 ? `${normalized.slice(0, 48)}…` : normalized;
}

/* 执行图步骤缓存存储上限 */
const GRAPH_CACHE_MAX_SESSIONS = 50;

/* 执行图步骤缓存存储（React 状态外，LRU-style 淘汰） */
const graphStepCacheStore = new Map<
  string,
  Record<string, GraphStepCacheEntry>
>();

/* 缓存淘汰：超过上限时删除最旧的条目 */
function evictOldestGraphCacheEntry(): void {
  if (graphStepCacheStore.size > GRAPH_CACHE_MAX_SESSIONS) {
    const oldestKey = graphStepCacheStore.keys().next().value;
    if (oldestKey !== undefined) {
      graphStepCacheStore.delete(oldestKey);
    }
  }
}

/* 图片生成 pending 本地起点缓存 */
const imageGenerationPendingStartStore = new Map<string, number>();

/* 主聊天组件 */
export function Chat() {
  ensureAcpChatSubscriptions();

  const gatewayStatus = useGatewayStore((s) => s.status);
  const isGatewayRunning = gatewayStatus.state === 'running';

  const messages = useChatStore((s) => s.messages);
  const currentSessionKey = useChatStore((s) => s.currentSessionKey);
  const currentAgentId = useChatStore((s) => s.currentAgentId);
  const sessionLabels = useChatStore((s) => s.sessionLabels);
  const loading = useChatStore((s) => s.loading);
  const loadingMoreHistory = useChatStore((s) => s.loadingMoreHistory);
  const hasMoreHistory = useChatStore((s) => s.hasMoreHistory);
  const loadMoreHistory = useChatStore((s) => s.loadMoreHistory);
  const sending = useChatStore((s) => s.sending);
  const activeRunId = useChatStore((s) => s.activeRunId);
  const error = useChatStore((s) => s.error);
  const runError = useChatStore((s) => s.runError);
  const showThinking = useChatStore((s) => s.showThinking);
  const showTools = useChatStore((s) => s.showTools);
  const streamingMessage = useChatStore((s) => s.streamingMessage);
  const streamingTools = useChatStore((s) => s.streamingTools);
  const pendingFinal = useChatStore((s) => s.pendingFinal);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const abortRun = useChatStore((s) => s.abortRun);
  const clearError = useChatStore((s) => s.clearError);
  const dismissRunError = useChatStore((s) => s.dismissRunError);
  const setAgentsSnapshot = useAgentsStore((s) => s.setAgentsSnapshot);
  const setLoading = useAgentsStore((s) => s.setLoading);
  const setError = useAgentsStore((s) => s.setError);
  const cleanupEmptySession = useChatStore((s) => s.cleanupEmptySession);
  const sessions = useChatStore((s) => s.sessions);
  const agents = useAgentsStore((s) => s.agents);
  const workspaceLabels = useSettingsStore((s) => s.workspaceLabels);
  const chatWorkspacePath = useSettingsStore((s) => s.chatWorkspacePath);
  const setChatWorkspacePath = useSettingsStore((s) => s.setChatWorkspacePath);
  const recentWorkspacePaths = useSettingsStore((s) => s.recentWorkspacePaths ?? []);

  /* 挂载时从最近工作区恢复聊天工作区路径 */
  useEffect(() => {
    const { chatWorkspacePath: currentPath, recentWorkspacePaths: recentPaths } =
      useSettingsStore.getState();
    if (currentPath === undefined && recentPaths.length > 0) {
      setChatWorkspacePath(recentPaths[0]);
    }
  }, [setChatWorkspacePath]);

  /* ACP 状态 */
  const acpTimeline = useAcpChatSessionStore((s) => s.timeline);
  const acpLoading = useAcpChatSessionStore((s) => s.loading);
  const acpSending = useAcpChatSessionStore((s) => s.sending);
  const acpCancelling = useAcpChatSessionStore((s) => s.cancelling);
  const acpError = useAcpChatSessionStore((s) => s.error);
  const acpActiveSessionKey = useAcpChatSessionStore((s) => s.activeSessionKey);
  const acpGeneration = useAcpChatSessionStore((s) => s.generation);
  const sendAcpPrompt = useAcpChatSessionStore((s) => s.sendPrompt);
  const cancelAcp = useAcpChatSessionStore((s) => s.cancel);
  const clearAcpError = useAcpChatSessionStore((s) => s.clearError);
  const respondAcpPermission = useAcpChatSessionStore((s) => s.respondPermission);
  const acpWorkspaceRoot = useAcpChatSessionStore((s) => s.workspaceRoot);
  const acpCwd = useAcpChatSessionStore((s) => s.cwd);

  /* 判断当前是否为 ACP 会话 */
  const isAcpSession = acpActiveSessionKey === currentSessionKey && acpTimeline.sessionId === currentSessionKey;

  /* 工作区解析 */
  const currentSession = useMemo(
    () => (sessions ?? []).find((s) => s.key === currentSessionKey) ?? null,
    [currentSessionKey, sessions],
  );
  const effectiveWorkspace = useMemo(
    () => resolveEffectiveWorkspace({ session: currentSession, globalWorkspace: chatWorkspacePath }),
    [chatWorkspacePath, currentSession],
  );
  const cwd = effectiveWorkspace.cwd;
  /* 汇总所有工作区路径（最近路径 + 全局路径 + 会话路径），去重后用于标签解析 */
  const allWorkspacePaths = useMemo(() => {
    const seen = new Set<string>();
    const paths: string[] = [];
    const candidatePaths = [
      ...recentWorkspacePaths,
      chatWorkspacePath,
      ...(sessions ?? []).map((session) => session.workspacePath).filter((path): path is string => !!path),
    ];
    for (const path of candidatePaths) {
      if (!path || seen.has(path)) continue;
      seen.add(path);
      paths.push(path);
    }
    return paths;
  }, [chatWorkspacePath, recentWorkspacePaths, sessions]);
  const workspaceLabel = getWorkspaceDisplayLabel(cwd, '默认工作区', workspaceLabels, allWorkspacePaths);

  /* 工作区可用性检查 */
  const workspaceAvailability = useWorkspaceAvailability(
    useMemo(() => (cwd ? [cwd] : []), [cwd]),
  );
  const workspaceUnavailable = cwd ? workspaceAvailability[cwd] === 'unavailable' : false;

  /* 选择替换工作区 */
  const chooseReplacementWorkspace = useCallback(async () => {
    try {
      const result = (await invokeIpc('dialog:open', {
        title: '选择工作区目录',
        buttonLabel: '选择',
        properties: ['openDirectory', 'createDirectory'],
      })) as { canceled: boolean; filePaths?: string[] };
      const selected = result.filePaths?.[0]?.trim();
      if (!result.canceled && selected) {
        setChatWorkspacePath(selected);
      }
    } catch {
      console.error('选择工作区失败');
    }
  }, [setChatWorkspacePath]);

  /* 文件活动投影 */
  const fileActivity = useMemo<AcpFileActivityProjection | undefined>(() => {
    if (
      acpActiveSessionKey !== currentSessionKey
      || acpTimeline.sessionId !== currentSessionKey
      || !acpWorkspaceRoot
      || !acpCwd
    ) return undefined;
    return projectOpenClawFileActivities({
      timeline: acpTimeline,
      workspaceRoot: acpWorkspaceRoot,
      executionCwd: acpCwd,
    });
  }, [acpActiveSessionKey, acpTimeline, currentSessionKey, acpWorkspaceRoot, acpCwd]);

  /* 获取 Agent 列表数据 */
  const [
    {
      data: agentsListData,
      loading: agentsListLoading,
      error: agentsListError,
    },
  ] = useAgentList();

  /* Agent 列表数据同步到 store */
  useEffect(() => {
    setLoading(agentsListLoading);
  }, [agentsListLoading, setLoading]);

  /* 从错误对象中提取可读的错误消息 */
  const extractErrorMessage = useCallback((err: unknown): string => {
    if (err instanceof Error) return err.message;
    if (typeof err === 'object' && err !== null && 'message' in err) {
      return String((err as { message: unknown }).message);
    }
    return String(err);
  }, []);

  /* Agent 列表错误同步到 store */
  useEffect(() => {
    if (agentsListError) {
      setError(extractErrorMessage(agentsListError));
    }
  }, [agentsListError, setError, extractErrorMessage]);

  /* Agent 列表数据同步到 store */
  useEffect(() => {
    if (agentsListData && agentsListData.success !== false) {
      setAgentsSnapshot(agentsListData);
    }
  }, [agentsListData, setAgentsSnapshot]);

  /* 执行图展开状态覆盖 */
  const [graphExpandedOverrides, setGraphExpandedOverrides] = useState<
    Record<string, boolean>
  >({});
  const graphStepCache: Record<string, GraphStepCacheEntry> =
    graphStepCacheStore.get(currentSessionKey) ?? {};

  /* 流式消息时间戳 */
  const [streamingTimestamp, setStreamingTimestamp] = useState<number>(0);
  /* 图片生成 pending 重算 tick */
  const [imagePendingTick, setImagePendingTick] = useState(0);
  /* 轮次计时数据映射（assistant turn group ID → 计时信息） */
  const [turnTimings, setTurnTimings] = useState<Map<string, AcpTurnTiming>>(new Map());
  /* 轮次计时开始时间 */
  const [turnTimingStartMs, setTurnTimingStartMs] = useState(0);
  /* 回到底部按钮显示状态 */
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  /* 问题目录一次性滚动目标 */
  const [questionJumpTarget, setQuestionJumpTarget] = useState<number | null>(null);
  /* 问题目录渲染窗口锚点 */
  const [questionVisibleTarget, setQuestionVisibleTarget] = useState<number | null>(null);
  /* 问题目录跳转状态提示 */
  const [questionJumpAnnouncement, setQuestionJumpAnnouncement] = useState('');
  const messageRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const minLoading = useMinLoading(loading && messages.length > 0);
  const { contentRef, scrollRef, scrollToBottom, isNearBottom } = useStickToBottomInstant(currentSessionKey, sending);

  /* 组件卸载时清理空会话 */
  useEffect(() => {
    return () => {
      cleanupEmptySession();
    };
  }, [cleanupEmptySession]);

  /* 会话切换时恢复最新消息窗口 */
  useEffect(() => {
    setQuestionVisibleTarget(null);
    setQuestionJumpTarget(null);
  }, [currentSessionKey]);

  /* 滚动位置变化时更新回到底部按钮 */
  const handleMessagesScroll = useCallback(() => {
    const scrollElement = scrollRef.current;
    if (!scrollElement) return;
    const distanceFromBottom = scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight;
    setShowScrollToBottom(messages.length > 0 && distanceFromBottom > 120);
  }, [messages.length, scrollRef]);

  /* 回到底部时恢复最新消息窗口 */
  const handleResetQuestionWindow = useCallback(() => {
    setQuestionVisibleTarget(null);
    setQuestionJumpTarget(null);
    setQuestionJumpAnnouncement('');
  }, []);

  /* 点击后回到底部并继续保持流式贴底 */
  const handleScrollToBottom = useCallback(() => {
    handleResetQuestionWindow();
    void scrollToBottom({ animation: 'smooth', ignoreEscapes: true });
    setShowScrollToBottom(false);
  }, [handleResetQuestionWindow, scrollToBottom]);

  /* 加载更早历史 */
  const handleLoadMoreHistory = useCallback(() => {
    const scrollElement = scrollRef.current;
    const previousScrollHeight = scrollElement?.scrollHeight ?? 0;
    const previousScrollTop = scrollElement?.scrollTop ?? 0;
    void loadMoreHistory().then(() => {
      window.requestAnimationFrame(() => {
        if (!scrollElement) return;
        const nextScrollHeight = scrollElement.scrollHeight;
        scrollElement.scrollTop = previousScrollTop + nextScrollHeight - previousScrollHeight;
      });
    });
  }, [loadMoreHistory, scrollRef]);

  /* 跳转到指定问题消息 */
  const handleQuestionJump = useCallback((index: number) => {
    setQuestionVisibleTarget(index);
    setQuestionJumpTarget(index);
    setQuestionJumpAnnouncement(`正在跳转到第 ${index + 1} 条消息`);
  }, []);

  /* 处理问题目录跳转目标渲染 */
  const activeVisibleStart = useMemo(() => {
    if (questionVisibleTarget == null) {
      return Math.max(0, messages.length - CHAT_RENDER_LIMIT);
    }
    return Math.max(0, Math.min(questionVisibleTarget - 3, messages.length - CHAT_RENDER_LIMIT));
  }, [messages.length, questionVisibleTarget]);

  /* Session 切换或贴底状态变化后同步按钮显隐 */
  useEffect(() => {
    setShowScrollToBottom(messages.length > 0 && !isNearBottom);
    if (questionJumpTarget != null) {
      const scrollElement = scrollRef.current;
      const target = messageRefs.current[questionJumpTarget];
      if (scrollElement && target) {
        const targetRect = target.getBoundingClientRect();
        const containerRect = scrollElement.getBoundingClientRect();
        const nextScrollTop = scrollElement.scrollTop + targetRect.top - containerRect.top;
        scrollElement.scrollTo({
          top: Math.max(0, nextScrollTop),
          behavior: 'smooth',
        });
        target.focus({ preventScroll: true });
        setQuestionJumpAnnouncement(`已跳转到第 ${questionJumpTarget + 1} 条消息`);
        setQuestionJumpTarget(null);
      }
    }
  }, [messages.length, isNearBottom, currentSessionKey, questionJumpTarget, scrollRef]);

  /* 流式消息时间戳同步 */
  useEffect(() => {
    if (sending && streamingTimestamp === 0) {
      setStreamingTimestamp(Date.now() / 1000);
    } else if (!sending && streamingTimestamp !== 0) {
      setStreamingTimestamp(0);
    }
  }, [sending, streamingTimestamp]);

  /* 会话切换时获取轮次计时数据 */
  useEffect(() => {
    if (!currentSessionKey) return;
    setTurnTimings(new Map());
    setTurnTimingStartMs(0);
    hostApi.sessions.turnTimings({ sessionKey: currentSessionKey }).catch(() => {
      // 后端暂未实现，静默忽略
    });
  }, [currentSessionKey]);

  /* 监听 ACP 发送状态，管理实时轮次计时 */
  useEffect(() => {
    if (acpSending && turnTimingStartMs === 0) {
      setTurnTimingStartMs(Date.now());
    } else if (!acpSending && turnTimingStartMs !== 0) {
      const durationMs = Date.now() - turnTimingStartMs;
      setTurnTimingStartMs(0);
      // 更新最新助理轮次的计时（标记为已完成）
      setTurnTimings((prev) => {
        const next = new Map(prev);
        // 获取最新的 assistant turn group ID
        const lastAssistantTurnId = acpTimeline.itemOrder
          .map((id) => acpTimeline.itemsById[id])
          .filter((item) => item?.kind === 'message-segment' && item.role === 'assistant')
          .pop();
        if (lastAssistantTurnId) {
          const groupId = `assistant-turn:${lastAssistantTurnId.id}`;
          next.set(groupId, {
            source: 'live',
            status: 'complete',
            durationMs,
          });
        }
        return next;
      });
    }
  }, [acpSending, turnTimingStartMs, acpTimeline]);

  /* 实时轮次计时更新（运行中每秒刷新） */
  useEffect(() => {
    if (!acpSending || turnTimingStartMs === 0) return;
    const timer = window.setInterval(() => {
      const lastAssistantTurnId = acpTimeline.itemOrder
        .map((id) => acpTimeline.itemsById[id])
        .filter((item) => item?.kind === 'message-segment' && item.role === 'assistant')
        .pop();
      if (lastAssistantTurnId) {
        const groupId = `assistant-turn:${lastAssistantTurnId.id}`;
        setTurnTimings((prev) => {
          const next = new Map(prev);
          next.set(groupId, {
            source: 'live',
            status: 'running',
            startedAtMs: turnTimingStartMs,
          });
          return next;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [acpSending, turnTimingStartMs, acpTimeline]);

  const streamMsg =
    streamingMessage && typeof streamingMessage === 'object'
      ? (streamingMessage as unknown as {
          role?: string;
          content?: unknown;
          timestamp?: number;
        })
      : null;
  const streamText = streamMsg
    ? extractText(streamMsg)
    : typeof streamingMessage === 'string'
      ? streamingMessage
      : '';
  const hasStreamText = streamText.trim().length > 0;
  const streamThinking = streamMsg ? extractThinking(streamMsg) : null;
  const hasStreamThinking =
    showThinking && !!streamThinking && streamThinking.trim().length > 0;
  const streamTools = streamMsg ? extractToolUse(streamMsg) : [];
  const hasStreamTools = streamTools.length > 0;
  const streamImages = streamMsg ? extractImages(streamMsg) : [];
  // 流式附件图片（message 工具投递的 _attachedFiles，enrichWithToolResultFiles 注入）
  const hasStreamAttachedImages = ((streamMsg as RawMessage | null)?._attachedFiles ?? [])
    .some((file) => file.mimeType.startsWith('image/'));
  const hasStreamImages = streamImages.length > 0 || hasStreamAttachedImages;
  const hasStreamToolStatus = streamingTools.length > 0;
  const hasRunningStreamToolStatus = streamingTools.some(
    (tool) => tool.status === 'running',
  );
  const hasImageGenerateStreamToolStatus = streamingTools.some(
    (tool) => tool.name === 'image_generate',
  );
  const shouldRenderStreaming =
    sending &&
    (hasStreamText ||
      hasStreamThinking ||
      hasStreamTools ||
      hasStreamImages ||
      hasStreamToolStatus);
  const hasAnyStreamContent =
    hasStreamText ||
    hasStreamThinking ||
    hasStreamTools ||
    hasStreamImages ||
    hasStreamToolStatus;
  const hasHistoryCompletionBlockingStream = hasStreamText
    || hasStreamImages
    || hasRunningStreamToolStatus
    || streamTools.length > 0;

  const isEmpty = messages.length === 0 && !sending;

  /* 判断是否为真实用户消息（非工具结果包装） */
  const isRealUserMessage = useCallback((msg: RawMessage): boolean => {
    if (msg.role !== 'user') return false;
    const content = msg.content;
    if (!Array.isArray(content)) return true;
    const blocks = content as Array<{ type?: string }>;
    return blocks.length === 0 || !blocks.some((b) => b.type === 'tool_result');
  }, []);

  /* 子代理完成信息 */
  const subagentCompletionInfos = messages.map((message) =>
    parseSubagentCompletionInfo(message),
  );

  /* 构建下一个用户消息索引 */
  const nextUserMessageIndexes = new Array<number>(messages.length).fill(-1);
  let nextUserMessageIndex = -1;
  for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
    nextUserMessageIndexes[idx] = nextUserMessageIndex;
    if (isRealUserMessage(messages[idx]) && !subagentCompletionInfos[idx]) {
      nextUserMessageIndex = idx;
    }
  }

  /* 被折叠的叙述消息索引 */
  const foldedNarrationIndices = new Set<number>();

  /* 问题目录列表 */
  const questionDirectoryItems = useMemo<QuestionDirectoryItem[]>(() => {
    const items: QuestionDirectoryItem[] = [];
    messages.forEach((message, index) => {
      if (!isRealUserMessage(message) || subagentCompletionInfos[index]) return;
      const title = buildQuestionDirectoryTitle(extractText(message));
      const key = message.id || `${currentSessionKey}:question-${index}`;
      items.push({ key, index, title });
    });
    return items;
  }, [currentSessionKey, isRealUserMessage, messages, subagentCompletionInfos]);

  /* 构建用户运行卡片 */
  const userRunCards: UserRunCard[] = messages.flatMap((message, idx) => {
    if (!isRealUserMessage(message) || subagentCompletionInfos[idx]) return [];

    const runKey = message.id
      ? `msg-${message.id}`
      : `${currentSessionKey}:trigger-${idx}`;
    const nextUserIndex = nextUserMessageIndexes[idx];
    const segmentEnd = nextUserIndex === -1 ? messages.length : nextUserIndex;
    const segmentMessages = messages.slice(idx + 1, segmentEnd);

    const hasToolActivity = segmentMessages.some(
      (m) => m.role === 'assistant' && extractToolUse(m).length > 0,
    );
    const imagePendingKey = `${currentSessionKey}:image-generation:${runKey}`;
    const localImageGenerationStartedAt = imageGenerationPendingStartStore.get(imagePendingKey) ?? Date.now();
    const pendingImageGeneration = isImageGenerationPending(
      segmentMessages,
      nextUserIndex === -1 ? streamingTools : [],
      Date.now(),
      localImageGenerationStartedAt,
    );
    if (pendingImageGeneration) {
      imageGenerationPendingStartStore.set(imagePendingKey, localImageGenerationStartedAt);
      void imagePendingTick;
    } else {
      imageGenerationPendingStartStore.delete(imagePendingKey);
    }
    const hasFinalReply = segmentMessages.some((m) => {
      if (m.role !== 'assistant') return false;
      if (extractText(m).trim().length === 0) return false;
      const content = m.content;
      if (!Array.isArray(content)) return true;
      return !(content as Array<{ type?: string }>).some(
        (b) => b.type === 'tool_use' || b.type === 'toolCall',
      );
    });
    const isLatestRunSegment = nextUserIndex === -1;
    const imageGenerationSettledInHistory = isLatestRunSegment
      && hasDeliveredImageGenerationResult(segmentMessages)
      && !pendingImageGeneration;
    const imageGenerationSettledInStream = isLatestRunSegment
      && hasStreamImages
      && (hasImageGenerateStreamToolStatus || segmentMessages.some((m) =>
        m.role === 'assistant' && extractToolUse(m).some((tool) => tool.name === 'image_generate'),
      ));
    const imageGenerationSettled = imageGenerationSettledInHistory || imageGenerationSettledInStream;
    const runStillExecutingTools = hasToolActivity && !hasFinalReply;
    const streamBlocksHistoryCompletion = hasHistoryCompletionBlockingStream && !imageGenerationSettled;
    const finalReplyCanSettleRun = hasToolActivity || !sending || !hasRunningStreamToolStatus;
    const runCompletedInHistory = imageGenerationSettled || (hasFinalReply
      && !pendingImageGeneration
      && !streamBlocksHistoryCompletion
      && finalReplyCanSettleRun);
    const isLatestOpenRun = isLatestRunSegment
      && !runError
      && !runCompletedInHistory
      && (sending || pendingFinal || pendingImageGeneration || hasAnyStreamContent || (runStillExecutingTools && !!activeRunId));
    const replyIndexOffset = findReplyMessageIndex(
      segmentMessages,
      isLatestOpenRun,
    );
    const replyIndex =
      replyIndexOffset === -1 ? null : idx + 1 + replyIndexOffset;

    const buildSteps = (
      omitLastStreamingMessageSegment: boolean,
    ): TaskStep[] => {
      return deriveTaskSteps({
        messages: segmentMessages,
        streamingMessage: isLatestOpenRun ? streamingMessage : null,
        streamingTools: isLatestOpenRun ? streamingTools : [],
        omitLastStreamingMessageSegment: isLatestOpenRun
          ? omitLastStreamingMessageSegment
          : false,
      });
    };

    const allToolsCompleted =
      streamingTools.length > 0 && !hasRunningStreamToolStatus;
    const hasCompletedToolPhase = segmentMessages.some(
      (msg) => msg.role === 'assistant' && extractToolUse(msg).length > 0,
    );
    const rawStreamingReplyCandidate =
      isLatestOpenRun &&
      (pendingFinal || allToolsCompleted || hasCompletedToolPhase) &&
      (hasStreamText || hasStreamImages) &&
      streamTools.length === 0 &&
      !hasRunningStreamToolStatus;

    let steps = buildSteps(rawStreamingReplyCandidate);
    let streamingReplyText: string | null = null;
    if (rawStreamingReplyCandidate) {
      const trimmedReplyText = stripProcessMessagePrefix(
        streamText,
        getPrimaryMessageStepTexts(steps),
      );
      const hasReplyText = trimmedReplyText.trim().length > 0;
      if (hasReplyText || hasStreamImages) {
        streamingReplyText = trimmedReplyText;
      } else {
        steps = buildSteps(false);
      }
    }

    const segmentAgentId = currentAgentId;
    const segmentAgentLabel =
      agents.find((agent) => agent.id === segmentAgentId)?.name ||
      segmentAgentId;
    const segmentSessionLabel =
      sessionLabels[currentSessionKey] || currentSessionKey;

    if (steps.length === 0) {
      if (isLatestOpenRun && streamingReplyText == null) {
        return [
          {
            triggerIndex: idx,
            replyIndex,
            active: true,
            agentLabel: segmentAgentLabel,
            sessionLabel: segmentSessionLabel,
            segmentEnd:
              nextUserIndex === -1 ? messages.length - 1 : nextUserIndex - 1,
            steps: [],
            messageStepTexts: [],
            streamingReplyText: null,
          },
        ];
      }
      const cached = graphStepCache[runKey];
      if (!cached) return [];
      const cleanedSteps = cached.steps.filter(
        (s) => !(s.kind === 'message' && s.id.startsWith('stream-message')),
      );
      return [
        {
          triggerIndex: idx,
          replyIndex: cached.replyIndex,
          active: false,
          agentLabel: cached.agentLabel,
          sessionLabel: cached.sessionLabel,
          segmentEnd:
            nextUserIndex === -1 ? messages.length - 1 : nextUserIndex - 1,
          steps: cleanedSteps,
          messageStepTexts: getPrimaryMessageStepTexts(cleanedSteps),
          streamingReplyText: null,
        },
      ];
    }

    /* 标记应折叠到执行图中的中间助手消息 */
    const segmentReplyOffset = findReplyMessageIndex(
      segmentMessages,
      isLatestOpenRun,
    );
    for (let offset = 0; offset < segmentMessages.length; offset += 1) {
      if (offset === segmentReplyOffset) continue;
      const candidate = segmentMessages[offset];
      if (!candidate || candidate.role !== 'assistant') continue;
      const hasNarrationText = extractText(candidate).trim().length > 0;
      const hasThinkingContent = !!extractThinking(candidate);
      if (!hasNarrationText && !hasThinkingContent) continue;
      foldedNarrationIndices.add(idx + 1 + offset);
    }

    const cardActive = isLatestOpenRun;

    return [
      {
        triggerIndex: idx,
        replyIndex,
        active: cardActive,
        agentLabel: segmentAgentLabel,
        sessionLabel: segmentSessionLabel,
        segmentEnd:
          nextUserIndex === -1 ? messages.length - 1 : nextUserIndex - 1,
        steps,
        messageStepTexts: getPrimaryMessageStepTexts(steps),
        streamingReplyText,
      },
    ];
  });

  const hasActiveExecutionGraph = userRunCards.some((card) => card.active);

  /* 全局结算判定：查找最后一段用户触发的 run 的终态 */
  let latestRunSegmentCompletion = { hasFinalReply: false, hasToolActivity: false };
  let pendingImageGeneration = false;
  let imageGenerationSettledInHistory = false;
  for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
    if (!isRealUserMessage(messages[idx]) || subagentCompletionInfos[idx]) continue;
    const nextUserIndex = nextUserMessageIndexes[idx];
    const postTriggerMessages = messages.slice(
      idx + 1,
      nextUserIndex === -1 ? messages.length : nextUserIndex,
    );
    latestRunSegmentCompletion = {
      hasFinalReply: postTriggerMessages.some((m) => {
        if (m.role !== 'assistant') return false;
        if (extractText(m).trim().length === 0) return false;
        const content = m.content;
        if (!Array.isArray(content)) return true;
        return !(content as Array<{ type?: string }>).some(
          (b) => b.type === 'tool_use' || b.type === 'toolCall',
        );
      }),
      hasToolActivity: postTriggerMessages.some(
        (m) => m.role === 'assistant' && extractToolUse(m).length > 0,
      ),
    };
    pendingImageGeneration = isImageGenerationPending(
      postTriggerMessages,
      nextUserIndex === -1 ? streamingTools : [],
    );
    imageGenerationSettledInHistory = nextUserIndex === -1
      && hasDeliveredImageGenerationResult(postTriggerMessages)
      && !pendingImageGeneration;
    break;
  }
  const imageGenerationSettledInStream = hasStreamImages
    && hasImageGenerateStreamToolStatus;
  const imageGenerationSettled = imageGenerationSettledInHistory || imageGenerationSettledInStream;
  const streamBlocksHistoryCompletion = hasHistoryCompletionBlockingStream && !imageGenerationSettled;
  const runSettledInHistory = imageGenerationSettled || (latestRunSegmentCompletion.hasFinalReply
    && !pendingImageGeneration
    && !streamBlocksHistoryCompletion
    && (
      latestRunSegmentCompletion.hasToolActivity
      || !sending
      || !hasRunningStreamToolStatus
    ));
  const shouldClearStoreLifecycleFromHistory = sending
    && runSettledInHistory
    && imageGenerationSettled;
  const inputRunActive = (sending && !imageGenerationSettled)
    || pendingImageGeneration
    || (hasActiveExecutionGraph && !runSettledInHistory);

  /* 当 run 在历史中已结算但 store 生命周期标志未清除时进行清理 */
  useEffect(() => {
    if (!shouldClearStoreLifecycleFromHistory) return;
    useChatStore.setState({
      sending: false,
      activeRunId: null,
      pendingFinal: false,
      lastUserMessageAt: null,
      streamingText: '',
      streamingMessage: null,
      streamingTools: [],
      pendingToolImages: [],
      runError: null,
    });
  }, [shouldClearStoreLifecycleFromHistory]);

  /* 执行图活跃期间定时重算时间驱动状态 */
  useEffect(() => {
    if (!hasActiveExecutionGraph) return undefined;
    const timer = window.setTimeout(() => {
      setImagePendingTick((value) => value + 1);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [hasActiveExecutionGraph, imagePendingTick]);

  /* 回复文本覆盖 */
  const replyTextOverrides = useMemo(() => {
    const map = new Map<number, string>();
    for (const card of userRunCards) {
      if (card.replyIndex == null) continue;
      const replyMessage = messages[card.replyIndex];
      if (!replyMessage || replyMessage.role !== 'assistant') continue;
      const fullReplyText = extractText(replyMessage);
      const trimmedReplyText = stripProcessMessagePrefix(
        fullReplyText,
        card.messageStepTexts,
      );
      if (trimmedReplyText !== fullReplyText) {
        map.set(card.replyIndex, trimmedReplyText);
      }
    }
    return map;
  }, [userRunCards, messages]);

  const streamingReplyText =
    userRunCards.find((card) => card.streamingReplyText != null)
      ?.streamingReplyText ?? null;

  /* 自动折叠的运行键 */
  const autoCollapsedRunKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const card of userRunCards) {
      const isStillStreaming = card.streamingReplyText != null;
      const shouldCollapse =
        !isStillStreaming && !card.active && card.replyIndex != null;
      if (!shouldCollapse) continue;
      const triggerMsg = messages[card.triggerIndex];
      const runKey = triggerMsg?.id
        ? `msg-${triggerMsg.id}`
        : `${currentSessionKey}:trigger-${card.triggerIndex}`;
      keys.add(runKey);
    }
    return keys;
  }, [currentSessionKey, messages, userRunCards]);

  /* 执行图步骤缓存更新 */
  useEffect(() => {
    if (userRunCards.length === 0) return;
    const current = graphStepCacheStore.get(currentSessionKey) ?? {};
    let changed = false;
    const next = { ...current };
    for (const card of userRunCards) {
      if (card.steps.length === 0) continue;
      const triggerMsg = messages[card.triggerIndex];
      const runKey = triggerMsg?.id
        ? `msg-${triggerMsg.id}`
        : `${currentSessionKey}:trigger-${card.triggerIndex}`;
      const existing = current[runKey];
      const sameSteps =
        !!existing &&
        existing.steps.length === card.steps.length &&
        existing.steps.every((step, index) => {
          const nextStep = card.steps[index];
          return (
            nextStep &&
            step.id === nextStep.id &&
            step.label === nextStep.label &&
            step.status === nextStep.status &&
            step.kind === nextStep.kind &&
            step.detail === nextStep.detail &&
            step.depth === nextStep.depth &&
            step.parentId === nextStep.parentId
          );
        });
      if (
        sameSteps &&
        existing?.agentLabel === card.agentLabel &&
        existing?.sessionLabel === card.sessionLabel &&
        existing?.segmentEnd === card.segmentEnd &&
        existing?.replyIndex === card.replyIndex &&
        existing?.triggerIndex === card.triggerIndex
      ) {
        continue;
      }
      next[runKey] = {
        steps: card.steps,
        agentLabel: card.agentLabel,
        sessionLabel: card.sessionLabel,
        segmentEnd: card.segmentEnd,
        replyIndex: card.replyIndex,
        triggerIndex: card.triggerIndex,
      };
      changed = true;
    }
    if (changed) {
      graphStepCacheStore.set(currentSessionKey, next);
      evictOldestGraphCacheEntry();
    }
  }, [userRunCards, messages, currentSessionKey]);

  /* 消息渲染限制：超出上限时只渲染最近的消息 */
  const { visibleMessages, hiddenCount } = useMemo(() => {
    if (messages.length <= CHAT_RENDER_LIMIT) {
      return {
        visibleMessages: messages.map((message, index) => ({ message, index })),
        hiddenCount: 0,
      };
    }
    const start = activeVisibleStart;
    return {
      visibleMessages: messages.slice(start, start + CHAT_RENDER_LIMIT).map((message, index) => ({
        message,
        index: start + index,
      })),
      hiddenCount: start,
    };
  }, [activeVisibleStart, messages]);

  return (
    <ChatLayoutRow>
    <ChatContainer>
      <ChatToolbar
        questionDirectoryItems={questionDirectoryItems}
        onQuestionJump={handleQuestionJump}
      />

      <MessagesContainer ref={scrollRef} onScroll={handleMessagesScroll}>
        <ScreenReaderOnly aria-live="polite">{questionJumpAnnouncement}</ScreenReaderOnly>
        <MessagesContent ref={contentRef}>
          {isEmpty ? (
            <WelcomeScreen />
          ) : isAcpSession ? (
            <>
              {/* 工作区不可用提示 */}
              {workspaceUnavailable && (
                <WorkspaceUnavailableBanner
                  path={cwd}
                  readOnly={effectiveWorkspace.readOnly}
                  onChooseWorkspace={effectiveWorkspace.readOnly ? undefined : chooseReplacementWorkspace}
                />
              )}
              {/* ACP 时间线渲染 */}
              {acpError && !workspaceUnavailable && (
                <AcpErrorBanner message={acpError} onDismiss={clearAcpError} />
              )}
              {acpLoading ? (
                <LoadingBox>
                  <LoadingSpinner size="md" />
                </LoadingBox>
              ) : (
                <AcpTimeline
                  snapshot={acpTimeline}
                  turnTimings={turnTimings}
                  fileActivity={fileActivity}
                  workspaceRoot={acpWorkspaceRoot ?? undefined}
                  onPermissionSelect={respondAcpPermission}
                />
              )}
            </>
          ) : (
            <>
              {/* 历史分页 */}
              {hasMoreHistory && (
                <HistoryLoadMoreContainer>
                  <HistoryLoadMoreButton
                    onClick={handleLoadMoreHistory}
                    disabled={loadingMoreHistory}
                    data-testid="chat-load-more-history"
                  >
                    {loadingMoreHistory && <LoadingOutlined style={{ fontSize: 13 }} />}
                    {loadingMoreHistory ? '正在加载更早消息...' : '加载更早消息'}
                  </HistoryLoadMoreButton>
                </HistoryLoadMoreContainer>
              )}

              {/* 消息截断提示 */}
              {hiddenCount > 0 && (
                <TruncationNotice>
                  显示最近 {CHAT_RENDER_LIMIT} 条消息（{hiddenCount} 条已隐藏）
                </TruncationNotice>
              )}

              {/* 消息渲染 */}
              {visibleMessages.map(({ message, index: idx }) => {
                if (foldedNarrationIndices.has(idx)) return null;
                const suppressToolCards = userRunCards.some(
                  (card) => idx > card.triggerIndex && idx <= card.segmentEnd,
                );
                return (
                  <div
                    key={message.id || `msg-${idx}`}
                    ref={(element) => {
                      messageRefs.current[idx] = element;
                    }}
                    tabIndex={-1}
                  >
                    <ChatMessage
                      message={message}
                      textOverride={replyTextOverrides.get(idx)}
                      showThinking={showThinking}
                      showTools={showTools}
                      suppressToolCards={suppressToolCards}
                    />
                    {userRunCards
                      .filter((card) => card.triggerIndex === idx)
                      .map((card) => {
                        const triggerMsg = messages[card.triggerIndex];
                        const runKey = triggerMsg?.id
                          ? `msg-${triggerMsg.id}`
                          : `${currentSessionKey}:trigger-${card.triggerIndex}`;
                        const userOverride = graphExpandedOverrides[runKey];
                        const expanded =
                          userOverride != null
                            ? userOverride
                            : !autoCollapsedRunKeys.has(runKey);
                        return (
                          <ExecutionGraphCard
                            key={`graph-${currentSessionKey}:${card.triggerIndex}`}
                            agentLabel={card.agentLabel}
                            steps={card.steps}
                            active={card.active}
                            suppressThinking={card.streamingReplyText != null}
                            expanded={expanded}
                            onExpandedChange={(next) =>
                              setGraphExpandedOverrides((prev) => ({
                                ...prev,
                                [runKey]: next,
                              }))
                            }
                          />
                        );
                      })}
                      {/* 本轮 AI 生成的文件列表 */}
                      {userRunCards
                        .filter((card) => card.triggerIndex === idx)
                        .map((card) => {
                          /* 计算当前 run 的基线 key，用于获取文件"修改前"内容 */
                          const genRunKey = (() => {
                            const userTurnOrdinal = messages
                              .slice(0, card.triggerIndex + 1)
                              .filter((msg) => msg.role === 'user' && (!Array.isArray(msg.content) || !(msg.content as Array<{ type?: string }>).every((b) => b.type === 'tool_result' || b.type === 'toolResult')))
                              .length;
                            return buildBaselineRunKey(currentSessionKey, userTurnOrdinal);
                          })();
                          const genFiles = extractGeneratedFiles(
                            messages, card.triggerIndex, card.segmentEnd,
                            genRunKey ? (filePath) => getBaseline(genRunKey, filePath) : undefined,
                          );
                          if (genFiles.length === 0) return null;
                          return (
                            <GeneratedFilesPanel
                              key={`genfiles-${currentSessionKey}:${card.triggerIndex}`}
                              files={genFiles}
                            />
                          );
                        })}
                  </div>
                );
              })}

              {/* 流式消息渲染 */}
              {shouldRenderStreaming &&
                (streamingReplyText != null || !hasActiveExecutionGraph) && (
                  <ChatMessage
                    message={
                      (streamMsg
                        ? {
                            ...(streamMsg as Record<string, unknown>),
                            role: (typeof streamMsg.role === 'string'
                              ? streamMsg.role
                              : 'assistant') as RawMessage['role'],
                            content: streamMsg.content ?? streamText,
                            timestamp:
                              streamMsg.timestamp ?? streamingTimestamp,
                          }
                        : {
                            role: 'assistant',
                            content: streamText,
                            timestamp: streamingTimestamp,
                          }) as RawMessage
                    }
                    textOverride={streamingReplyText ?? undefined}
                    showThinking={showThinking}
                    showTools={showTools}
                    isStreaming
                    streamingTools={
                      streamingReplyText != null ? [] : streamingTools
                    }
                  />
                )}

              {/* 工具处理中指示器 */}
              {inputRunActive &&
                pendingFinal &&
                !shouldRenderStreaming &&
                !hasActiveExecutionGraph && (
                  <ActivityIndicator phase="tool_processing" />
                )}

              {/* 打字指示器 */}
              {inputRunActive &&
                !pendingFinal &&
                !hasAnyStreamContent &&
                !hasActiveExecutionGraph &&
                !pendingImageGeneration && <TypingIndicator />}
            </>
          )}
        </MessagesContent>
      </MessagesContainer>

      {showScrollToBottom && (
        <ScrollToBottomButton
          onClick={handleScrollToBottom}
          title="回到底部"
          aria-label="回到底部"
        >
          <DownOutlined />
        </ScrollToBottomButton>
      )}

      {/* 错误提示栏 */}
      {runError && (
        <ErrorBar>
          <ErrorContent>
            <ErrorText>
              <ExclamationCircleOutlined style={{ fontSize: 16 }} />
              {runError}
            </ErrorText>
            <CloseButton onClick={dismissRunError}>关闭</CloseButton>
          </ErrorContent>
        </ErrorBar>
      )}
      {error && (
        <ErrorBar>
          <ErrorContent>
            <ErrorText>
              <ExclamationCircleOutlined style={{ fontSize: 16 }} />
              {error}
            </ErrorText>
            <CloseButton onClick={clearError}>关闭</CloseButton>
          </ErrorContent>
        </ErrorBar>
      )}

      <ChatInput
        onSend={(params) => {
          if (isAcpSession) {
            sendAcpPrompt({ sessionKey: currentSessionKey, generation: acpGeneration, cwd, message: params.text });
          } else {
            sendMessage(params);
          }
        }}
        onStop={isAcpSession ? cancelAcp : abortRun}
        disabled={isAcpSession ? (acpLoading || acpCancelling || !cwd) : !isGatewayRunning}
        sending={isAcpSession ? (acpSending || acpCancelling) : inputRunActive}
        isEmpty={isEmpty}
        workspaceLabel={workspaceLabel}
        workspacePath={cwd}
        workspaceReadOnly={effectiveWorkspace.readOnly}
        onSelectWorkspace={setChatWorkspacePath}
      />

      {/* 最小加载遮罩 */}
      {minLoading && !sending && (
        <LoadingOverlay>
          <LoadingBox>
            <LoadingSpinner size="md" />
          </LoadingBox>
        </LoadingOverlay>
      )}
      </ChatContainer>
      <ArtifactPanel />
    </ChatLayoutRow>
  );
}

/** 欢迎页面 */
function WelcomeScreen() {
  const quickActions = [
    { key: 'askQuestions', label: '提出问题' },
    { key: 'creativeTasks', label: '创意任务' },
    { key: 'brainstorming', label: '头脑风暴' },
  ];

  return (
    <WelcomeContainer>
      <WelcomeTitle>有什么可以帮您？</WelcomeTitle>
      <QuickActionsContainer>
        {quickActions.map(({ key, label }) => (
          <QuickActionButton key={key}>{label}</QuickActionButton>
        ))}
      </QuickActionsContainer>
    </WelcomeContainer>
  );
}

/** 打字指示器 */
function TypingIndicator() {
  return (
    <MessageRow>
      <AvatarContainer>
        <StarFilled style={{ fontSize: 16 }} />
      </AvatarContainer>
      <MessageBubble>
        <TypingDotsContainer>
          <TypingDot $delay={0} />
          <TypingDot $delay={150} />
          <TypingDot $delay={300} />
        </TypingDotsContainer>
      </MessageBubble>
    </MessageRow>
  );
}

/** 工具处理中指示器 */
function ActivityIndicator({ phase }: { phase: 'tool_processing' }) {
  void phase;
  return (
    <MessageRow>
      <AvatarContainer>
        <StarFilled style={{ fontSize: 16 }} />
      </AvatarContainer>
      <MessageBubble>
        <ActivityContent>
          <LoadingOutlined
            style={{ fontSize: 14, color: 'hsl(var(--primary))' }}
          />
          <span>正在处理工具结果…</span>
        </ActivityContent>
      </MessageBubble>
    </MessageRow>
  );
}

export default Chat;
