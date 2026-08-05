// info Edge AI 面板状态管理 Hook — 直接使用共享 useAiChat（SSE 流式 + 审批）
import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { message } from 'antd';
import type { ChatMessage } from '../../../../../components/ai/shared/types';
import type { EdgeTabInfo, CapturedElement } from '../types';
import {
  useAiChat,
  type UseAiChatResult,
} from '../../../../../components/ai/shared/hooks/useAiChat';
import { useEnsureActiveSessionSend } from '../../../../../components/ai/shared/hooks/useEnsureActiveSessionSend';
import { fetchEdgeAiStream } from '../../../../../apis/aiRuntime/edge';
import { useEdgePageActionIpc } from './useEdgePageActionIpc';
import { useEdgeConversationSessions } from './useEdgeConversationSessions';
import type { FileUIPart } from '../../../../../components/ai/shared/Messages/Inputbar/types';
import { createHighlightRemoveScript } from '../utils/highlightScript';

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

interface UseEdgeAiPanelParams {
  tabInfo: EdgeTabInfo | null;
  getWebViewRef?: () => import('../../EdgeWebView').EdgeWebViewRef | null;
}

interface UseEdgeAiPanelResult {
  isPanelOpen: boolean;
  togglePanel: () => void;
  closePanel: () => void;
  openPanel: () => void;
  selectedSkills: string[];
  setSelectedSkills: (slugs: string[]) => void;
  conversationId: string;
  conversationSessions: import('./useEdgeConversationSessions').EdgeConversationSessions;
  messages: ChatMessage[];
  isStreaming: boolean;
  chat: UseAiChatResult;
  // info 包装后的发送（首问自动建会），供适配层透传给 UnifiedAiChatPanel
  handleSendMessage: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
  ) => void;
  chatError: string | null;
  selectionMode: 'idle' | 'selecting' | 'selected';
  selectedElement: CapturedElement | null;
  startElementSelection: () => void;
  cancelElementSelection: () => void;
  captureElement: (data: CapturedElement) => void;
  addElementToConversation: (data: CapturedElement) => void;
  clearElement: () => void;
  // info 手动截图：用户点击按钮手动触发 WebView 截图
  handleManualScreenshot: () => Promise<void>;
}

