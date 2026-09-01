// info ResizableAiDrawer — AI 对话抽屉公共壳（refactor-edge-agent-shared-base Task 7）
// info 职责：右侧抽屉壳（拖宽 + 宽度持久化 + 错误边界 + 全屏拖拽遮罩）
// info 内容由 children 注入（各 Feature 传 UnifiedAiChatPanel 及其 Provider）
// info 原样抽取 TerminalAiDrawer/WallpaperAiDrawer 的重复实现，零视觉变化

import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type JSX,
} from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { Storage } from '../../../../utils/storage';
import { useResizeDrag } from '../ChatShell/useResizeDrag';

// info 抽屉默认/最小/最大宽度（三壳现值一致）
export const DEFAULT_DRAWER_WIDTH = 360;
export const MIN_DRAWER_WIDTH = 280;
export const MAX_DRAWER_WIDTH = 720;

// info 抽屉根容器（暗色主题）
// info 宽度由 $panelWidth 动态控制（用户可拖动 ResizeHandle 调整）
const DrawerWrapper = styled.div<{
  $visible: boolean;
  $panelWidth: number;
  $isDragging: boolean;
}>`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background-color: ${Color.EdgePanelBackground};
  border-left: 1px solid ${Color.EdgeWhiteAlpha08};
  // info 拖动中禁用过渡动画 — 让宽度实时跟随鼠标，否则会有滞后感
  // info 关闭/打开抽屉时启用 0.25s 过渡 — 平滑动画
  transition: ${({ $isDragging }) =>
    $isDragging ? 'none' : 'width 0.25s ease'};
  width: ${({ $visible, $panelWidth }) =>
    $visible ? `${$panelWidth}px` : '0px'};
  flex-shrink: 0;
  position: relative;
`;

// info 拖拽遮罩 — 全屏覆盖（z-index 极高），阻止 webview 捕获鼠标事件
const DragOverlay = styled.div<{ $visible: boolean }>`
  display: ${({ $visible }) => ($visible ? 'block' : 'none')};
  position: fixed;
  inset: 0;
  z-index: 9999;
  background-color: transparent;
  cursor: col-resize;
  user-select: none;
`;

// info 抽屉内部内容容器 — 宽度跟随父容器（100%）
const DrawerContent = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
`;

// info 抽屉左边缘拖动分隔条 — hover 显示 grip icon，拖动中高亮品牌色
const DrawerResizeHandle = styled.div<{
  $visible: boolean;
  $isDragging: boolean;
}>`
  display: ${({ $visible }) => ($visible ? 'flex' : 'none')};
  position: absolute;
  top: 0;
  left: 0;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  background-color: transparent;
  z-index: 20;
  align-items: center;
  justify-content: center;
  transition: background-color 150ms ease;
  user-select: none;

  ${({ $isDragging }) =>
    $isDragging &&
    `
    background-color: ${Color.Primary};
    .resize-grip {
      opacity: 1 !important;
      background-color: ${Color.White} !important;
    }
  `}

  &:hover {
    background-color: ${Color.PrimaryAlpha};
  }

  &:hover .resize-grip {
    background-color: ${Color.White};
    opacity: 1;
  }

  .resize-grip {
    width: 2px;
    height: 28px;
    border-radius: 2px;
    background-color: ${Color.EdgeWhiteAlpha45};
    opacity: 0;
    transition: opacity 150ms ease, background-color 150ms ease;
    pointer-events: none;
  }
