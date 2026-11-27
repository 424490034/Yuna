import { useCallback, useEffect, useMemo, useRef } from 'react';

/** 拖动判定阈值（像素） */
const DRAG_THRESHOLD_PX = 5;

/** 双击判定间隔（毫秒） */
const DOUBLE_CLICK_INTERVAL_MS = 320;

/** 交互回调集合 */
export type PetInteractionCallbacks = {
  /** 单击 */
  onSingleClick: () => void;
  /** 双击 */
  onDoubleClick: () => void;
  /** 拖动开始 */
  onDragStart: () => void;
  /** 拖动位移（rAF 内触发，携带窗口内指针坐标） */
  onDragMove: (point: { x: number; y: number }) => void;
  /** 拖动结束 */
  onDragEnd: () => void;
};

/** 交互处理器集合 */
export type PetInteractionHandlers = {
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => void;
  onClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  onDoubleClick: (event: React.MouseEvent<HTMLDivElement>) => void;
};

/** 拖动会话内部状态 */
type DragSession = {
  startX: number;
  startY: number;
  moved: boolean;
  frameId: number | null;
  delta: { x: number; y: number };
  /** 最近指针窗口内坐标（视口坐标） */
  point: { x: number; y: number };
};

/** 桌宠指针交互（单击/双击/拖动判定） */
export const usePetInteraction = (
  callbacks: PetInteractionCallbacks,
): PetInteractionHandlers => {
  /** 回调引用（避免监听器闭包过期） */
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  /** 拖动会话 */
  const dragRef = useRef<DragSession | null>(null);

  /** 指针按下 */
  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      dragRef.current = {
        startX: event.screenX,
        startY: event.screenY,
        moved: false,
        frameId: null,
        delta: { x: 0, y: 0 },
        point: { x: event.clientX, y: event.clientY },
      };
      // info 捕获指针：快速拖出舞台区域时不丢 move/up 事件（防拖拽会话悬挂）
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [],
  );

  /** 指针移动（超阈值进入拖动，rAF 节流回调位移） */
  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const session = dragRef.current;
      if (!session) {
        return;
      }
      const deltaX = event.screenX - session.startX;
      const deltaY = event.screenY - session.startY;
      if (!session.moved) {
        if (
          Math.abs(deltaX) < DRAG_THRESHOLD_PX &&
          Math.abs(deltaY) < DRAG_THRESHOLD_PX
        ) {
          return;
        }
        session.moved = true;
        callbacksRef.current.onDragStart();
      }
      session.delta = { x: deltaX, y: deltaY };
      // 记录最近指针窗口内坐标（rAF 回调喂弹簧目标与轨迹采样）
      session.point = { x: event.clientX, y: event.clientY };
      if (session.frameId !== null) {
        return;
      }
      session.frameId = requestAnimationFrame(() => {
        const current = dragRef.current;
        if (!current) {
          return;
        }
        current.frameId = null;
        callbacksRef.current.onDragMove(current.point);
      });
    },
    [],
  );

  /** 结束拖动会话并结算 */
  const finishSession = useCallback(() => {
    const session = dragRef.current;
    dragRef.current = null;
    if (!session) {
      return;
    }
    if (session.frameId !== null) {
      cancelAnimationFrame(session.frameId);
    }
    if (session.moved) {
      callbacksRef.current.onDragEnd();
    }
  }, []);

  /** 指针抬起 */
  const onPointerUp = useCallback(() => {
    finishSession();
  }, [finishSession]);

  /** 指针取消 */
  const onPointerCancel = useCallback(() => {
    finishSession();
  }, [finishSession]);

  /** 卸载结算：拖拽中卸载也触发 dragEnd（StrictMode 重挂载防 dragging 残留冻结实例） */
  useEffect(() => {
    return () => {
      finishSession();
    };
  }, [finishSession]);

  /** 上次单击时间戳（双击判定） */
  const lastClickTimeRef = useRef(0);
  /** 双击抑制标记（双击的第二段 click 不再当单击处理） */
  const suppressClickRef = useRef(false);

  /** 单击（双击窗口期内不触发） */
  const onClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const now = Date.now();
    if (now - lastClickTimeRef.current <= DOUBLE_CLICK_INTERVAL_MS) {
      lastClickTimeRef.current = 0;
      suppressClickRef.current = true;
      callbacksRef.current.onDoubleClick();
      return;
    }
    lastClickTimeRef.current = now;
    callbacksRef.current.onSingleClick();
  }, []);

  /** 双击原生事件（合并到双击回调，防止单击路径重复触发） */
  const onDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
    },
    [],
  );

  return useMemo(
    () => ({
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClick,
      onDoubleClick,
    }),
    [onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClick, onDoubleClick],
  );
};
