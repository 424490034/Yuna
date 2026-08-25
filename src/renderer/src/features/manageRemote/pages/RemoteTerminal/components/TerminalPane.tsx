import { memo, useCallback } from 'react';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import { Button } from 'antd';
import { Color } from '../../../../../styles/Color';
import { TerminalSessionView, type TerminalSocketSessionApi } from './TerminalSessionView';
import type { TerminalPaneInfo } from '../types/terminalPane';

/** Pane 内容区右键菜单回调 */
export type TerminalPaneContextMenuHandler = (
  event: React.MouseEvent<HTMLDivElement>,
  sessionId: string | undefined,
  socketApi: TerminalSocketSessionApi,
) => void;

/** 终端 Pane 属性 */
interface TerminalPaneProps {
  pane: TerminalPaneInfo;
  contentWidth?: number;
  contentHeight?: number;
  showHeader?: boolean;
  canClose?: boolean;
  highlighted?: boolean;
  /** socket 会话能力 */
  socketApi: TerminalSocketSessionApi;
  onSessionReady: (paneId: string, sessionId: string) => void;
  onClose: (paneId: string) => void;
  onOpenInNewWindow: () => void;
  /** 内容区右键菜单回调（会话启动后由上层注入当前会话） */
  onContextMenu?: TerminalPaneContextMenuHandler;
  /** 会话退出后重启回调（10s 延迟自动触发） */
  onRestartRequest?: () => void;
}

/** 终端 Pane */
export const TerminalPane = memo<TerminalPaneProps>(({
  pane,
  contentWidth,
  contentHeight,
  showHeader = true,
  canClose = true,
  highlighted = false,
  socketApi,
  onSessionReady,
  onClose,
  onOpenInNewWindow,
  onContextMenu,
  onRestartRequest,
}) => {
  // Pane 内容区域尺寸
  const { width, height, ref } = useResizeDetector();

  // 处理会话就绪
  const handleSessionReady = useCallback(
    (sessionId: string) => {
      onSessionReady(pane.id, sessionId);
    },
    [onSessionReady, pane.id],
  );

  // 处理关闭 Pane
  const handleClose = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      onClose(pane.id);
    },
    [onClose, pane.id],
  );

  // 阻止 Pane 操作按钮事件冒泡
  const handleActionEvent = useCallback((event: React.SyntheticEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
  }, []);

  // 处理新窗口打开
  const handleOpenInNewWindow = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      handleActionEvent(event);
      onOpenInNewWindow();
    },
    [handleActionEvent, onOpenInNewWindow],
  );

  // 处理内容区右键菜单（注入当前会话 sessionId 与 socket 能力）
  const handleContentContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      onContextMenu?.(event, pane.sessionId, socketApi);
    },
    [onContextMenu, pane.sessionId, socketApi],
  );

  return (
    <PaneWrapper $highlighted={highlighted}>
      {showHeader ? (
        <PaneHeader className="terminal-pane-drag-handle">
          <PaneTitle>{pane.title}</PaneTitle>
          <PaneActions
            className="terminal-pane-actions"
            onPointerDown={handleActionEvent}
            onMouseDown={handleActionEvent}
            onContextMenu={handleActionEvent}
          >
            <Button
              size="small"
              type="text"
              title="新建终端"
              onPointerDown={handleActionEvent}
              onMouseDown={handleActionEvent}
              onContextMenu={handleActionEvent}
              onClick={handleOpenInNewWindow}
            >
              新建
            </Button>
            {canClose ? (
              <Button
                size="small"
                danger
                type="text"
                title="关闭"
                onPointerDown={handleActionEvent}
                onMouseDown={handleActionEvent}
                onContextMenu={handleActionEvent}
                onClick={handleClose}
              >
                关闭
              </Button>
            ) : null}
          </PaneActions>
        </PaneHeader>
      ) : null}
      <PaneContent ref={ref} onContextMenu={handleContentContextMenu}>
        <TerminalSessionView
          key={`${pane.id}-${pane.sessionVersion || 0}`}
          sessionId={pane.sessionId}
          path={pane.path}
          sessionVersion={pane.sessionVersion}
          contentWidth={width || contentWidth}
          contentHeight={height || contentHeight}
          socketApi={socketApi}
          onSessionReady={handleSessionReady}
          onRestartRequest={onRestartRequest}
        />
      </PaneContent>
    </PaneWrapper>
  );
});

TerminalPane.displayName = 'TerminalPane';

// Pane 容器
const PaneWrapper = styled.div<{ $highlighted: boolean }>`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: #0c0c0c;
  border: 1px solid ${(props) => (props.$highlighted ? Color.Primary : Color.EdgeWhiteAlpha12)};
  border-radius: 8px;
  box-shadow: ${(props) => (props.$highlighted ? `0 0 0 2px ${Color.PrimaryAlpha}` : 'none')};
  animation: ${(props) => (props.$highlighted ? 'terminal-grid-pane-flash 0.9s ease' : 'none')};

  @keyframes terminal-grid-pane-flash {
    0%, 100% {
      border-color: ${Color.EdgeWhiteAlpha12};
      box-shadow: none;
    }

    35%, 70% {
      border-color: ${Color.Primary};
      box-shadow: 0 0 0 2px ${Color.PrimaryAlpha};
    }
  }
`;

// Pane 标题栏
const PaneHeader = styled.div`
  height: 32px;
  padding: 0 8px 0 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  cursor: move;
  background-color: ${Color.EdgePanelBackground};
  border-bottom: 1px solid ${Color.EdgeWhiteAlpha08};
`;

// Pane 标题
const PaneTitle = styled.div`
  font-size: 12px;
  color: ${Color.EdgeWhiteAlpha90};
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

// Pane 操作区
const PaneActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;

  .ant-btn-text {
    color: ${Color.EdgeWhiteAlpha82};
  }

  .ant-btn-text:hover {
    color: ${Color.White};
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

// Pane 内容区
const PaneContent = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
`;
