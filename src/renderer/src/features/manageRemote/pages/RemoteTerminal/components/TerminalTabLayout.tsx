import { memo, useMemo } from 'react';
import styled from 'styled-components';
import {
  TerminalPane,
  type TerminalPaneContextMenuHandler,
} from './TerminalPane';
import type { TerminalSocketSessionApi } from './TerminalSessionView';
import type { TerminalPaneInfo } from '../types/terminalPane';

/** Tab 布局属性 */
interface TerminalTabLayoutProps {
  panes: TerminalPaneInfo[];
  activePaneId: string;
  contentWidth?: number;
  contentHeight?: number;
  /** socket 会话能力 */
  socketApi: TerminalSocketSessionApi;
  onSessionReady: (paneId: string, sessionId: string) => void;
  onClosePane: (paneId: string) => void;
  onOpenPaneInNewWindow: () => void;
  /** 内容区右键菜单回调 */
  onTerminalContextMenu?: TerminalPaneContextMenuHandler;
  /** 会话退出后重启回调 */
  onRestartRequest?: () => void;
}

/** 终端 Tab 布局 */
export const TerminalTabLayout = memo<TerminalTabLayoutProps>(({
  panes,
  activePaneId,
  contentWidth,
  contentHeight,
  socketApi,
  onSessionReady,
  onClosePane,
  onOpenPaneInNewWindow,
  onTerminalContextMenu,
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
      <TabPaneContent>
        <TerminalPane
          pane={activePane}
          showHeader={false}
          canClose={panes.length > 1}
          contentWidth={contentWidth}
          contentHeight={contentHeight}
          socketApi={socketApi}
          onSessionReady={onSessionReady}
          onClose={onClosePane}
          onOpenInNewWindow={onOpenPaneInNewWindow}
          onContextMenu={onTerminalContextMenu}
          onRestartRequest={onRestartRequest}
        />
      </TabPaneContent>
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
