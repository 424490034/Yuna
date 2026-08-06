// info Composer 编辑器框架尺寸管理 Hook
// info 参考 useComposerEditorFrameSizing 设计
// info 管理编辑器展开/折叠、拖拽调整高度、键盘调整高度等

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// info 编辑器展开/折叠最大高度 CSS 变量
export const COMPOSER_EDITOR_COLLAPSED_MAX_HEIGHT = 'max(220px, 40vh)';
export const COMPOSER_EDITOR_EXPANDED_MAX_HEIGHT = 'max(220px, 50vh)';
export const COMPOSER_EDITOR_COLLAPSED_MAX_HEIGHT_CLASS = 'max-h-[max(220px,40vh)]!';
export const COMPOSER_EDITOR_EXPANDED_MAX_HEIGHT_CLASS = 'max-h-[max(220px,50vh)]!';

// info 高度过渡动画时长（毫秒）
const COMPOSER_EDITOR_HEIGHT_TRANSITION_MS = 260;
// info 键盘调整步长（像素）
const COMPOSER_EDITOR_RESIZE_KEYBOARD_STEP = 16;

// info 编辑器框架尺寸选项
type ComposerEditorFrameSizingOptions = {
  // info 字体大小
  fontSize: number;
  // info 是否已展开
  isExpanded: boolean;
  // info 展开状态变更回调
  onExpandedChange: (expanded: boolean) => void;
  // info 聚焦编辑器
  focusEditor: () => void;
  // info 超时定时器（简化版 setTimeout）
  setTimeoutTimer: (key: string, callback: () => void, ms: number) => void;
};

// info 编辑器内容样式（含 CSS 变量）
type ComposerEditorContentStyle = React.CSSProperties & {
  // info 编辑器内边距
  '--composer-editor-padding': string;
  // info 编辑器最小高度
  '--composer-editor-min-height': string;
  // info 编辑器字体大小
  '--composer-editor-font-size': string;
  // info 编辑器行高
  '--composer-editor-line-height': string;
  // info 编辑器最大高度
  '--composer-editor-max-height': string;
  // info 编辑器溢出
  '--composer-editor-overflow-y': 'auto' | 'hidden';
  // info 编辑器高度
  '--composer-editor-height': 'auto' | '100%';
};

// info 编辑器元素内联样式字符串
const COMPOSER_EDITOR_ELEMENT_STYLE = [
  'max-height: var(--composer-editor-max-height) !important',
  'overflow-y: var(--composer-editor-overflow-y)',
  'height: var(--composer-editor-height)',
  'padding: var(--composer-editor-padding)',
].join('; ');

// info 获取编辑器最小高度（约 3 行，保证点击区域足够大）
export function getComposerEditorMinHeight(fontSize: number): number {
  return Math.ceil(fontSize * 1.4 * 3 + 6);
}

// info 获取紧凑编辑器最小高度（约 2 行）
export function getCompactComposerEditorMinHeight(fontSize: number): number {
  return Math.ceil(fontSize * 1.4 * 2 + 6);
}

// info 获取相对于视口的高度像素值
function getViewportRelativeHeightPx(minHeight: number, viewportRatio: number): number {
  return Math.max(minHeight, Math.round(window.innerHeight * viewportRatio));
}

// info 获取展开后的编辑器框架高度
function getExpandedEditorFrameHeightPx(editorMinHeight: number): number {
  return Math.max(editorMinHeight, getViewportRelativeHeightPx(220, 0.5));
}

// info 限制编辑器高度在 min/max 范围内
function clampComposerEditorHeightPx(height: number, minHeight: number, maxHeight: number): number {
  return Math.min(maxHeight, Math.max(minHeight, Math.round(height)));
}

