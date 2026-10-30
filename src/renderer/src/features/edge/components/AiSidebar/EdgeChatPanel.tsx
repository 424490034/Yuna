// info EdgeChatPanel — Edge AI 侧栏装配：Redux 当前标签页 + yuna 面板容器
// info 发送/流式/历史走 yuna threads + chat:send（容器内创建），携带 browser 信封
import { useMemo, type JSX } from 'react';
import { useSelector } from 'react-redux';
import type { AllReducers } from '../../../../reducers';
import type { BrowserTab } from '../../types';
import type { EdgeWebViewRef } from '../EdgeWebView';
import type { ElementSelectionControls } from '../../layout';
import type { CapturedElement } from './types';
import { useTabContext } from './hooks/useTabContext';
import { EdgePanel } from './adapters/EdgePanel';

// info 侧栏 Props（旧内核入参已移除，仅保留容器外观与截图入口）
interface EdgeChatPanelProps {
  // info 读取当前 WebView 引用（截图入口使用）
  getWebViewRef?: () => EdgeWebViewRef | null;
  // info 页面元素选择控制器（内容区回传）
  elementSelection?: ElementSelectionControls;
  // info 已捕获页面元素（面板消费后清空）
  capturedElement?: CapturedElement | null;
  // info 元素消费完成回调
  onElementConsumed?: () => void;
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
  const {
    className,
    onClose,
    title,
    getWebViewRef,
    elementSelection,
    capturedElement,
    onElementConsumed,
  } = props;

  // info 当前标签页上下文（头部展示 URL 主机名与标题，同时作为 browser 信封输入）
  const activeTab = useActiveBrowserTab();
  const { tabInfo } = useTabContext({ activeTab });

  return (
    <EdgePanel
      className={className}
      tabInfo={tabInfo}
      title={title}
      getWebViewRef={getWebViewRef}
      elementSelection={elementSelection}
      capturedElement={capturedElement}
      onElementConsumed={onElementConsumed}
      onClose={onClose}
    />
  );
}
