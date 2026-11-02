import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** 贴边方向 */
export type PeekSide = 'left' | 'right';

/** 铺放布局（主进程规划：board 为 null 表示宠物模式；看板/任务面板共用该坐标槽） */
export type BoardLayout = {
  /** 面板左上角窗口内坐标（null=宠物模式）；看板与任务面板互斥，同一时刻仅一个使用 */
  board: { x: number; y: number } | null;
  /** 宠物左上角窗口内坐标 */
  pet: { x: number; y: number };
};

/** 拖动落定信息（side 非 null 表示贴边，petX/petY 为 null） */
export type PetDragSettle = {
  side: PeekSide | null;
  petX: number | null;
  petY: number | null;
};

/** 位置引擎入参（窗口位置由主进程管理，渲染层仅转发交互） */
export type PetWindowOptions = {
  /** 拖动开始回调（进入拖拽状态） */
  onDragStart: () => void;
  /** 拖动落定回调（携带贴边判定与宠物屏幕坐标） */
  onDragSettle: (settle: PetDragSettle) => void;
};

/** 窗口位置代理控制器 */
export type PetWindowController = {
  /** 拖动开始（记录拖拽会话） */
  dragStart: () => void;
  /** 拖动位移（累计位移透传主进程） */
  dragMove: (delta: { x: number; y: number }) => void;
  /** 拖动结束（贴边判定） */
  dragEnd: () => void;
  /** 贴边唤出（窗口回贴边前位置） */
  wake: () => void;
  /** 同步宠物尺寸到窗口边界 */
  syncSize: (size: number) => void;
  /** 同步看板模式窗口边界 */
  syncBoard: (open: boolean) => void;
  /** 同步任务面板模式窗口边界 */
  syncTasks: (open: boolean) => void;
  /** 主进程铺放布局（null=未收到推送；board 为 null 表示宠物模式） */
  layout: BoardLayout | null;
};

/** 宠物窗口位置代理（实体小窗：拖动/贴边/尺寸经 IPC 由主进程执行） */
export const usePetWindow = (options: PetWindowOptions): PetWindowController => {
  /** 最新入参引用（回调闭包读取） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 拖动落定防抖标记（同会话仅结算一次） */
  const settlingRef = useRef(false);

  /** 拖动开始（通知状态机） */
  const dragStart = useCallback(() => {
    settlingRef.current = false;
    optionsRef.current.onDragStart();
  }, []);

  /** 拖动位移（累计位移透传，主进程以首个 move 为基点） */
  const dragMove = useCallback((delta: { x: number; y: number }) => {
    window.electron?.pet.moveWindow({ dx: delta.x, dy: delta.y });
  }, []);

  /** 拖动结束（贴边判定并回调落点） */
  const dragEnd = useCallback(() => {
    if (settlingRef.current) {
      return;
    }
    settlingRef.current = true;
    window.electron?.pet
      .finishDrag()
      .then((settle) => {
        optionsRef.current.onDragSettle(settle);
      })
      .catch(() => undefined);
  }, []);

  /** 贴边唤出（窗口回贴边前位置） */
  const wake = useCallback(() => {
    window.electron?.pet.wakeWindow().catch(() => undefined);
  }, []);

  /** 同步宠物尺寸到窗口边界 */
  const syncSize = useCallback((size: number) => {
    window.electron?.pet.setWindowSize({ size }).catch(() => undefined);
  }, []);

  /** 同步看板模式窗口边界 */
  const syncBoard = useCallback((open: boolean) => {
    window.electron?.pet.setWindowSize({ board: open }).catch(() => undefined);
  }, []);

  /** 同步任务面板模式窗口边界 */
  const syncTasks = useCallback((open: boolean) => {
    window.electron?.pet.setWindowSize({ tasks: open }).catch(() => undefined);
  }, []);

  /** 主进程铺放布局订阅（模式切换/首帧时刷新宠物与看板坐标） */
  const [layout, setLayout] = useState<BoardLayout | null>(null);
  useEffect(() => {
    const unsubscribe = window.electron?.pet.onBoardLayout?.((payload) => {
      setLayout(payload);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  /** 控制器引用稳定（syncBoard 等方法不变、layout 单独变化，避免调用方 effect 因对象新引用反复触发） */
  return useMemo(
    () => ({ dragStart, dragMove, dragEnd, wake, syncSize, syncBoard, syncTasks, layout }),
    [dragStart, dragMove, dragEnd, wake, syncSize, syncBoard, syncTasks, layout],
  );
};
