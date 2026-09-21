// info Edge AI 面板状态管理 Hook — 统一流独立模式
// info 消息/流式/审批由 V2ChatContentChat（useChatWithHistory）内部管理；
// info 本 hook 保留 Edge 特有：会话管理、元素选择采集、Skills、edgeParams 组装、截图
import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { message } from 'antd';
import type { EdgeTabInfo, CapturedElement } from '../types';
import { useUnifiedStreamSendingStore } from '../../../../../components/ai/shared/stores/unifiedStreamSending';
import { useEdgeConversationSessions } from './useEdgeConversationSessions';
import { createHighlightRemoveScript } from '../utils/highlightScript';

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
  conversationSessions: import('./useEdgeConversationSessions').EdgeConversationSessions;
  selectionMode: 'idle' | 'selecting' | 'selected';
  selectedElement: CapturedElement | null;
  startElementSelection: () => void;
  cancelElementSelection: () => void;
  captureElement: (data: CapturedElement) => void;
  addElementToConversation: (data: CapturedElement) => void;
  clearElement: () => void;
  // info Edge 请求扩展参数（静态部分：会话/标签页/元素/技能；动态部分由 capabilities 随发送合并）
  edgeParams: Record<string, unknown>;
  // info 发送请求体扩展（V2ChatContentChat 独立模式 sendExtraBody）
  sendExtraBody: Record<string, unknown>;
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

  // info Edge 会话状态管理器（独立模式：无 chat 实例，历史由 useTopicMessages 按 topicId 拉取）
  const conversationSessions = useEdgeConversationSessions();

  // info 首问自动建会 → 会话打开即建会（独立模式发送链在 V2ChatContentChat 内部，
  // info 无外部拦截点；挂载时懒创建保证 chatId 恒有效，与统一流 per-chatId 隔离策略一致）
  const { activeSessionId, loading: sessionsLoading } = conversationSessions;
  useEffect(() => {
    if (isPanelOpen && !sessionsLoading && !activeSessionId) {
      void conversationSessions.ensureActiveSession();
    }
  }, [isPanelOpen, sessionsLoading, activeSessionId, conversationSessions]);

  // info 统一流发送状态（高亮移除监听源，与 IpcChatTransport 的 edge:<chatId> 主题形态保持一致）
  const activeTopicId = activeSessionId ? `edge:${activeSessionId}` : '';
  const unifiedSending = useUnifiedStreamSendingStore((s) =>
    activeTopicId ? (s.sendingByTopic[activeTopicId] ?? false) : false,
  );

  // info 跟踪上一次发送状态，用于检测"从流式到停止"的过渡
  const prevSendingRef = useRef(unifiedSending);

  // info 模型停止生成时移除页面元素高亮浮标（方案B：渲染进程视角监听）
  useEffect(() => {
    // info unifiedSending 从 true → false：用户主动停止或流正常结束，移除高亮
    if (prevSendingRef.current && !unifiedSending) {
      const webViewRef = getWebViewRef?.();
      if (webViewRef) {
        webViewRef
          .executePageAction('highlight', createHighlightRemoveScript())
          .catch(() => {
            // info 不阻塞 — WebView 可能已销毁或导航到新页面
          });
      }
    }
    prevSendingRef.current = unifiedSending;
  }, [unifiedSending, getWebViewRef]);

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

  // info Edge 请求扩展参数（静态部分，随 selectedElement/skills/tab 变化重建）
  // info 动态部分（files/knowledgeBaseIds/references/webSearch/plan 等）由 V2ChatContentChat
  // info 发送时从 capabilities 合并进 edgeParams（与 IpcChatTransport 的 transportBody 结构保持一致）
  const edgeParams = useMemo<Record<string, unknown>>(() => {
    const params: Record<string, unknown> = {
      conversationId: conversationSessions.activeSessionId ?? '',
      tabId: tabInfo?.id,
      tabUrl: tabInfo?.url,
    };
    if (selectedSkills.length) params.skillFilter = selectedSkills;
    if (selectedElement) params.elementContext = selectedElement;
    return params;
  }, [conversationSessions.activeSessionId, tabInfo, selectedSkills, selectedElement]);

  // info 发送请求体扩展（统一流独立模式 sendExtraBody）
  const sendExtraBody = useMemo(() => ({ edgeParams }), [edgeParams]);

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
    conversationSessions,
    selectionMode,
    selectedElement,
    startElementSelection,
    cancelElementSelection,
    captureElement,
    addElementToConversation,
    clearElement,
    edgeParams,
    sendExtraBody,
    handleManualScreenshot,
  };
}