export function useEdgeAiPanel(
  params: UseEdgeAiPanelParams,
): UseEdgeAiPanelResult {
  const { tabInfo, getWebViewRef } = params;

  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState<
    'idle' | 'selecting' | 'selected'
  >('idle');
  const [selectedElement, setSelectedElement] =
    useState<CapturedElement | null>(null);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);

  // info 会话内存槽位 Key（由会话管理器驱动切换，确保新建/切换会话时 useAiChat 使用独立 storeKey）
  const [sessionKey, setSessionKey] = useState('default');

  // info 注册 Renderer 端 IPC 监听（按 tabId 路由页面操作，与会话历史解耦）
  // info 当 tabInfo 为 null（无活跃标签页）时传空字符串，useEdgePageActionIpc 内部通过 !conversationId 守卫跳过
  useEdgePageActionIpc({
    conversationId: tabInfo?.id ?? '',
    getWebViewRef: getWebViewRef ?? (() => null),
  });

  // info 用 ref 持有 activeSessionId，供 buildParams 闭包引用（避免 TDZ 风险）
  const activeSessionIdRef = useRef<string>('default');

  // info 直接使用共享 useAiChat（SSE 流式 + 审批）
  // info sessionKey 从状态动态读取，当会话切换或新建时由 onSessionChange 驱动 setSessionKey 切换 storeKey
  const chat = useAiChat({
    // info featureType='edge'：按 Agent 隔离共享 hook 的模块级会话内存态，避免与 terminal/app 串台
    featureType: 'edge',
    sessionKey,
    apiCall: fetchEdgeAiStream,
    buildParams: (message: string, modelId?: string, files?: FileUIPart[], capabilities?: Record<string, unknown>) => {
      const body: Record<string, unknown> = {
        message,
        conversationId: activeSessionIdRef.current,
        tabId: tabInfo?.id,
        modelId,
        tabUrl: tabInfo?.url,
        stream: true,
      };
      if (files?.length) body.files = files;
      if (selectedSkills.length) body.skillFilter = selectedSkills;
      if (selectedElement) body.elementContext = selectedElement;
      // info 分支消息父锚点 ID（regenerate/resend 时使用，告知后端将新响应关联到新分支）
      if (capabilities?.parentAnchorId) body.parentAnchorId = capabilities.parentAnchorId;
      // info 透传知识库 ID 列表和实体引用
      if (capabilities?.knowledgeBaseIds) body.knowledgeBaseIds = capabilities.knowledgeBaseIds;
      if (capabilities?.references) body.references = capabilities.references;
      // info 透传网络搜索开关
      if (capabilities?.webSearch) body.webSearch = capabilities.webSearch;
      // info P1: Plan 模式运行时切换与多模型参数
      if (capabilities?.permissionMode) body.permissionMode = capabilities.permissionMode;
      if (capabilities?.planModelId) body.planModelId = capabilities.planModelId;
      if (capabilities?.smallModelId) body.smallModelId = capabilities.smallModelId;
      return body;
    },
  });

  // info Edge 会话状态管理器（协调 activeSessionId + 历史切换 + 主进程同步）
  const conversationSessions = useEdgeConversationSessions(chat, (id) => {
    setSessionKey(id);
  });

  // info 同步活跃会话 ID 到 ref（供 buildParams 使用，未就绪时保持 'default' 避免空字符串）
  activeSessionIdRef.current =
    conversationSessions.activeSessionId ?? 'default';

  // info 统一首问自动建会 + 发送包装（公共 hook，避免重复实现）
  const { handleSendMessage } = useEnsureActiveSessionSend({
    chat,
    conversationSessions,
    activeSessionIdRef,
  });

  // info 跟踪上一次 isStreaming 状态，用于检测"从流式到停止"的过渡
  const prevStreamingRef = useRef(chat.isStreaming);

  // info 模型停止生成时移除页面元素高亮浮标（方案B：渲染进程视角监听）
  useEffect(() => {
    // info isStreaming 从 true → false：用户主动停止或流正常结束，移除高亮
    if (prevStreamingRef.current && !chat.isStreaming) {
      const webViewRef = getWebViewRef?.();
      if (webViewRef) {
        webViewRef
          .executePageAction('highlight', createHighlightRemoveScript())
          .catch(() => {
            // info 不阻塞 — WebView 可能已销毁或导航到新页面
          });
      }
    }
    prevStreamingRef.current = chat.isStreaming;
  }, [chat.isStreaming, getWebViewRef]);

  const messages = useMemo<ChatMessage[]>(
    () => chat.messages.map(toChatMessage),
    [chat.messages],
  );

  const togglePanel = useCallback(() => setIsPanelOpen((p) => !p), []);

  // info 关闭时补丁：移除页面上残留的可交互元素高亮序号
  const closePanel = useCallback(() => {
    setIsPanelOpen(false);
    const webViewRef = getWebViewRef?.();
    if (webViewRef) {
      webViewRef
        .executePageAction('highlight', createHighlightRemoveScript())
        .catch(() => {
          // info 不阻塞 — WebView 可能已销毁或导航到新页面
        });
    }
  }, [getWebViewRef]);

  const openPanel = useCallback(() => setIsPanelOpen(true), []);
  const startElementSelection = useCallback(
    () => setSelectionMode('selecting'),
    [],
  );
  const cancelElementSelection = useCallback(() => {
    setSelectedElement(null);
    setSelectionMode('idle');
  }, []);
  const captureElement = useCallback((data: CapturedElement) => {
    setSelectedElement(data);
    setSelectionMode('selected');
  }, []);
  const addElementToConversation = useCallback((data: CapturedElement) => {
    setSelectedElement(data);
    setSelectionMode('selected');
  }, []);
  const clearElement = useCallback(() => {
    setSelectedElement(null);
    setSelectionMode('idle');
  }, []);

  // info 手动截图：用户点击按钮触发 WebView 截图并保存到本地缓存目录
  const isCapturingRef = useRef(false);
  const handleManualScreenshot = useCallback(async (): Promise<void> => {
    // info 防并发：上一个截图未完成时不重复触发
    if (isCapturingRef.current) {
      message.warning('截图正在进行中，请稍候');
      return;
    }

    const webViewRef = getWebViewRef?.();
    if (!webViewRef) {
      message.error('WebView 未就绪');
      return;
    }

    isCapturingRef.current = true;
    try {
      const result = await webViewRef.captureScreenshot();
      if (!result.success) {
        message.error(`截图失败: ${result.error}`);
        return;
      }

      // info 保存截图到本地文件（使用原始 PNG Buffer 直传 IPC，避免 base64 编解码失真）
      const fileName = `webview-manual-${Date.now()}.png`;
      const saveResult = (await window.electron?.ipcRenderer.invokeMessage(
        'edge:save-screenshot-buffer',
        [result.rawBuffer, fileName],
      )) as { success: boolean; filePath?: string; error?: string };

      if (saveResult?.success && saveResult.filePath) {
        message.success(`截图已保存`);
        // info 在文件管理器中打开截图所在位置
        window.electron?.ipcRenderer
          .invokeMessage('shell:showItemInFolder', [saveResult.filePath])
          .catch(() => {
            // info 不阻塞 — 打开文件管理器失败不影响主流程
          });
      } else {
        message.error(`截图保存失败: ${saveResult?.error ?? '未知错误'}`);
      }
    } finally {
      isCapturingRef.current = false;
    }
  }, [getWebViewRef]);

  return {
    isPanelOpen,
    togglePanel,
    closePanel,
    openPanel,
    selectedSkills,
    setSelectedSkills,
    conversationId: conversationSessions.activeSessionId || 'default',
    conversationSessions,
    messages,
    isStreaming: chat.isStreaming,
    chat,
    handleSendMessage,
    chatError: chat.chatError,
    selectionMode,
    selectedElement,
    startElementSelection,
    cancelElementSelection,
    captureElement,
    addElementToConversation,
    clearElement,
    handleManualScreenshot,
  };
}
