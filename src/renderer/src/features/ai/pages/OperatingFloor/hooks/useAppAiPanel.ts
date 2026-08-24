// info App AI 面板状态管理 Hook — 直接使用共享 useAiChat（SSE 流式 + 审批）
import { useState, useCallback, useMemo, useRef } from 'react';
import {
  useAiChat,
  type UseAiChatResult,
} from '../../../../../components/ai/shared/hooks/useAiChat';
import { useEnsureActiveSessionSend } from '../../../../../components/ai/shared/hooks/useEnsureActiveSessionSend';
import { fetchAppAiStream } from '../../../../../apis/aiRuntime/app';
import { useConversationSessions } from '../../../../../components/ai/shared/hooks/useConversationSessions';
import type { ChatMessage } from '../../../../../components/ai/shared/types';
import type { FileUIPart } from '../../../../../components/ai/shared/Messages/Inputbar/types';

// info 将 AiChatMessage 转为 ChatMessage（兼容现有类型）
function toChatMessage(msg: {
  id: string;
  role: string;
  content: string;
  thinking?: string;
  timestamp: number;
}): ChatMessage {
  return {
    id: msg.id,
    role: msg.role as 'user' | 'assistant',
    content: msg.content,
    thinking: msg.thinking,
    timestamp: msg.timestamp,
  };
}

export interface UseAppAiPanelResult {
  // info AI 面板展开状态
  isPanelOpen: boolean;
  togglePanel: () => void;
  closePanel: () => void;
  openPanel: () => void;
  // info 会话管理
  conversationSessions: ReturnType<typeof useConversationSessions>;
  messages: ChatMessage[];
  isStreaming: boolean;
  chat: UseAiChatResult;
  // info 包装后的发送（首问自动建会），供适配层透传给 UnifiedAiChatPanel
  handleSendMessage: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
    capabilities?: Record<string, unknown>,
  ) => void;
  chatError: string | null;
}

export function useAppAiPanel(): UseAppAiPanelResult {
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  // info 会话内存槽位 Key（由会话管理器驱动切换，确保新建/切换会话时 useAiChat 使用独立 storeKey）
  const [sessionKey, setSessionKey] = useState('default');

  // info 用 ref 持有 activeSessionId，供 buildParams 闭包引用
  const activeSessionIdRef = useRef<string>('default');

  // info 直接使用共享 useAiChat（SSE 流式 + 审批）
  // info sessionKey 从状态动态读取，当会话切换或新建时由 onSessionChange 驱动 setSessionKey 切换 storeKey
  const chat = useAiChat({
    // info featureType='app'（桌面助手）：按 Agent 隔离共享 hook 的模块级会话内存态，避免与 terminal/edge 串台
    featureType: 'app',
    sessionKey,
    apiCall: fetchAppAiStream,
    buildParams: (
      message: string,
      modelId?: string,
      files?: FileUIPart[],
      capabilities?: Record<string, unknown>,
    ) => {
      return {
        message,
        conversationId: activeSessionIdRef.current,
        modelId,
        stream: true,
        ...(files?.length ? { files } : {}),
        ...(capabilities?.knowledgeBaseIds
          ? { knowledgeBaseIds: capabilities.knowledgeBaseIds }
          : {}),
        ...(capabilities?.references
          ? { references: capabilities.references }
          : {}),
        ...(capabilities?.permissionMode
          ? {
              permissionMode: capabilities.permissionMode as 'default' | 'plan',
            }
          : {}),
        // info P1: Plan 模式多模型参数
        ...(capabilities?.planModelId
          ? { planModelId: capabilities.planModelId as string }
          : {}),
        ...(capabilities?.smallModelId
          ? { smallModelId: capabilities.smallModelId as string }
          : {}),
        // info 分支消息父锚点 ID（regenerate/resend 时使用，告知后端将新响应关联到新分支）
        ...(capabilities?.parentAnchorId
          ? { parentAnchorId: capabilities.parentAnchorId as string }
          : {}),
        // info 透传网络搜索开关
        ...(capabilities?.webSearch
          ? { webSearch: capabilities.webSearch as boolean }
          : {}),
      };
    },
  });

  // info 通用会话状态管理器（按 featureType='app' 分发到 AppAiAgent）
  // info 开启 refreshAfterStream：流结束后自动刷新会话列表，同步主进程占位标题（首问前 40 字）与 AI 摘要标题
  const conversationSessions = useConversationSessions('app', chat, {
    defaultTitle: '新会话',
    refreshAfterStream: true,
    onSessionChange: (id) => {
      setSessionKey(id);
    },
  });

  // info 同步活跃会话 ID 到 ref（供 buildParams 使用，空值保持空由 ensureActiveSession 兜底）
  activeSessionIdRef.current = conversationSessions.activeSessionId ?? '';

  // info 统一首问自动建会 + 发送包装（公共 hook，避免重复实现）
  const { handleSendMessage: rawHandleSendMessage } =
    useEnsureActiveSessionSend({
      chat,
      conversationSessions,
      activeSessionIdRef,
    });

  // info 包装 handleSendMessage
  const handleSendMessage = useCallback(
    (
      message: string,
      modelId?: string,
      files?: FileUIPart[],
      capabilities?: Record<string, unknown>,
    ) => {
      rawHandleSendMessage(message, modelId, files, capabilities);
    },
    [rawHandleSendMessage],
  );

  const messages = useMemo<ChatMessage[]>(
    () => chat.messages.map(toChatMessage),
    [chat.messages],
  );

  const togglePanel = useCallback(() => setIsPanelOpen((p) => !p), []);
  const closePanel = useCallback(() => setIsPanelOpen(false), []);
  const openPanel = useCallback(() => setIsPanelOpen(true), []);

  return {
    isPanelOpen,
    togglePanel,
    closePanel,
    openPanel,
    conversationSessions,
    messages,
    isStreaming: chat.isStreaming,
    chat,
    handleSendMessage,
    chatError: chat.chatError,
  };
}
