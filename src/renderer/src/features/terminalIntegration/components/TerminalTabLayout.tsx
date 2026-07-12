import { memo, useMemo } from 'react';
import styled from 'styled-components';
import { TerminalPane } from './TerminalPane';
import { TerminalPaneContextMenu } from './TerminalPaneContextMenu';
import type {
  TerminalPaneInfo,
  TerminalProjectOption,
} from '../types/terminalPane';
import type { TerminalReadyHandle } from '../../../components/Terminal';

// Tab 布局属性
interface TerminalTabLayoutProps {
  panes: TerminalPaneInfo[];
  activePaneId: string;
  contentWidth?: number;
  contentHeight?: number;
  onSessionReady: (paneId: string, sessionId: string) => void;
  onClosePane: (paneId: string) => void;
  onOpenPaneInNewWindow: () => void;
  projectOptions: TerminalProjectOption[];
  onAddPane: () => void;
  onImportProject: (paneId: string, project: TerminalProjectOption) => void;
  onRunProjectOrder: (paneId: string, order: string, title?: string) => void;
  onResetLayout: () => void;
  // info AI 终端就绪回调
  onTerminalReady?: (paneId: string, handle: TerminalReadyHandle) => void;
  // info AI 按钮是否显示（Tab 模式下不显示，由 TitleBar 管理）
  showAiButton?: boolean;
  // info AI 面板是否激活
  isAiActive?: boolean;
  // info AI 按钮点击回调
  onAiToggle?: () => void;
  // info 会话退出后重启回调（3s 延迟自动触发）
  onRestartRequest?: () => void;
}

// 终端 Tab 布局
export const TerminalTabLayout = memo<TerminalTabLayoutProps>(({
  panes,
  activePaneId,
  contentWidth,
  contentHeight,
  onSessionReady,
  onClosePane,
  onOpenPaneInNewWindow,
  projectOptions,
  onAddPane,
  onImportProject,
  onRunProjectOrder,
  onResetLayout,
  onTerminalReady,
  showAiButton = false,
  isAiActive = false,
  onAiToggle,
  onRestartRequest,
}) => {
  // 当前激活 Pane
  const activePane = useMemo(() => {
    return panes.find((pane) => pane.id === activePaneId) || panes[0];
  }, [activePaneId, panes]);

  if (!activePane) {
    return null;
  }

  return (
    <TabLayoutWrapper>
      <TerminalPaneContextMenu
        paneId={activePane.id}
        projectOptions={projectOptions}
        pane={activePane}
        canClose={panes.length > 1}
        onAddPane={onAddPane}
        onImportProject={onImportProject}
        onRunProjectOrder={onRunProjectOrder}
        onResetLayout={onResetLayout}
        onClosePane={onClosePane}
      >
        <TabPaneContent>
          <TerminalPane
            pane={activePane}
            showHeader={false}
            canClose={panes.length > 1}
            contentWidth={contentWidth}
            contentHeight={contentHeight}
            onSessionReady={onSessionReady}
            onClose={onClosePane}
            onOpenInNewWindow={onOpenPaneInNewWindow}
            onTerminalReady={onTerminalReady}
            showAiButton={showAiButton}
            isAiActive={isAiActive}
            onAiToggle={onAiToggle}
            onRestartRequest={onRestartRequest}
          />
        </TabPaneContent>
      </TerminalPaneContextMenu>
    </TabLayoutWrapper>
  );
});

TerminalTabLayout.displayName = 'TerminalTabLayout';

// Tab 布局容器
const TabLayoutWrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: hidden;
`;

// Tab Pane 内容
const TabPaneContent = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
`;
