import { memo, useCallback } from 'react';
import {
  AppstoreOutlined,
  BarsOutlined,
  CloseOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import type {
  TerminalIntegrationLayoutMode,
  TerminalPaneInfo,
} from '../types/terminalPane';

/** 终端标题栏属性 */
type TerminalTitleBarProps = {
  layoutMode: TerminalIntegrationLayoutMode;
  panes: TerminalPaneInfo[];
  activePaneId: string;
  highlightedPaneId?: string;
  onActivePaneChange: (paneId: string) => void;
  onClosePane: (paneId: string) => void;
  onLayoutModeChange: (mode: TerminalIntegrationLayoutMode) => void;
  onAddPane: () => void;
};

/** 终端标题栏（标签页 + 布局切换 + 新增） */
export const TerminalTitleBar = memo<TerminalTitleBarProps>(({
  layoutMode,
  panes,
  activePaneId,
  highlightedPaneId,
  onActivePaneChange,
  onClosePane,
  onLayoutModeChange,
  onAddPane,
}) => {
  // 处理终端标签点击
  const handlePaneTabClick = useCallback(
    (paneId: string) => {
      onActivePaneChange(paneId);
    },
    [onActivePaneChange],
  );

  // 处理终端标签关闭
  const handlePaneTabClose = useCallback(
    (paneId: string) => {
      onClosePane(paneId);
    },
    [onClosePane],
  );

  // 切换为 Tab 布局
  const handleUseTabLayout = useCallback(() => {
    onLayoutModeChange('tab');
  }, [onLayoutModeChange]);

  // 切换为 Grid 布局
  const handleUseGridLayout = useCallback(() => {
    onLayoutModeChange('grid');
  }, [onLayoutModeChange]);

  return (
    <TitleBarWrapper>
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
    </TitleBarWrapper>
  );
});

TerminalTitleBar.displayName = 'TerminalTitleBar';

// 标题栏容器
const TitleBarWrapper = styled.div`
  height: 40px;
  display: flex;
  align-items: center;
  background-color: ${Color.EdgeChromeBackground};
  color: ${Color.White};
  flex-shrink: 0;
`;

// 终端标签区域
const TabArea = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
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
  padding: 0 8px;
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
