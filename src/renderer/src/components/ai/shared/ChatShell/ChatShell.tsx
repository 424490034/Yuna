// info ChatShell - 三栏布局 Shell 组件
// info 左侧会话列表 + 中心聊天区 + 右侧面板，支持拖拽宽度调整和持久化

import React, { useCallback, useMemo, useState, type ReactNode } from 'react';
import styled from 'styled-components';
import { useLatestStorageValue } from '../../../../hooks/useLatestStorageValue';
import { useResizeDrag } from './useResizeDrag';
import {
  SIDEBAR_PANE_MIN_WIDTH,
  SIDEBAR_PANE_MAX_WIDTH,
  SIDEBAR_PANE_DEFAULT_WIDTH,
  SIDEBAR_PANE_COLLAPSE_DRAG_THRESHOLD,
  RIGHT_PANE_MIN_WIDTH,
  RIGHT_PANE_MAX_WIDTH,
  RIGHT_PANE_DEFAULT_WIDTH,
  RIGHT_PANE_CLOSE_DRAG_OVERSHOOT,
  CENTER_MIN_WIDTH,
} from './paneLayout';

// info Shell 容器
const ShellContainer = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
  position: relative;
`;

// info 左侧面板容器
const SidebarPane = styled.div<{ $width: number; $open: boolean; $resizing: boolean }>`
  flex-shrink: 0;
  width: ${({ $open, $width }) => ($open ? `${$width}px` : '0px')};
  overflow: hidden;
  transition: ${({ $resizing }) => ($resizing ? 'none' : 'width 0.2s ease')};
  position: relative;
`;

// info 左侧面板拖拽手柄
const SidebarResizeHandle = styled.div`
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  cursor: col-resize;
  z-index: 10;
  flex-shrink: 0;

  &:hover {
    background: var(--primary-alpha, rgba(59, 130, 246, 0.3));
  }
`;

// info 左侧面板内容区
const SidebarContent = styled.div`
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
`;

// info 中心区域
const CenterPane = styled.div`
  flex: 1;
  min-width: ${CENTER_MIN_WIDTH}px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  position: relative;
`;

// info 右侧面板容器
const RightPane = styled.div<{ $width: number; $open: boolean; $resizing: boolean }>`
  flex-shrink: 0;
  width: ${({ $open, $width }) => ($open ? `${$width}px` : '0px')};
  overflow: hidden;
  transition: ${({ $resizing }) => ($resizing ? 'none' : 'width 0.2s ease')};
  position: relative;
`;

// info 右侧面板拖拽手柄
const RightPaneResizeHandle = styled.div`
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  cursor: col-resize;
  z-index: 10;
  flex-shrink: 0;

  &:hover {
    background: var(--primary-alpha, rgba(59, 130, 246, 0.3));
  }
