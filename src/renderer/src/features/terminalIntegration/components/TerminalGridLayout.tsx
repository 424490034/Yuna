import React, { memo, useCallback, useMemo } from 'react';
import RGL, { WidthProvider } from 'react-grid-layout';
import styled from 'styled-components';
import { TerminalPane } from './TerminalPane';
import { TerminalPaneContextMenu } from './TerminalPaneContextMenu';
import type {
  TerminalPaneInfo,
  TerminalProjectOption,
} from '../types/terminalPane';
import type { TerminalReadyHandle } from '../../../components/Terminal';
import {
  TERMINAL_GRID_COLS,
  TERMINAL_GRID_ROWS,
} from '../utils/terminalPane';

// Grid 布局组件
const ReactGridLayout = WidthProvider(RGL);

// Grid 横向间距
const TERMINAL_GRID_MARGIN_X = 8;

// Grid 纵向间距
const TERMINAL_GRID_MARGIN_Y = 8;

// Grid 最小宽度
const TERMINAL_GRID_MIN_WIDTH = 3;

// Grid 最小高度
const TERMINAL_GRID_MIN_HEIGHT = 3;

// Grid 布局属性
interface TerminalGridLayoutProps {
  panes: TerminalPaneInfo[];
  gridLayout: RGL.Layout[];
  contentWidth?: number;
  contentHeight?: number;
  highlightedPaneId?: string;
  onGridLayoutChange: (layout: RGL.Layout[]) => void;
  onSessionReady: (paneId: string, sessionId: string) => void;
  onClosePane: (paneId: string) => void;
  projectOptions: TerminalProjectOption[];
  onAddPane: () => void;
  onImportProject: (paneId: string, project: TerminalProjectOption) => void;
  onRunProjectOrder: (paneId: string, order: string, title?: string) => void;
  onResetLayout: () => void;
  // info AI 终端就绪回调
  onTerminalReady?: (paneId: string, handle: TerminalReadyHandle) => void;
  // info AI 按钮是否显示（Grid 模式各窗格独立显示 AI 按钮）
  showAiButton?: boolean;
  // info 获取指定窗格的 AI 激活状态
  isAiActiveForPane?: (paneId: string) => boolean;
  // info AI 按钮点击回调（接收 paneId）
  onAiToggleForPane?: (paneId: string) => void;
  // info 会话退出后重启回调（3s 延迟自动触发，接收 paneId 由 Grid 布局注入）
  onRestartRequest?: (paneId: string) => void;
}

