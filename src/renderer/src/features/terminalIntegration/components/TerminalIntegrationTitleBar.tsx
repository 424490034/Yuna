import { memo, useCallback } from 'react';
import { AppstoreOutlined, BarsOutlined, CloseOutlined, PlusOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Icon } from '../../../components/General';
import { AiFloatingButton } from '../../../components/ai/base/AiFloatingButton';
import { Color } from '../../../styles/Color';
import type {
  TerminalIntegrationLayoutMode,
  TerminalPaneInfo,
} from '../types/terminalPane';

// 终端集成标题栏属性
type TerminalIntegrationTitleBarProps = {
  isMaximized: boolean;
  layoutMode: TerminalIntegrationLayoutMode;
  panes: TerminalPaneInfo[];
  activePaneId: string;
  highlightedPaneId?: string;
  onActivePaneChange: (paneId: string) => void;
  onClosePane: (paneId: string) => void;
  onLayoutModeChange: (mode: TerminalIntegrationLayoutMode) => void;
  onAddPane: () => void;
  onMaximizedChange: (maximized: boolean) => void;
  // info AI 面板是否可见
  aiPanelVisible?: boolean;
  // info 切换 AI 面板回调
  onAiPanelToggle?: () => void;
};

export const TerminalIntegrationTitleBar = memo<TerminalIntegrationTitleBarProps>(({
  isMaximized,
  layoutMode,
  panes,
  activePaneId,
  highlightedPaneId,
  onActivePaneChange,
  onClosePane,
  onLayoutModeChange,
  onAddPane,
  onMaximizedChange,
  aiPanelVisible,
  onAiPanelToggle,
}) => {
  // 处理终端标签点击
  const handlePaneTabClick = useCallback((paneId: string) => {
    onActivePaneChange(paneId);
  }, [onActivePaneChange]);

  // 处理终端标签关闭
  const handlePaneTabClose = useCallback((paneId: string) => {
    onClosePane(paneId);
  }, [onClosePane]);

  // 切换为 Tab 布局
  const handleUseTabLayout = useCallback(() => {
    onLayoutModeChange('tab');
  }, [onLayoutModeChange]);

  // 切换为 Grid 布局
  const handleUseGridLayout = useCallback(() => {
    onLayoutModeChange('grid');
  }, [onLayoutModeChange]);

  // 最小化当前终端集成窗口
  const handleMinimize = useCallback(() => {
    void window.electron?.terminalIntegration.minimizeCurrentWindow();
  }, []);

  // 切换当前终端集成窗口最大化状态
  const handleToggleMaximize = useCallback(() => {
    void window.electron?.terminalIntegration
      .toggleMaximizeCurrentWindow()
      .then(onMaximizedChange);
  }, [onMaximizedChange]);

  // 关闭当前终端集成窗口
  const handleClose = useCallback(() => {
    void window.electron?.terminalIntegration.closeCurrentWindow();
  }, []);

  return (
    <TitleBarWrapper>
      <TitleArea>
        <Icon src="terminal" width={14} />
      </TitleArea>
      <TabArea>
        <PaneTabList role="tablist">
          {panes.map((pane) => (
            <PaneTabButton
              key={pane.id}
              $active={pane.id === activePaneId}
              $highlighted={pane.id === highlightedPaneId}
              aria-selected={pane.id === activePaneId}
              onClick={() => handlePaneTabClick(pane.id)}
              role="tab"
              title={layoutMode === 'tab' ? `切换到${pane.title}` : `定位${pane.title}`}
              type="button"
            >
              <PaneTabTitle>{pane.title}</PaneTabTitle>
              {panes.length > 1 ? (
                <PaneTabCloseButton
                  aria-label={`关闭${pane.title}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    handlePaneTabClose(pane.id);
                  }}
                  title={`关闭${pane.title}`}
                  type="button"
                >
                  <CloseOutlined style={{ fontSize: 10 }} />
                </PaneTabCloseButton>
              ) : null}
            </PaneTabButton>
          ))}
        </PaneTabList>
      </TabArea>
      <ToolbarArea>
        {/* AI 面板切换按钮（仅 Tab 模式显示，Grid 模式 AI 按钮下放到每个 TerminalPane） */}
        {onAiPanelToggle && layoutMode === 'tab' && (
          <AiFloatingButton
            active={!!aiPanelVisible}
            onClick={onAiPanelToggle}
            tooltip="终端 AI 助手"
          />
        )}
        <ToolButton
          $active={layoutMode === 'tab'}
          aria-label="切换为 Tab 模式"
          aria-pressed={layoutMode === 'tab'}
          onClick={handleUseTabLayout}
          title="切换为 Tab 模式"
          type="button"
        >
          <BarsOutlined />
        </ToolButton>
        <ToolButton
          $active={layoutMode === 'grid'}
          aria-label="切换为 Grid 模式"
          aria-pressed={layoutMode === 'grid'}
          onClick={handleUseGridLayout}
          title="切换为 Grid 模式"
          type="button"
        >
          <AppstoreOutlined />
        </ToolButton>
        <ToolButton
          $active={false}
          aria-label="新增终端"
          onClick={onAddPane}
          title="新增终端"
          type="button"
        >
          <PlusOutlined />
        </ToolButton>
      </ToolbarArea>
      <DragSpace />
      <ControlArea>
        <ControlButton type="button" onClick={handleMinimize} title="最小化">
          <Icon invert pr src="minimize" ui width={12} />
        </ControlButton>
        <ControlButton type="button" onClick={handleToggleMaximize} title={isMaximized ? '还原' : '最大化'}>
          <Icon invert pr src={isMaximized ? 'maximize' : 'maxmin'} ui width={12} />
        </ControlButton>
        <ControlButton type="button" $danger onClick={handleClose} title="关闭">
          <Icon invert pr src="close" ui width={14} />
        </ControlButton>
      </ControlArea>
    </TitleBarWrapper>
  );
});

TerminalIntegrationTitleBar.displayName = 'TerminalIntegrationTitleBar';

const TitleBarWrapper = styled.div`
  height: 40px;
  display: flex;
  align-items: center;
  background-color: ${Color.EdgeChromeBackground};
  color: ${Color.White};
  flex-shrink: 0;
  -webkit-app-region: drag;
`;

const TitleArea = styled.div`
  width: 32px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

// 终端标签区域
const TabArea = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: calc(100% - 380px);
  flex-shrink: 1;
  -webkit-app-region: no-drag;
`;

// 终端标签列表
const PaneTabList = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  min-width: 0;
  max-width: 100%;

  &::-webkit-scrollbar {
    height: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background-color: ${Color.EdgeWhiteAlpha20};
    border-radius: 2px;
  }

  &::-webkit-scrollbar-track {
    background-color: transparent;
  }
`;

// 终端标签按钮
const PaneTabButton = styled.button<{ $active: boolean; $highlighted: boolean }>`
  min-width: 112px;
  max-width: 180px;
  height: 30px;
  padding: 0 8px 0 10px;
  border: none;
  border-radius: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  color: ${Color.White};
  background-color: ${(props) => (props.$active ? Color.EdgeToolbarBackground : 'transparent')};
  box-shadow: ${(props) => (props.$highlighted ? `0 0 0 2px ${Color.Primary} inset` : 'none')};
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
  animation: ${(props) => (props.$highlighted ? 'terminal-pane-flash 0.9s ease' : 'none')};
  -webkit-app-region: no-drag;

  &:hover {
    background-color: ${(props) => (props.$active ? Color.EdgeToolbarBackground : Color.EdgeWhiteAlpha06)};
  }

  @keyframes terminal-pane-flash {
    0%, 100% {
      box-shadow: none;
    }

    35%, 70% {
      box-shadow: 0 0 0 2px ${Color.Primary} inset;
    }
  }
`;

// 终端标签标题
const PaneTabTitle = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 12px;
  text-align: left;
`;

// 终端标签关闭按钮
const PaneTabCloseButton = styled.button`
  width: 16px;
  height: 16px;
  border: none;
  border-radius: 4px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  color: ${Color.White};
  background-color: transparent;
  opacity: 0;
  transition: opacity 0.2s ease, background-color 0.2s ease;

  ${PaneTabButton}:hover & {
    opacity: 1;
  }

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

// 标题栏工具区域
const ToolbarArea = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
`;

// 标题栏工具按钮
const ToolButton = styled.button<{ $active: boolean }>`
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: ${Color.White};
  background-color: ${(props) => (props.$active ? Color.EdgeWhiteAlpha18 : 'transparent')};
  transition: background-color 0.2s ease;

  &:hover {
    background-color: ${(props) => (props.$active ? Color.EdgeWhiteAlpha20 : Color.EdgeWhiteAlpha10)};
  }
`;

const DragSpace = styled.div`
  min-width: 32px;
  height: 100%;
  flex: 1;
`;

const ControlArea = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
`;

const ControlButton = styled.button<{ $danger?: boolean }>`
  width: 46px;
  height: 100%;
  border: none;
  padding: 0;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: ${Color.White};
  background: transparent;
  transition: background-color 0.2s ease;

  &:hover {
    background-color: ${(props) => (props.$danger ? 'rgba(255, 0, 0, 0.8)' : 'rgba(136, 136, 136, 0.2)')};
  }
`;
