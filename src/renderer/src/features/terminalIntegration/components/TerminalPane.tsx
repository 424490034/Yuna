import { memo, useCallback } from 'react';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import { Button } from 'antd';
import { Color } from '../../../styles/Color';
import { TerminalSessionView } from './TerminalSessionView';
import { AiFloatingButton } from '../../../components/ai/base/AiFloatingButton';
import type { TerminalPaneInfo } from '../types/terminalPane';
import type { TerminalReadyHandle } from '../../../components/Terminal';

// 终端 Pane 属性
interface TerminalPaneProps {
  pane: TerminalPaneInfo;
  contentWidth?: number;
  contentHeight?: number;
  showHeader?: boolean;
  canClose?: boolean;
  highlighted?: boolean;
  openingInNewWindow?: boolean;
  onSessionReady: (paneId: string, sessionId: string) => void;
  onClose: (paneId: string) => void;
  onOpenInNewWindow: () => void;
  // info AI 终端就绪回调
  onTerminalReady?: (paneId: string, handle: TerminalReadyHandle) => void;
  // info AI 按钮是否显示
  showAiButton?: boolean;
  // info AI 面板是否激活（当前窗格的 AI 正在抽屉中展示）
  isAiActive?: boolean;
  // info AI 按钮点击回调
  onAiToggle?: () => void;
  // info 会话退出后重启回调（3s 延迟自动触发）
  onRestartRequest?: () => void;
}

// 终端 Pane
export const TerminalPane = memo<TerminalPaneProps>(({
  pane,
  contentWidth,
  contentHeight,
  showHeader = true,
  canClose = true,
  highlighted = false,
  openingInNewWindow = false,
  onSessionReady,
  onClose,
  onOpenInNewWindow,
  onTerminalReady,
  showAiButton = false,
  isAiActive = false,
  onAiToggle,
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

  // info 处理终端就绪（AI IPC 桥）
  const handleTerminalReady = useCallback(
    (handle: TerminalReadyHandle) => {
      onTerminalReady?.(pane.id, handle);
    },
    [onTerminalReady, pane.id],
  );

  // 处理关闭 Pane
  const handleClose = useCallback((event: React.MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onClose(pane.id);
  }, [onClose, pane.id]);

  // 阻止 Pane 操作按钮事件冒泡
  const handleActionEvent = useCallback((event: React.SyntheticEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
  }, []);

  // 处理新窗口打开
  const handleOpenInNewWindow = useCallback((event: React.MouseEvent<HTMLElement>) => {
    handleActionEvent(event);
    onOpenInNewWindow();
  }, [handleActionEvent, onOpenInNewWindow]);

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
            {showAiButton && onAiToggle ? (
              <AiFloatingButton
                active={isAiActive}
                onClick={onAiToggle}
                tooltip="终端 AI 助手"
              />
            ) : null}
            <Button
              size="small"
              type="text"
              loading={openingInNewWindow}
              disabled={openingInNewWindow}
              title={openingInNewWindow ? '正在新建子窗口' : '新建子窗口'}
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
      <PaneContent ref={ref}>
        <TerminalSessionView
          key={`${pane.id}-${pane.sessionVersion || 0}`}
          sessionId={pane.sessionId}
          path={pane.path}
          order={pane.order}
          autoExec={pane.autoExec}
          sessionVersion={pane.sessionVersion}
          contentWidth={width || contentWidth}
          contentHeight={height || contentHeight}
          onSessionReady={handleSessionReady}
          onTerminalReady={onTerminalReady ? handleTerminalReady : undefined}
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
