import { useEffect, useRef } from 'react';

/** 可交互矩形（窗口内 CSS 像素） */
export type PetHitRect = { x: number; y: number; width: number; height: number };

/** 实例状态快照（state-report 负载元素；窗口内坐标） */
export type PetInstanceState = {
  /** 实例唯一 id */
  id: string;
  /** 宠物左上角窗口内 x（px） */
  x: number;
  /** 宠物左上角窗口内 y（px） */
  y: number;
  /** 朝向（left=默认画面，right=镜像） */
  facing: 'left' | 'right';
  /** 当前播放动画名（空串=未知/未播放） */
  anim: string;
  /** 是否睡觉中 */
  sleeping: boolean;
  /** 当前气泡文案（null=无气泡） */
  bubble: string | null;
};

/** 上报入参 */
export type PetHitAreaOptions = {
  /** 宠物本体矩形求值（窗口内左上角 + 边长；null=形态未挂载/贴边；物理驱动时每周期实时读取） */
  getPetRect?: () => { x: number; y: number; size: number } | null;
  /** 多实例本体矩形求值（每实例窗口内左上角 + 边长；与 getPetRect 二选一，提供时优先消费） */
  getPetRects?: () => { x: number; y: number; size: number }[];
  /** 贴边热区方向（贴边时宠物本体隐藏） */
  peekSide?: 'left' | 'right' | null;
  /** 看板打开态（打开时看板矩形自动纳入） */
  boardOpen?: boolean;
  /** 任务面板打开态（打开时面板矩形自动纳入） */
  tasksOpen?: boolean;
  /** 右键菜单打开态（打开时菜单矩形自动纳入） */
  contextMenuOpen?: boolean;
  /** 气泡可见态（有文案时气泡矩形纳入） */
  bubbleVisible?: boolean;
  /** 实例状态快照求值函数（每次上报时调用以捕获引用态；null=无可上报实例） */
  getPetState?: () => PetInstanceState | null;
  /** 实例状态上报关闭标记（多实例宿主自行周期上报时置 true，防止双通道重复推送） */
  skipStateReport?: boolean;
};

/** 命中区采集：宠物本体矩形（单实例或多实例集合）+ 扫描窗口内带 data-pet-hit 标记的元素 */
const collectHitRects = (
  petRects: { x: number; y: number; size: number }[],
): PetHitRect[] => {
  /** 矩形集 */
  const rects: PetHitRect[] = [];
  for (const petRect of petRects) {
    rects.push({ x: petRect.x, y: petRect.y, width: petRect.size, height: petRect.size });
  }
  // info 弹层元素带 data-pet-hit 标记（看板/菜单/气泡/角标按钮），动态扫描覆盖
  document.querySelectorAll<HTMLElement>('[data-pet-hit]').forEach((el) => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return;
    }
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) {
      return;
    }
    rects.push({ x: box.x, y: box.y, width: box.width, height: box.height });
  });
  return rects;
};

/** 可交互矩形与实例状态上报（500ms 周期 + 关键状态变化即推送；穿透守卫与主进程状态缓存数据源） */
export const usePetHitArea = (options: PetHitAreaOptions): void => {
  const {
    peekSide,
    boardOpen,
    tasksOpen,
    contextMenuOpen,
    bubbleVisible,
  } = options;
  /** 入参引用（周期回调实时读取，避免每帧 effect 重挂） */
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    /** 序列化上报（引用变化不触发） */
    const report = (): void => {
      const current = optionsRef.current;
      // info 本体矩形来源：多实例集合优先，回退单实例求值（贴边时本体隐藏上报空）
      const bodyRects = current.getPetRects
        ? current.peekSide
          ? []
          : current.getPetRects()
        : current.peekSide || !current.getPetRect
          ? []
          : [current.getPetRect()].filter((r): r is { x: number; y: number; size: number } => r !== null);
      const rects = collectHitRects(bodyRects);
      window.electron?.ipcRenderer.sendMessage(IpcMainKeyChannel, [
        {
          rects,
          windowWidth: window.innerWidth,
          windowHeight: window.innerHeight,
        },
      ]);
      // info 实例状态快照随同一周期上报（skipStateReport 置位时由宿主自管周期，防双通道重复）
      if (!current.skipStateReport) {
        const state = current.getPetState?.();
        window.electron?.pet?.reportState?.({ instances: state ? [state] : [] });
      }
    };
    report();
    // info 布局动态变化（气泡弹出/物理位移）期间持续同步，停止后仍保留末次上报
    const timer = window.setInterval(report, 500);
    return () => {
      window.clearInterval(timer);
    };
  }, [peekSide, boardOpen, tasksOpen, contextMenuOpen, bubbleVisible]);
};

/** IPC 频道（与 main/consts IpcMainKey.PetHitArea 一致） */
const IpcMainKeyChannel = 'pet:hit-area';