`;

// info 右侧面板内容区
const RightPaneContent = styled.div`
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
`;

// info ChatShell Props
export interface ChatShellProps {
  // info 左侧面板内容
  sidebar?: ReactNode;
  // info 左侧面板是否展开（受控，不传则内部管理）
  sidebarOpen?: boolean;
  // info 左侧面板宽度变化回调
  onSidebarOpenChange?: (open: boolean) => void;
  // info 中心内容区
  center?: ReactNode;
  // info 右侧面板内容
  rightPane?: ReactNode;
  // info 右侧面板是否展开（受控，不传则内部管理）
  rightPaneOpen?: boolean;
  // info 右侧面板宽度变化回调
  onRightPaneOpenChange?: (open: boolean) => void;
  // info 是否禁用左侧面板（如 Edge 场景）
  disableSidebar?: boolean;
  // info 是否禁用右侧面板
  disableRightPane?: boolean;
  // info 存储键前缀（用于多场景隔离，如 'terminal' / 'wallpaper' / 'app'）
  storageKeyPrefix?: string;
}

/**
 * ChatShell - 三栏布局 Shell 组件。
 *
 * 布局结构：[左侧会话列表 | 拖拽手柄 | 中心聊天区 | 拖拽手柄 | 右侧面板]
 *
 * 特性：
 *   - 左右面板可独立展开/折叠
 *   - 拖拽手柄调整宽度，约束在 min/max 范围内
 *   - 宽度和开合状态通过 localStorage 持久化
 *   - 支持受控和非受控两种模式
 */
export const ChatShell: React.FC<ChatShellProps> = ({
  sidebar,
  sidebarOpen: sidebarOpenProp,
  onSidebarOpenChange,
  center,
  rightPane,
  rightPaneOpen: rightPaneOpenProp,
  onRightPaneOpenChange,
  disableSidebar = false,
  disableRightPane = false,
  storageKeyPrefix = 'CHAT_SHELL',
}) => {
  // info 构建存储键（带前缀，支持多场景隔离）
  const storageKeys = useMemo(
    () => ({
      sidebarWidth: `${storageKeyPrefix}_SIDEBAR_WIDTH`,
      sidebarOpen: `${storageKeyPrefix}_SIDEBAR_OPEN`,
      rightPaneWidth: `${storageKeyPrefix}_RIGHT_PANE_WIDTH`,
      rightPaneOpen: `${storageKeyPrefix}_RIGHT_PANE_OPEN`,
    }),
    [storageKeyPrefix],
  );

  // info 从 localStorage 读取持久化状态
  const [storedSidebarWidth, setStoredSidebarWidth] = useLatestStorageValue<number>(
    storageKeys.sidebarWidth,
    SIDEBAR_PANE_DEFAULT_WIDTH,
  );
  const [storedSidebarOpen, setStoredSidebarOpen] = useLatestStorageValue<boolean>(
    storageKeys.sidebarOpen,
    true,
  );
  const [storedRightPaneWidth, setStoredRightPaneWidth] = useLatestStorageValue<number>(
    storageKeys.rightPaneWidth,
    RIGHT_PANE_DEFAULT_WIDTH,
  );
  const [storedRightPaneOpen, setStoredRightPaneOpen] = useLatestStorageValue<boolean>(
    storageKeys.rightPaneOpen,
    false,
  );

  // info 拖拽期间的临时宽度状态
  const [sidebarLiveWidth, setSidebarLiveWidth] = useState<number | null>(null);
  const [rightPaneLiveWidth, setRightPaneLiveWidth] = useState<number | null>(null);
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const [rightPaneResizing, setRightPaneResizing] = useState(false);

  // info 实际宽度：拖拽中用 liveWidth，否则用 storedWidth
  const sidebarWidth = sidebarLiveWidth ?? storedSidebarWidth ?? SIDEBAR_PANE_DEFAULT_WIDTH;
  const rightPaneWidth = rightPaneLiveWidth ?? storedRightPaneWidth ?? RIGHT_PANE_DEFAULT_WIDTH;

  // info 受控/非受控模式处理
  const isSidebarOpen = disableSidebar ? false : (sidebarOpenProp ?? storedSidebarOpen ?? true);
  const isRightPaneOpen = disableRightPane ? false : (rightPaneOpenProp ?? storedRightPaneOpen ?? false);

  // info 左侧面板开合切换
  const handleSidebarToggle = useCallback(
    (open: boolean) => {
      if (onSidebarOpenChange) {
        onSidebarOpenChange(open);
      } else {
        setStoredSidebarOpen(open);
      }
    },
    [onSidebarOpenChange, setStoredSidebarOpen],
  );

  // info 右侧面板开合切换
  const handleRightPaneToggle = useCallback(
    (open: boolean) => {
      if (onRightPaneOpenChange) {
        onRightPaneOpenChange(open);
      } else {
        setStoredRightPaneOpen(open);
      }
    },
    [onRightPaneOpenChange, setStoredRightPaneOpen],
  );

  // info 获取 Shell 容器宽度（用于约束计算）
  const shellRef = React.useRef<HTMLDivElement>(null);

  // info 左侧面板拖拽
  const sidebarDrag = useResizeDrag({
    onMove: (clientX, _startX) => {
      const shell = shellRef.current;
      if (!shell) return;
      const paneLeft = shell.getBoundingClientRect().left;
      // info 计算新宽度 = 鼠标 X - 面板左边缘
      const nextWidth = clientX - paneLeft;
      // info 如果向左拖超过折叠阈值，则折叠
      if (nextWidth < SIDEBAR_PANE_MIN_WIDTH - SIDEBAR_PANE_COLLAPSE_DRAG_THRESHOLD) {
        setSidebarLiveWidth(0);
        return;
      }
      // info 约束在 min/max 范围内
      const clamped = Math.max(SIDEBAR_PANE_MIN_WIDTH, Math.min(SIDEBAR_PANE_MAX_WIDTH, nextWidth));
      setSidebarLiveWidth(clamped);
    },
    onEnd: () => {
      // info 拖拽结束，判断是否应该折叠
      if (sidebarLiveWidth !== null && sidebarLiveWidth < SIDEBAR_PANE_MIN_WIDTH) {
        handleSidebarToggle(false);
      } else if (sidebarLiveWidth !== null) {
        setStoredSidebarWidth(sidebarLiveWidth);
        handleSidebarToggle(true);
      }
      setSidebarLiveWidth(null);
      setSidebarResizing(false);
    },
    onStart: () => {
      setSidebarResizing(true);
    },
  });

  // info 右侧面板拖拽
  const rightPaneDrag = useResizeDrag({
    onMove: (clientX, _startX) => {
      const shell = shellRef.current;
      if (!shell) return;
      const paneRight = shell.getBoundingClientRect().right;
      // info 计算新宽度 = 面板右边缘 - 鼠标 X
      const nextWidth = paneRight - clientX;
      // info 如果向右拖超过关闭阈值，则关闭
      if (nextWidth < RIGHT_PANE_MIN_WIDTH - RIGHT_PANE_CLOSE_DRAG_OVERSHOOT) {
        setRightPaneLiveWidth(0);
        return;
      }
      // info 约束在 min/max 范围内
      const clamped = Math.max(RIGHT_PANE_MIN_WIDTH, Math.min(RIGHT_PANE_MAX_WIDTH, nextWidth));
      setRightPaneLiveWidth(clamped);
    },
    onEnd: () => {
      if (rightPaneLiveWidth !== null && rightPaneLiveWidth < RIGHT_PANE_MIN_WIDTH) {
        handleRightPaneToggle(false);
      } else if (rightPaneLiveWidth !== null) {
        setStoredRightPaneWidth(rightPaneLiveWidth);
        handleRightPaneToggle(true);
      }
      setRightPaneLiveWidth(null);
      setRightPaneResizing(false);
    },
    onStart: () => {
      setRightPaneResizing(true);
    },
  });

  return (
    <ShellContainer ref={shellRef}>
      {/* info 左侧会话列表面板 */}
      {!disableSidebar && (
        <SidebarPane $width={sidebarWidth} $open={isSidebarOpen} $resizing={sidebarResizing}>
          <SidebarContent>{sidebar}</SidebarContent>
          {isSidebarOpen && (
            <SidebarResizeHandle
              data-chat-shell-sidebar-resize-handle
              onMouseDown={sidebarDrag.handleMouseDown}
            />
          )}
        </SidebarPane>
      )}

      {/* info 中心聊天区 */}
      <CenterPane>{center}</CenterPane>

      {/* info 右侧面板 */}
      {!disableRightPane && (
        <RightPane $width={rightPaneWidth} $open={isRightPaneOpen} $resizing={rightPaneResizing}>
          {isRightPaneOpen && (
            <RightPaneResizeHandle
              data-chat-shell-right-pane-resize-handle
              onMouseDown={rightPaneDrag.handleMouseDown}
            />
          )}
          <RightPaneContent>{rightPane}</RightPaneContent>
        </RightPane>
      )}
    </ShellContainer>
  );
};