// info 获取折叠状态下的编辑器框架高度
function getCollapsedEditorFrameHeightPx(frame: HTMLDivElement, editorMinHeight: number): number {
  const editorElement = frame.querySelector('.composer-tiptap') as HTMLElement | null;
  let contentHeight = frame.scrollHeight || editorMinHeight;
  const maxCollapsedHeight = getViewportRelativeHeightPx(220, 0.4);

  if (editorElement) {
    const previousHeight = editorElement.style.height;
    const previousMaxHeight = editorElement.style.maxHeight;

    try {
      editorElement.style.height = 'auto';
      editorElement.style.maxHeight = 'none';
      contentHeight = editorElement.scrollHeight || contentHeight;
    } finally {
      editorElement.style.height = previousHeight;
      editorElement.style.maxHeight = previousMaxHeight;
    }
  }

  return Math.max(editorMinHeight, Math.min(contentHeight, maxCollapsedHeight));
}

// info 获取编辑器内容样式
function getComposerEditorContentStyle(
  fontSize: number,
  isExpanded: boolean,
  manualEditorFrameHeight: number | null,
  compact = false,
): ComposerEditorContentStyle {
  const minHeight = compact
    ? getCompactComposerEditorMinHeight(fontSize)
    : getComposerEditorMinHeight(fontSize);
  const hasCustomHeight = isExpanded || manualEditorFrameHeight !== null;
  const isFixedHeight = compact || hasCustomHeight;
  const maxHeight = compact
    ? `${minHeight}px`
    : isExpanded
      ? COMPOSER_EDITOR_EXPANDED_MAX_HEIGHT
      : manualEditorFrameHeight !== null
        ? `${manualEditorFrameHeight}px`
        : COMPOSER_EDITOR_COLLAPSED_MAX_HEIGHT;

  return {
    height: compact ? minHeight : hasCustomHeight ? '100%' : undefined,
    minHeight,
    '--composer-editor-padding': compact ? '4px 10px' : '6px 12px 2px 12px',
    '--composer-editor-min-height': `${minHeight}px`,
    '--composer-editor-font-size': `${fontSize}px`,
    '--composer-editor-line-height': '1.4',
    '--composer-editor-max-height': maxHeight,
    '--composer-editor-overflow-y': compact ? 'hidden' : 'auto',
    '--composer-editor-height': isFixedHeight ? '100%' : 'auto',
  };
}

// info 简易 ResizeDrag Hook
function useResizeDragStub(options: {
  onMove: (moveEvent: MouseEvent) => void;
  cursor: string;
}) {
  const [isResizing, setIsResizing] = useState(false);
  const optionsRef = useRef(options);

  optionsRef.current = options;

  // info 开始拖拽调整
  const startResizing = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    setIsResizing(true);

    const handleMouseMove = (moveEvent: MouseEvent) => {
      optionsRef.current.onMove(moveEvent);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, []);

  return { isResizing, startResizing };
}

