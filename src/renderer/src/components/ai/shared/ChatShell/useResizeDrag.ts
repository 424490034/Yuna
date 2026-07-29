// info 通用拖拽调整宽度 hook - 基于原生事件实现，支持自动清理
import { useCallback, useRef } from 'react';

// info 拖拽回调接口
interface ResizeDragCallbacks {
  // info 拖拽移动时触发（clientX 为当前鼠标 X 坐标，startX 为起始 X 坐标）
  onMove: (clientX: number, startX: number) => void;
  // info 拖拽结束时触发
  onEnd: () => void;
  // info 拖拽开始时触发（可选）
  onStart?: () => void;
}

// info 拖拽期间的鼠标样式
const DRAG_CURSOR = 'col-resize';

/**
 * useResizeDrag - 通用拖拽 hook。
 *
 * 基于 mousedown / mousemove / mouseup 原生事件实现，
 * 支持：
 *   - 全局 document 级别事件监听（拖拽期间鼠标可离开元素）
 *   - body cursor 和 userSelect 管理
 *   - blur / visibilitychange 自动结束拖拽（防卡死）
 *   - 清理函数自动移除所有监听
 */
export function useResizeDrag(callbacks: ResizeDragCallbacks) {
  // info 拖拽起始 X 坐标
  const startXRef = useRef<number | null>(null);
  // info 是否正在拖拽
  const draggingRef = useRef(false);
  // info 回调函数的最新引用（避免闭包过期）
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  // info 移除所有 document 级监听并恢复 body 样式（无依赖，避免循环引用）
  // info onMouseMove/onMouseUp/onVisibilityChange 为函数声明，存在提升（hoisting），运行时总是可访问
  /* eslint-disable react-hooks/exhaustive-deps */
  const removeListeners = useCallback(() => {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('mouseleave', onMouseUp);
    document.removeEventListener('blur', onMouseUp, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);
  /* eslint-enable react-hooks/exhaustive-deps */

  // info mousemove 处理（命名函数，保持引用稳定）
  function onMouseMove(e: MouseEvent) {
    if (!draggingRef.current || startXRef.current === null) return;
    e.preventDefault();
    callbacksRef.current.onMove(e.clientX, startXRef.current);
  }

  // info mouseup 处理（命名函数，保持引用稳定）
  function onMouseUp() {
    if (!draggingRef.current) return;
    removeListeners();
    draggingRef.current = false;
    startXRef.current = null;
    callbacksRef.current.onEnd();
  }

  // info visibilitychange 处理（命名函数，保持引用稳定）
  function onVisibilityChange() {
    if (document.hidden && draggingRef.current) {
      onMouseUp();
    }
  }

  // info mousedown 处理 - 启动拖拽
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();

      startXRef.current = e.clientX;
      draggingRef.current = true;

      // info 设置 body 样式
      document.body.style.cursor = DRAG_CURSOR;
      document.body.style.userSelect = 'none';

      // info 注册 document 级监听
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      document.addEventListener('mouseleave', onMouseUp);
      document.addEventListener('blur', onMouseUp, true);
      document.addEventListener('visibilitychange', onVisibilityChange);

      callbacksRef.current.onStart?.();
    },
    // info onMouseMove / onMouseUp / onVisibilityChange 为命名函数声明，引用稳定
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return { handleMouseDown };
}
