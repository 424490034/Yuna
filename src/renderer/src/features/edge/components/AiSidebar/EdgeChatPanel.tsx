// info EdgeChatPanel — Edge AI 侧栏装配：yuna AgentChatPanel 渲染 + 旧统一流对话内核数据源
// info 元素选择/高亮/截图已从渲染层移除（模块文件保留至清理阶段），标签上下文来自 useTabContext
import { useCallback, useEffect, useMemo, useRef, type JSX } from 'react';
import { useSelector } from 'react-redux';
import type { AllReducers } from '../../../../reducers';
import { useChatWithHistory } from '../../../../components/ai/shared/hooks/useChatWithHistory';
import { useTopicMessages } from '../../../../components/ai/shared/hooks/useTopicMessages';
import {
  registerUnifiedStreamSender,
  unregisterUnifiedStreamSender,
} from '../../../../components/ai/shared/transport/unifiedStreamSender';
import { NodeIPCServerUrl } from '../../../../consts/request';
import { getServePort } from '../../../../../setupAxios';
import type { CapturedElement } from './types';
import type { BrowserTab } from '../../types';
import type {
  YunaPanelChatMessage,
  YunaPanelChatSource,
} from '../../../ai/yunaPanel/types';
import { projectLegacyMessages } from '../../../ai/yunaPanel/messageMapping';
import { useTabContext } from './hooks/useTabContext';
import type { EdgeConversationSessions } from './hooks/useEdgeConversationSessions';
import { mergePanelMessages, projectHistoryMessages } from './utils/panelSource';
import { createEdgeRegenerateFrom } from './utils/edgeRegenerate';
import { createEdgeDispatchSend } from './utils/edgeSend';
import { EdgePanel } from './adapters/EdgePanel';

// info 等待流结束的最长时间（内核未上报流状态时兜底释放）
const STREAM_WAIT_TIMEOUT_MS = 15000;

// info 侧栏 Props（保留既有调用方签名，元素选择相关入参不再参与渲染）
interface EdgeChatPanelProps {
  conversationSessions: EdgeConversationSessions;
  // info Edge 请求扩展参数（静态部分）与发送请求体扩展
  sendExtraBody: Record<string, unknown>;
  selectedElement: CapturedElement | null;
  isElementSelectionSupported: boolean;
  onClearElement: () => void;
  selectionMode: 'idle' | 'selecting' | 'selected';
  onStartElementSelection: () => void;
  onCancelElementSelection: () => void;
  // info 手动截图回调（已移除渲染入口，保留签名以兼容调用方）
  onManualScreenshot?: () => void;
  className?: string;
  onClose?: () => void;
  title?: string;
}

// info 从 Redux 读取当前激活标签页（与 useTabManager 同一数据源）
function useActiveBrowserTab(): BrowserTab | null {
  const edgeState = useSelector((state: AllReducers) => state.apps.edge);

  return useMemo(() => {
    const tabs = (edgeState.tabs ?? []) as BrowserTab[];
    const activeTabId = edgeState.activeTabId ?? null;
    return tabs.find((tab) => tab.id === activeTabId) ?? null;
  }, [edgeState.activeTabId, edgeState.tabs]);
}