// 终端 Grid 布局
export const TerminalGridLayout = memo<TerminalGridLayoutProps>(({
  panes,
  gridLayout,
  contentWidth,
  contentHeight,
  highlightedPaneId,
  onGridLayoutChange,
  onSessionReady,
  onClosePane,
  projectOptions,
  onAddPane,
  onImportProject,
  onRunProjectOrder,
  onResetLayout,
  onTerminalReady,
  showAiButton = false,
  isAiActiveForPane,
  onAiToggleForPane,
  onRestartRequest,
}) => {
  // Grid 行高
  const rowHeight = useMemo(() => {
    const safeHeight = contentHeight || 600;
    const totalMarginHeight = TERMINAL_GRID_MARGIN_Y * (TERMINAL_GRID_ROWS - 1);
    const availableHeight = Math.max(TERMINAL_GRID_ROWS, safeHeight - totalMarginHeight);

    return Math.floor(availableHeight / TERMINAL_GRID_ROWS);
  }, [contentHeight]);

  // 限制 Grid 布局在可视行列范围内
  const handleGridLayoutChange = useCallback((layout: RGL.Layout[]) => {
    const nextLayout = layout.map((item) => {
      const width = Math.min(
        Math.max(item.w, item.minW || TERMINAL_GRID_MIN_WIDTH),
        TERMINAL_GRID_COLS,
      );
      const height = Math.min(
        Math.max(item.h, item.minH || TERMINAL_GRID_MIN_HEIGHT),
        TERMINAL_GRID_ROWS,
      );
      const maxX = Math.max(0, TERMINAL_GRID_COLS - width);
      const maxY = Math.max(0, TERMINAL_GRID_ROWS - height);

      return {
        ...item,
        x: Math.min(Math.max(0, item.x), maxX),
        y: Math.min(Math.max(0, item.y), maxY),
        w: width,
        h: height,
      };
    });

    onGridLayoutChange(nextLayout);
  }, [onGridLayoutChange]);

  return (
    <GridLayoutWrapper>
      <ReactGridLayout
        cols={TERMINAL_GRID_COLS}
        compactType={null}
        draggableCancel=".xterm, .terminal-pane-actions, button"
        draggableHandle=".terminal-pane-drag-handle"
        isBounded
        isDraggable
        isResizable
        containerPadding={[0, 0]}
        layout={gridLayout}
        margin={[TERMINAL_GRID_MARGIN_X, TERMINAL_GRID_MARGIN_Y]}
        maxRows={TERMINAL_GRID_ROWS}
        onLayoutChange={handleGridLayoutChange}
        preventCollision={false}
        resizeHandles={['s', 'w', 'e', 'n', 'sw', 'nw', 'se', 'ne']}
        rowHeight={rowHeight}
        useCSSTransforms
      >
        {panes.map((pane) => (
          <GridItemWrapper key={pane.id}>
            <TerminalPaneContextMenu
              paneId={pane.id}
              projectOptions={projectOptions}
              pane={pane}
              canClose={panes.length > 1}
              onAddPane={onAddPane}
              onImportProject={onImportProject}
              onRunProjectOrder={onRunProjectOrder}
              onResetLayout={onResetLayout}
              onClosePane={onClosePane}
            >
              <GridItemContent>
                <TerminalPane
                  pane={pane}
                  contentWidth={contentWidth}
                  contentHeight={contentHeight}
                  canClose={panes.length > 1}
                  highlighted={pane.id === highlightedPaneId}
                  onSessionReady={onSessionReady}
                  onClose={onClosePane}
                  onOpenInNewWindow={() => onAddPane()}
                  onTerminalReady={onTerminalReady}
                  showAiButton={showAiButton}
                  isAiActive={isAiActiveForPane?.(pane.id) ?? false}
                  onAiToggle={onAiToggleForPane ? () => onAiToggleForPane(pane.id) : undefined}
                  onRestartRequest={onRestartRequest ? () => onRestartRequest(pane.id) : undefined}
                />
              </GridItemContent>
            </TerminalPaneContextMenu>
          </GridItemWrapper>
        ))}
      </ReactGridLayout>
    </GridLayoutWrapper>
  );
});

TerminalGridLayout.displayName = 'TerminalGridLayout';

// Grid 布局容器
const GridLayoutWrapper = styled.div`
  width: 100%;
  height: 100%;
  padding: 0 8px;
  overflow: visible;

  .react-grid-layout {
    height: 100%;
    overflow: visible;
  }

  .react-grid-item {
    overflow: visible;
  }

  .react-grid-item.react-grid-placeholder {
    background: rgba(22, 119, 255, 0.28);
    border-radius: 6px;
  }

  .react-grid-item > .react-resizable-handle {
    z-index: 20;
    visibility: visible;
    background-image: none;
  }

  .react-grid-item > .react-resizable-handle::before {
    content: '';
    position: absolute;
    inset: 5px;
    border-radius: 999px;
    background: rgba(10, 132, 255, 0.72);
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.28);
    opacity: 0;
    transition: opacity 0.16s ease;
  }

  .react-grid-item > .react-resizable-handle:hover::before {
    opacity: 1;
  }
`;

// Grid 单项容器
const GridItemWrapper = styled.div`
  width: 100%;
  height: 100%;
`;

// Grid 单项菜单触发容器
const GridItemContent = styled.div`
  width: 100%;
  height: 100%;
`;