`;

// info React 错误边界 — 捕获子组件渲染错误，防止整个抽屉白屏
class DrawerErrorBoundary extends Component<
  { featureLabel: string; children: ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { featureLabel: string; children: ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error.message };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // info 打印到 console 便于排查（打包环境 DevTools 可能不显示错误）
    console.error(
      `[${this.props.featureLabel}] 渲染错误:`,
      error.message,
      errorInfo.componentStack,
    );
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: 16,
            color: '#ff4d4f',
            fontSize: 13,
            fontFamily: 'monospace',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
          }}
        >
          <strong>抽屉渲染错误:</strong>
          {'\n'}
          {this.state.errorMessage}
        </div>
      );
    }
    return this.props.children;
  }
}

// info 从 Storage 读取已保存的抽屉宽度（带回退兜底）
// info try-catch 保护：打包环境 localStorage 可能不可用
function loadSavedWidth(storageKey: string): number {
  try {
    const saved = Storage.get<number | undefined>(storageKey);
    if (typeof saved !== 'number' || Number.isNaN(saved)) {
      return DEFAULT_DRAWER_WIDTH;
    }
    return Math.max(
      MIN_DRAWER_WIDTH,
      Math.min(MAX_DRAWER_WIDTH, saved),
    );
  } catch {
    return DEFAULT_DRAWER_WIDTH;
  }
}

// info ResizableAiDrawer Props
interface ResizableAiDrawerProps {
  // info 宽度持久化 key（各 Feature 独立，如 terminal-ai-drawer-width）
  storageKey: string;
  // info 抽屉可见性（隐藏时宽度收为 0）
  visible: boolean;
  // info 错误边界日志标签（如 TerminalAiDrawer）
  featureLabel: string;
  // info 抽屉内容
  children: ReactNode;
}

// info AI 对话抽屉公共壳：拖宽 + 宽度持久化 + 错误边界
export function ResizableAiDrawer(
  props: ResizableAiDrawerProps,
): JSX.Element {
  const { storageKey, visible, featureLabel, children } = props;

  // info 抽屉宽度状态 — 初始值从 Storage 读取
  const [panelWidth, setPanelWidth] = useState<number>(() =>
    loadSavedWidth(storageKey),
  );
  // info 拖动状态 — 拖动中关闭过渡动画，让宽度实时跟随鼠标
  const [isDragging, setIsDragging] = useState(false);
  // info 拖动起始宽度（ref 避免闭包陈旧值）
  const dragStartWidthRef = useRef(0);

  // info 拖动过程 — 基于共享 useResizeDrag（抽屉在右侧，向左拖 → 宽度增加）
  const { handleMouseDown } = useResizeDrag({
    onStart: () => {
      dragStartWidthRef.current = panelWidth;
      setIsDragging(true);
    },
    onMove: (clientX: number, startX: number) => {
      const delta = startX - clientX;
      const clampedWidth = Math.max(
        MIN_DRAWER_WIDTH,
        Math.min(MAX_DRAWER_WIDTH, dragStartWidthRef.current + delta),
      );
      setPanelWidth(clampedWidth);
    },
    onEnd: () => setIsDragging(false),
  });

  // info 持久化抽屉宽度 — 仅在拖动结束（isDragging 由 true 转 false）时写入
  const prevIsDraggingRef = useRef(false);
  useEffect(() => {
    if (prevIsDraggingRef.current && !isDragging) {
      Storage.set(storageKey, panelWidth);
    }
    prevIsDraggingRef.current = isDragging;
  }, [panelWidth, isDragging, storageKey]);

  // info 可见性变化时禁用拖拽回调（隐藏状态下的无效交互防护）
  const handleWrapperMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (visible) {
        handleMouseDown(e);
      }
    },
    [visible, handleMouseDown],
  );

  return (
    <DrawerWrapper
      $visible={visible}
      $panelWidth={panelWidth}
      $isDragging={isDragging}
    >
      <DrawerErrorBoundary featureLabel={featureLabel}>
        {/* info 拖拽期间渲染全屏遮罩 — 阻止 webview 捕获鼠标事件 */}
        <DragOverlay $visible={isDragging} />
        <DrawerResizeHandle
          $visible={visible}
          $isDragging={isDragging}
          onMouseDown={handleWrapperMouseDown}
          title="拖动调整 AI 面板宽度"
        >
          <span className="resize-grip" />
        </DrawerResizeHandle>
        <DrawerContent>{children}</DrawerContent>
      </DrawerErrorBoundary>
    </DrawerWrapper>
  );
}