// info Edge AI 侧栏：真实对话源适配 + yuna 面板渲染
export function EdgeChatPanel(props: EdgeChatPanelProps): JSX.Element {
  const { conversationSessions, sendExtraBody, className, onClose, title } = props;

  // info 当前标签页上下文（头部展示 URL 主机名与标题）
  const activeTab = useActiveBrowserTab();
  const { tabInfo } = useTabContext({ activeTab });

  // info 当前会话标识与统一流话题（transport 侧 topic 前缀为 edge:）
  const activeSessionId = conversationSessions.activeSessionId ?? null;
  const topic = activeSessionId ? `edge:${activeSessionId}` : '';

  // info 历史加载端点：sessions/get（useTopicMessages 固定 POST topicId）
  const messagesEndpoint = useMemo<string>(
    () => `http://localhost:${getServePort()}/api${NodeIPCServerUrl.EdgeAISessionsGet}`,
    [],
  );

  // info 旧统一流对话内核（per-session Chat 实例）
  const chat = useChatWithHistory(activeSessionId ?? '');
  // info 持久化历史消息（无会话时跳过请求）
  const topicMessages = useTopicMessages(topic, messagesEndpoint, !activeSessionId);

  // info 历史消息投影
  const historyMessages = useMemo<YunaPanelChatMessage[]>(
    () => projectHistoryMessages(topicMessages.uiMessages),
    [topicMessages.uiMessages],
  );

  // info 本次会话内存消息投影（保留思考与工具过程）
  const liveMessages = useMemo<YunaPanelChatMessage[]>(
    () => chat.messages.map((message) => ({ ...message })),
    [chat.messages],
  );

  // info 面板消息 = 历史 + 内存（去重合并后统一过滤尾部空 assistant）
  const messages = useMemo<YunaPanelChatMessage[]>(
    () => projectLegacyMessages(mergePanelMessages(historyMessages, liveMessages)),
    [historyMessages, liveMessages],
  );

  // info 流式状态（提交中或输出中）
  const isStreaming = chat.status === 'submitted' || chat.status === 'streaming';

  // info 流式结束等待器（快捷指令在流结束前保持忙碌）
  const streamWaitersRef = useRef<Array<() => void>>([]);
  // info 是否已观测到本轮流的开始
  const streamActiveRef = useRef(false);

  // info 流从开始到结束时释放全部等待器
  useEffect(() => {
    if (isStreaming) {
      streamActiveRef.current = true;
      return;
    }
    if (!streamActiveRef.current) {
      return;
    }
    streamActiveRef.current = false;
    const waiters = streamWaitersRef.current;
    streamWaitersRef.current = [];
    waiters.forEach((resolve) => resolve());
  }, [isStreaming]);

  // info 卸载时释放等待器，避免悬挂 Promise
  useEffect(() => () => {
    const waiters = streamWaitersRef.current;
    streamWaitersRef.current = [];
    waiters.forEach((resolve) => resolve());
  }, []);

  // info 等待本轮流结束（超时兜底，避免内核未上报状态时永久挂起）
  const waitForStreamEnd = useCallback((): Promise<void> => {
    return new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        resolve();
      }, STREAM_WAIT_TIMEOUT_MS);
      // info 单次完成：清理超时并释放调用方
      const done = (): void => {
        window.clearTimeout(timer);
        resolve();
      };
      streamWaitersRef.current.push(done);
    });
  }, []);

  // info 发送：沿用旧 Edge 内核的请求体扩展（capabilities 合并进 edgeParams）
  const chatSendMessage = chat.sendMessage;
  const dispatchSend = useMemo(
    () => createEdgeDispatchSend({ chatSendMessage, activeSessionId, sendExtraBody }),
    [activeSessionId, chatSendMessage, sendExtraBody],
  );

  // info 面板发送入口：返回真实 Promise（流结束后完成），供快捷指令等保持忙碌
  const sendMessage = useCallback(
    (text: string, modelId?: string): Promise<void> => {
      if (!dispatchSend(text, modelId)) {
        return Promise.resolve();
      }
      return waitForStreamEnd();
    },
    [dispatchSend, waitForStreamEnd],
  );

  // info 内核重试依赖字段（避免 useCallback 直接捕获 chat 对象）
  const kernelMessages = chat.messages;
  const kernelRegenerateFrom = chat.regenerateFrom;
  const setKernelMessages = chat.setMessages;

  // info 锚点重试：有有效模型时按锚点重发并携带 modelId，否则沿用内核重生成
  const regenerateFrom = useMemo(
    () =>
      createEdgeRegenerateFrom({
        chat: {
          messages: kernelMessages,
          regenerateFrom: kernelRegenerateFrom,
          setMessages: setKernelMessages,
        },
        dispatchSend,
      }),
    [dispatchSend, kernelMessages, kernelRegenerateFrom, setKernelMessages],
  );

  // info 注册统一流发送槽（外部引导发送器经此通道触达当前会话）
  useEffect(() => {
    const sender = (
      text: string,
      modelId?: string,
      capabilities?: Record<string, unknown>,
    ): void => {
      dispatchSend(text, modelId, capabilities);
    };
    registerUnifiedStreamSender(sender);
    return () => unregisterUnifiedStreamSender(sender);
  }, [dispatchSend]);

  // info 会话列表投影
  const sessions = useMemo(
    () => conversationSessions.list.map((session) => ({
      id: session.id,
      title: session.title,
    })),
    [conversationSessions.list],
  );

  // info 面板对话数据源（消息/发送/中止/会话均接真实内核）
  const source = useMemo<YunaPanelChatSource>(() => ({
    messages,
    isStreaming,
    sendMessage,
    stopGeneration: chat.stop,
    activeSessionId,
    createSession: conversationSessions.createNew,
    sessions,
    selectSession: conversationSessions.select,
    sessionsLoading: conversationSessions.loading,
    pendingApprovals: chat.pendingApprovals,
    approveApproval: chat.approveApproval,
    denyApproval: chat.denyApproval,
    errorMessage: chat.error?.message ?? null,
    regenerateFrom,
    canRegenerateFrom: (messageId: string) =>
      chat.messages.some((message) => message.id === messageId),
  }), [
    activeSessionId,
    chat.approveApproval,
    chat.denyApproval,
    chat.error,
    chat.messages,
    chat.pendingApprovals,
    chat.stop,
    conversationSessions.createNew,
    conversationSessions.loading,
    conversationSessions.select,
    isStreaming,
    messages,
    regenerateFrom,
    sendMessage,
    sessions,
  ]);

  return (
    <EdgePanel
      className={className}
      chat={source}
      tabInfo={tabInfo}
      title={title}
      onClose={onClose}
    />
  );
}
