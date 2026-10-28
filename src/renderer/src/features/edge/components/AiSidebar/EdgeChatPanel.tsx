// info EdgeChatPanel — Edge AI 侧栏装配：Redux 当前标签页 + yuna 面板容器
// info 发送/流式/历史走 yuna threads + chat:send（容器内创建），携带 browser 信封
import { useMemo, type JSX } from 'react';
import { useSelector } from 'react-redux';
import type { AllReducers } from '../../../../reducers';
import type { CapturedElement } from './types';
import type { BrowserTab } from '../../types';
import type { EdgeWebViewRef } from '../EdgeWebView';
import { useTabContext } from './hooks/useTabContext';
import type { EdgeConversationSessions } from './hooks/useEdgeConversationSessions';
import { EdgePanel } from './adapters/EdgePanel';

// info 侧栏 Props（保留既有调用方签名，元素选择相关入参不再参与渲染）
interface EdgeChatPanelProps {
  // info 旧会话管理器（签名兼容，会话列表已由 yuna threads 接管）
  conversationSessions: EdgeConversationSessions;
  // info Edge 请求扩展参数（签名兼容，不再参与发送）
  sendExtraBody: Record<string, unknown>;
  selectedElement: CapturedElement | null;
  isElementSelectionSupported: boolean;
  onClearElement: () => void;
  selectionMode: 'idle' | 'selecting' | 'selected';
  onStartElementSelection: () => void;
  onCancelElementSelection: () => void;
  // info 手动截图回调（已移除渲染入口，保留签名以兼容调用方）
  onManualScreenshot?: () => void;
  // info 读取当前 WebView 引用（截图入口使用）
  getWebViewRef?: () => EdgeWebViewRef | null;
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

// info Edge AI 侧栏：当前标签页上下文 + yuna 面板容器
export function EdgeChatPanel(props: EdgeChatPanelProps): JSX.Element {
  const { conversationSessions, className, onClose, title, getWebViewRef } = props;

  // info 当前标签页上下文（头部展示 URL 主机名与标题，同时作为 browser 信封输入）
  const activeTab = useActiveBrowserTab();
  const { tabInfo } = useTabContext({ activeTab });

  return (
    <EdgePanel
      className={className}
      tabInfo={tabInfo}
      // info 旧会话 id 仅用于 E2E harness 临时兼容（P4 迁移到 yuna threads 后删除）
      legacySessionId={conversationSessions?.activeSessionId ?? ''}
      title={title}
      getWebViewRef={getWebViewRef}
      onClose={onClose}
    />
  );
}