// info Composer 编辑器框架尺寸 Hook
export function useComposerEditorFrameSizing({
  fontSize,
  isExpanded,
  onExpandedChange,
  focusEditor,
  setTimeoutTimer,
}: ComposerEditorFrameSizingOptions) {
  const minHeight = getComposerEditorMinHeight(fontSize);
  const compactMinHeight = getCompactComposerEditorMinHeight(fontSize);
  const maxHeight = getExpandedEditorFrameHeightPx(minHeight);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const pendingExpandedRef = useRef<boolean | null>(null);
  const resizeDragRef = useRef({
    startClientY: 0,
    startHeight: 0,
    collapseExpanded: false,
  });
  const [animatedHeight, setAnimatedHeight] = useState<string | null>(null);
  const [manualHeight, setManualHeight] = useState<number | null>(null);

  const hasManualHeight = manualHeight !== null;
  const hasCustomHeight = isExpanded || hasManualHeight;

  // info 清除动画帧
  const clearAnimationFrame = useCallback(() => {
    if (animationFrameRef.current === null) return;
    window.cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = null;
  }, []);

  // info 过渡结束后清除动画高度
  const clearAnimatedHeightAfterTransition = useCallback(() => {
    setTimeoutTimer(
      'composerEditorFrameHeightTransition',
      () => {
        setAnimatedHeight(null);
        pendingExpandedRef.current = null;
      },
      COMPOSER_EDITOR_HEIGHT_TRANSITION_MS + 80,
    );
  }, [setTimeoutTimer]);

  // info 获取当前高度
  const getCurrentHeight = useCallback(() => {
    const measuredHeight = frameRef.current?.offsetHeight;
    if (measuredHeight) return measuredHeight;
    if (isExpanded) return maxHeight;
    return manualHeight ?? minHeight;
  }, [isExpanded, manualHeight, maxHeight, minHeight]);

  // info 设置限制后的手动高度
  const setClampedManualHeight = useCallback(
    (height: number) => {
      clearAnimationFrame();
      pendingExpandedRef.current = null;
      setAnimatedHeight(null);
      setManualHeight(clampComposerEditorHeightPx(height, minHeight, maxHeight));
    },
    [clearAnimationFrame, maxHeight, minHeight],
  );

  // info 拖拽调整移动处理
  const handleResizeMove = useCallback(
    (moveEvent: MouseEvent) => {
      const dragState = resizeDragRef.current;
      if (dragState.collapseExpanded) {
        dragState.collapseExpanded = false;
        onExpandedChange(false);
      }

      setClampedManualHeight(dragState.startHeight + dragState.startClientY - moveEvent.clientY);
    },
    [onExpandedChange, setClampedManualHeight],
  );

  const { isResizing, startResizing } = useResizeDragStub({
    onMove: handleResizeMove,
    cursor: 'row-resize',
  });

  // info 开始拖拽调整
  const startResize = useCallback(
    (event: React.MouseEvent) => {
      resizeDragRef.current = {
        startClientY: event.clientY,
        startHeight: getCurrentHeight(),
        collapseExpanded: isExpanded,
      };
      startResizing(event);
    },
    [getCurrentHeight, isExpanded, startResizing],
  );

  // info 键盘调整高度
  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      const currentHeight = getCurrentHeight();
      let nextHeight: number | null = null;

      switch (event.key) {
        case 'ArrowUp':
          nextHeight = currentHeight + COMPOSER_EDITOR_RESIZE_KEYBOARD_STEP;
          break;
        case 'ArrowDown':
          nextHeight = currentHeight - COMPOSER_EDITOR_RESIZE_KEYBOARD_STEP;
          break;
        case 'Home':
          nextHeight = minHeight;
          break;
        case 'End':
          nextHeight = maxHeight;
          break;
      }

      if (nextHeight === null) return;

      event.preventDefault();
      if (isExpanded) onExpandedChange(false);
      setClampedManualHeight(nextHeight);
    },
    [getCurrentHeight, isExpanded, maxHeight, minHeight, onExpandedChange, setClampedManualHeight],
  );

  // info 切换展开/折叠
  const toggleExpanded = useCallback(
    (nextState?: boolean) => {
      const target = typeof nextState === 'boolean' ? nextState : !isExpanded;
      const frame = frameRef.current;

      if (frame) {
        clearAnimationFrame();
        setAnimatedHeight(`${frame.offsetHeight || minHeight}px`);
        pendingExpandedRef.current = target;
      }

      if (!target) setManualHeight(null);
      onExpandedChange(target);
      focusEditor();
    },
    [clearAnimationFrame, focusEditor, isExpanded, minHeight, onExpandedChange],
  );

  // info 展开/折叠动画
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || pendingExpandedRef.current !== isExpanded) return;

    const targetHeight = isExpanded
      ? getExpandedEditorFrameHeightPx(minHeight)
      : getCollapsedEditorFrameHeightPx(frame, minHeight);

    clearAnimationFrame();
    animationFrameRef.current = window.requestAnimationFrame(() => {
      setAnimatedHeight(`${targetHeight}px`);
      animationFrameRef.current = null;
    });

    clearAnimatedHeightAfterTransition();
  }, [clearAnimatedHeightAfterTransition, clearAnimationFrame, isExpanded, minHeight]);

  // info 组件卸载时清理动画帧
  useEffect(() => clearAnimationFrame, [clearAnimationFrame]);

  // info 过渡结束处理
  const handleTransitionEnd = useCallback((event: React.TransitionEvent<HTMLDivElement>) => {
    if (event.propertyName && event.propertyName !== 'height') return;

    setAnimatedHeight(null);
    pendingExpandedRef.current = null;
  }, []);

  // info 恢复默认高度
  const restoreDefaultHeight = useCallback(() => {
    const frame = frameRef.current;

    clearAnimationFrame();
    pendingExpandedRef.current = null;

    if (!frame) {
      setManualHeight(null);
      onExpandedChange(false);
      focusEditor();
      return;
    }

    const startHeight = frame.offsetHeight || getCurrentHeight();
    const targetHeight = getCollapsedEditorFrameHeightPx(frame, minHeight);

    setAnimatedHeight(`${startHeight}px`);
    animationFrameRef.current = window.requestAnimationFrame(() => {
      setManualHeight(null);
      onExpandedChange(false);
      setAnimatedHeight(`${targetHeight}px`);
      animationFrameRef.current = null;
    });
    clearAnimatedHeightAfterTransition();
    focusEditor();
  }, [
    clearAnimatedHeightAfterTransition,
    clearAnimationFrame,
    focusEditor,
    getCurrentHeight,
    minHeight,
    onExpandedChange,
  ]);

  // info 解析后的框架高度
  const resolvedFrameHeight =
    animatedHeight ??
    (isExpanded
      ? COMPOSER_EDITOR_EXPANDED_MAX_HEIGHT
      : manualHeight !== null
        ? `${manualHeight}px`
        : undefined);

  // info 框架样式
  const frameStyle = useMemo<React.CSSProperties>(
    () => ({
      height: resolvedFrameHeight,
      minHeight,
      overflow: 'hidden',
      transitionDuration: isResizing ? '0ms' : `${COMPOSER_EDITOR_HEIGHT_TRANSITION_MS}ms`,
    }),
    [isResizing, minHeight, resolvedFrameHeight],
  );

  // info 编辑器内容样式
  const editorContentStyle = useMemo<ComposerEditorContentStyle>(
    () => getComposerEditorContentStyle(fontSize, isExpanded, manualHeight),
    [fontSize, isExpanded, manualHeight],
  );

  // info 紧凑框架样式
  const compactFrameStyle = useMemo<React.CSSProperties>(
    () => ({
      height: compactMinHeight,
      minHeight: compactMinHeight,
      overflow: 'hidden',
      transitionDuration: '0ms',
    }),
    [compactMinHeight],
  );

  // info 紧凑编辑器内容样式
  const compactEditorContentStyle = useMemo<ComposerEditorContentStyle>(
    () => getComposerEditorContentStyle(fontSize, false, null, true),
    [fontSize],
  );

  return {
    // info 框架 ref
    frameRef,
    // info 框架样式
    frameStyle,
    // info 紧凑框架样式
    compactFrameStyle,
    // info 编辑器内容样式
    editorContentStyle,
    // info 紧凑编辑器内容样式
    compactEditorContentStyle,
    // info 编辑器元素内联样式
    editorElementStyle: COMPOSER_EDITOR_ELEMENT_STYLE,
    // info 最小高度
    minHeight,
    // info 最大高度
    maxHeight,
    // info 调整手柄值
    resizeHandleValue: isExpanded ? maxHeight : manualHeight ?? minHeight,
    // info 是否有自定义高度
    hasCustomHeight,
    // info 是否正在拖拽调整
    isResizing,
    // info 开始拖拽调整
    startResize,
    // info 键盘调整处理
    handleResizeKeyDown,
    // info 过渡结束处理
    handleTransitionEnd,
    // info 切换展开/折叠
    toggleExpanded,
    // info 恢复默认高度
    restoreDefaultHeight,
  };
}