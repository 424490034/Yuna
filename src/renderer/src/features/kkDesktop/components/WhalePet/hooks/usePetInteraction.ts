import { useCallback, useEffect, useMemo, useRef } from 'react';

/** 拖动判定阈值（像素） */
const DRAG_THRESHOLD_PX = 5;

/** 双击判定间隔（毫秒） */
const DOUBLE_CLICK_INTERVAL_MS = 320;

/** 交互回调集合 */
export type PetInteractionCallbacks = {
  /** 指针按下（携带屏幕坐标；用于立即锁定拖动守卫） */
  onPointerDown?: (screen: { x: number; y: number }) => void;
  /** 单击 */
  onSingleClick: () => void;
  /** 双击 */
  onDoubleClick: () => void;
  /** 拖动开始（携带屏幕光标坐标） */
  onDragStart: (screen: { x: number; y: number }) => void;
  /** 拖动位移（rAF 内触发，携带窗口内坐标与屏幕光标坐标） */
  onDragMove: (point: { x: number; y: number }, screen: { x: number; y: number }) => void;
  /** 拖动结束（携带最后屏幕光标坐标） */
  onDragEnd: (screen: { x: number; y: number }) => void;
  /** 未进入拖动的指针抬起（释放按下时锁定的守卫） */
  onDragAbort?: (screen: { x: number; y: number }) => void;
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
  /** 最近指针屏幕坐标（跨显示器拖动换算） */
  screen: { x: number; y: number };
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
      // info 仅左键进入拖动会话，右键留给上下文菜单
      if (event.button !== 0) {
        return;
      }
      dragRef.current = {
        startX: event.screenX,
        startY: event.screenY,
        moved: false,
        frameId: null,
        delta: { x: 0, y: 0 },
        point: { x: event.clientX, y: event.clientY },
        screen: { x: event.screenX, y: event.screenY },
      };
      // info 捕获指针：快速拖出舞台区域时不丢 move/up 事件（防拖拽会话悬挂）
      event.currentTarget.setPointerCapture(event.pointerId);
      // info 按下即锁定主进程拖动守卫，避免首段快速移动被穿透轮询抢先吞掉
      callbacksRef.current.onPointerDown?.({ x: event.screenX, y: event.screenY });
    },
    [],
  );

  /** 指针移动（超阈值进入拖动，rAF 节流回调位移） */
  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const session = dragRef.current;
      if (!session || event.buttons !== 1) {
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
        callbacksRef.current.onDragStart({ x: event.screenX, y: event.screenY });
      }
      session.delta = { x: deltaX, y: deltaY };
      // 记录最近指针窗口内坐标与屏幕坐标（rAF 回调喂弹簧目标/轨迹与跨屏迁移）
      session.point = { x: event.clientX, y: event.clientY };
      session.screen = { x: event.screenX, y: event.screenY };
      if (session.frameId !== null) {
        return;
      }
      session.frameId = requestAnimationFrame(() => {
        const current = dragRef.current;
        if (!current) {
          return;
        }
        current.frameId = null;
        callbacksRef.current.onDragMove(current.point, current.screen);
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
      callbacksRef.current.onDragEnd(session.screen);
    } else {
      callbacksRef.current.onDragAbort?.(session.screen);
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
