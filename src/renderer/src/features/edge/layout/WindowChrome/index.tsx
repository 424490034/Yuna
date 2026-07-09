import React, { memo, useCallback } from 'react';
import { useDispatch } from 'react-redux';
import styled from 'styled-components';
import { Icon } from '../../../../components/General';
import { Color } from '../../../../styles/Color';
import { BrowserTab } from '../../types';
import { TabBar } from '../../components/BrowserTab/TabBar';
import { WINDOW_CHROME_CONFIG } from '../../consts/tabConfig';
import { WindowControls } from './WindowControls';
import { ResizeHandles } from './ResizeHandles';

/**
 * 窗口标题栏组件属性
 */
interface WindowChromeProps {
  /** 应用 action */
  app?: string;

  /** 应用图标 */
  icon?: string;

  /** 窗口尺寸状态 */
  size?: string;

  /** 应用名称 */
  name?: string;

  /** 是否反色 */
  invert?: boolean;

  /** 标签页列表 */
  tabs: BrowserTab[];

  /** 切换标签页 */
  onSwitchTab: (tabId: string) => void;

  /** 关闭标签页 */
  onCloseTab: (tabId: string) => void;

  /** 创建标签页 */
  onCreateTab: () => void;

  /** 打开 Edge 设置 */
  onOpenSettings: () => void;

  /** 工具栏右侧附加操作（插槽） */
  toolbarSlot?: React.ReactNode;
}

/**
 * 拖拽状态
 */
interface DragState {
  /** 拖拽初始位置 */
  position: [number, number];

  /** 拖拽初始尺寸 */
  dimension: [number, number];

  /** 鼠标初始位置 */
  mouse: [number, number];

  /** 目标窗口元素 */
  target: HTMLElement | null;

  /** 操作类型 */
  operation: number;

  /** 缩放方向 */
  vector: [number, number];
}

/**
 * 标题栏容器
 */
const ChromeWrapper = styled.div`
  display: flex;
  align-items: center;
  height: ${WINDOW_CHROME_CONFIG.HEIGHT}px;
  padding: ${WINDOW_CHROME_CONFIG.PADDING};
  background-color: ${Color.EdgeChromeBackground};
  border-radius: 12px 12px 0 0;
  gap: 8px;
  flex-shrink: 0;
`;

/**
 * 应用拖拽区域
 */
const AppDragArea = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  color: ${Color.White};
  cursor: move;
  flex-shrink: 0;
`;

/**
 * 标签页容器
 */
const TabChromeArea = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: calc(100% - 220px);
  flex-shrink: 1;
  height: 100%;
`;

/**
 * 空白拖拽区域
 */
const EmptyDragArea = styled.div`
  min-width: 32px;
  height: 100%;
  cursor: move;
  flex: 1;
`;

/**
 * 窗口标题栏组件
 */
export const WindowChrome = memo<WindowChromeProps>(
  ({ app, icon, size, invert, tabs, onSwitchTab, onCloseTab, onCreateTab, onOpenSettings, toolbarSlot }) => {
    /** Redux dispatch */
    const dispatch = useDispatch();

    /** 拖拽状态 */
    const dragStateRef = React.useRef<DragState>({
      position: [0, 0],
      dimension: [0, 0],
      mouse: [0, 0],
      target: null,
      operation: 0,
      vector: [0, 0],
    });

    /** 窗口置顶 */
    const handleFront = useCallback(() => {
      if (!app) {
        return;
      }

      dispatch({
        type: app,
        payload: 'front',
      });
    }, [app, dispatch]);

    /** 设置窗口位置 */
    const setPosition = useCallback((top: number, left: number) => {
      const target = dragStateRef.current.target;

      if (!target) {
        return;
      }

      target.style.top = `${top}px`;
      target.style.left = `${left}px`;
    }, []);

    /** 设置窗口尺寸 */
    const setDimension = useCallback((height: number, width: number) => {
      const target = dragStateRef.current.target;

      if (!target) {
        return;
      }

      target.style.height = `${height}px`;
      target.style.width = `${width}px`;
    }, []);

    /** 拖拽移动中 */
    const handleDragging = useCallback(
      (event: MouseEvent) => {
        event.preventDefault();
        const state = dragStateRef.current;

        if (!state.target) {
          return;
        }

        let top = state.position[0] + event.clientY - state.mouse[0];
        let left = state.position[1] + event.clientX - state.mouse[1];
        let height =
          state.dimension[0] +
          state.vector[0] * (event.clientY - state.mouse[0]);
        let width =
          state.dimension[1] +
          state.vector[1] * (event.clientX - state.mouse[1]);

        if (state.operation === 0) {
          setPosition(top, left);
          return;
        }

        height = Math.max(height, 320);
        width = Math.max(width, 320);
        top =
          state.position[0] +
          Math.min(state.vector[0], 0) * (height - state.dimension[0]);
        left =
          state.position[1] +
          Math.min(state.vector[1], 0) * (width - state.dimension[1]);
        setPosition(top, left);
        setDimension(height, width);
      },
      [setDimension, setPosition],
    );

    /** 拖拽结束 */
    const handleDragEnd = useCallback(() => {
      document.onmouseup = null;
      document.onmousemove = null;
      const target = dragStateRef.current.target;

      if (!target || !app) {
        return;
      }

      target.classList.remove('notrans');
      target.classList.remove('z9900');
      dispatch({
        type: app,
        payload: 'resize',
        dim: {
          width: getComputedStyle(target).width,
          height: getComputedStyle(target).height,
          top: getComputedStyle(target).top,
          left: getComputedStyle(target).left,
        },
      });
    }, [app, dispatch]);

    /** 拖拽开始 */
    const handleDragStart = useCallback(
      (event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        handleFront();

        const operation = Number(event.currentTarget.dataset.op ?? '0');
        const vectorText = event.currentTarget.dataset.vec ?? '0,0';
        const vector = vectorText.split(',').map(Number) as [number, number];
        const target = event.currentTarget.closest(
          '.floatTab',
        ) as HTMLElement | null;

        if (!target) {
          return;
        }

        target.classList.add('notrans');
        target.classList.add('z9900');
        dragStateRef.current = {
          position: [target.offsetTop, target.offsetLeft],
          dimension: [
            parseFloat(getComputedStyle(target).height.replace('px', '')),
            parseFloat(getComputedStyle(target).width.replace('px', '')),
          ],
          mouse: [event.clientY, event.clientX],
          target,
          operation,
          vector,
        };
        document.onmouseup = handleDragEnd;
        document.onmousemove = handleDragging;
      },
      [handleDragEnd, handleDragging, handleFront],
    );

    return (
      <>
        <ChromeWrapper className="toolbar">
          <AppDragArea
            onClick={handleFront}
            onMouseDown={handleDragStart}
            data-op="0"
          >
            <Icon src={icon} width={14} />
          </AppDragArea>
          <TabChromeArea>
            <TabBar
              tabs={tabs}
              onSwitchTab={onSwitchTab}
              onCloseTab={onCloseTab}
              onCreateTab={onCreateTab}
              compact
            />
          </TabChromeArea>
          <EmptyDragArea
            onClick={handleFront}
            onMouseDown={handleDragStart}
            data-op="0"
          />
          {toolbarSlot}
          <WindowControls
            app={app}
            size={size}
            invert={invert}
            onOpenSettings={onOpenSettings}
          />
        </ChromeWrapper>
        <ResizeHandles onMouseDown={handleDragStart} />
      </>
    );
  },
);

WindowChrome.displayName = 'WindowChrome';
