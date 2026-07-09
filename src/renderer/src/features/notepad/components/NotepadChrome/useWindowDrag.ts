import { useCallback, useRef } from 'react';
import { useDispatch } from 'react-redux';

/**
 * 拖拽状态
 */
interface DragState {
  /** 初始位置 */
  position: [number, number];

  /** 初始尺寸 */
  dimension: [number, number];

  /** 鼠标初始位置 */
  mouse: [number, number];

  /** 目标窗口元素 */
  target: HTMLElement | null;

  /** 操作类型: 0=移动, 1=缩放 */
  operation: number;

  /** 缩放方向 */
  vector: [number, number];
}

/**
 * 窗口拖拽与缩放 Hook
 * 从 edge WindowChrome 提取的通用逻辑
 */
export const useWindowDrag = (app?: string) => {
  /** Redux dispatch */
  const dispatch = useDispatch();

  /** 拖拽状态引用 */
  const dragStateRef = useRef<DragState>({
    position: [0, 0],
    dimension: [0, 0],
    mouse: [0, 0],
    target: null,
    operation: 0,
    vector: [0, 0],
  });

  /** 设置窗口位置 */
  const setPosition = useCallback((top: number, left: number) => {
    const target = dragStateRef.current.target;
    if (!target) return;

    target.style.top = `${top}px`;
    target.style.left = `${left}px`;
  }, []);

  /** 设置窗口尺寸 */
  const setDimension = useCallback((height: number, width: number) => {
    const target = dragStateRef.current.target;
    if (!target) return;

    target.style.height = `${height}px`;
    target.style.width = `${width}px`;
  }, []);

  /** 拖拽移动中 */
  const handleDragging = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      const state = dragStateRef.current;
      if (!state.target) return;

      const top = state.position[0] + event.clientY - state.mouse[0];
      const left = state.position[1] + event.clientX - state.mouse[1];
      let height =
        state.dimension[0] + state.vector[0] * (event.clientY - state.mouse[0]);
      let width =
        state.dimension[1] + state.vector[1] * (event.clientX - state.mouse[1]);

      if (state.operation === 0) {
        setPosition(top, left);
        return;
      }

      height = Math.max(height, 320);
      width = Math.max(width, 320);
      const newTop =
        state.position[0] +
        Math.min(state.vector[0], 0) * (height - state.dimension[0]);
      const newLeft =
        state.position[1] +
        Math.min(state.vector[1], 0) * (width - state.dimension[1]);
      setPosition(newTop, newLeft);
      setDimension(height, width);
    },
    [setPosition, setDimension],
  );

  /** 拖拽结束 */
  const handleDragEnd = useCallback(() => {
    document.onmouseup = null;
    document.onmousemove = null;

    const target = dragStateRef.current.target;
    if (!target || !app) return;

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

  /** 窗口置顶 */
  const handleFront = useCallback(() => {
    if (!app) return;

    dispatch({ type: app, payload: 'front' });
  }, [app, dispatch]);

  /** 拖拽开始 */
  const handleDragStart = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      handleFront();

      const operation = Number(event.currentTarget.dataset.op ?? '0');
      const vectorText = event.currentTarget.dataset.vec ?? '0,0';
      const vector = vectorText.split(',').map(Number) as [number, number];
      const target = event.currentTarget.closest('.floatTab') as HTMLElement | null;

      if (!target) return;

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

  return { handleDragStart, handleFront };
};
