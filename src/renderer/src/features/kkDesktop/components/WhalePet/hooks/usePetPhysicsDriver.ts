/**
 * usePetPhysicsDriver — 桌宠物理驱动器（每实例 rAF：物理 step + 拖拽弹簧 + resting 判定）。
 *
 * 只读消费 physics/ 纯函数；单帧推进拆分至 petDriverLoop（门控/resize/tick 调度），
 * 交互控制（拖拽/弹弓/贴边）拆分至 petDriverControls；本 hook 只做 refs 持有、
 * rAF 循环挂载与控制器组装。睡觉/贴边/面板模式暂停；窗口 resize 主动解除 resting。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { computeThrowVelocity } from '../physics/throw';
import {
  type DriverInstance,
  enterPeekOnInstance,
  syncInstancesToMulti,
  wakeInstance,
} from './petDriverInstance';
import {
  createDriverTickFrame,
  type DriverLoopOptions,
  type DriverLoopRefs,
} from './petDriverLoop';
import { type PetDriverSnapshot } from './petDriverFrame';
import type { PeekSide } from './usePetWindow';

export type { PetDriverSnapshot };

/** 贴边触发距离（px，松手指针距屏幕左右边缘小于该值即贴边收起） */
const PEEK_TRIGGER_PX = 32;
/** 双击弹弓向上初速（px/s，约弹起 290px 后落回） */
const SLINGSHOT_SPEED = 900;

/** 解析注册实例列表（instances 优先，兼容旧单实例字段 instance 包装为单元素数组） */
const resolveWanted = (
  opt: PetPhysicsDriverOptions,
): readonly { id: string; size: number }[] | null => {
  if (opt.instances !== undefined) {
    return opt.instances;
  }
  return opt.instance ? [opt.instance] : null;
};

/** 驱动器入参（循环选项 + 贴边回调） */
export type PetPhysicsDriverOptions = DriverLoopOptions & {
  /** 贴边状态回调（驱动器贴边/唤回时通知） */
  onPeek: (side: PeekSide | null) => void;
};

/** 交互层消费的驱动器切片 */
export type PetDriverInteractionSlice = {
  /** 拖拽开始（选中实例进入拖拽态；petId 缺省取首个） */
  beginDrag: (petId?: string) => void;
  /** 拖拽移动（喂弹簧目标并采样轨迹） */
  moveDrag: (point: { x: number; y: number }) => void;
  /** 拖拽结束（甩抛结算 + 贴边判定） */
  endDrag: () => void;
  /** 双击弹弓（向上初速；petId 缺省取首个） */
  slingshot: (petId?: string) => void;
};

/** 桌宠物理驱动器（实例注册槽位 + rAF 循环 + 拖拽/弹弓/贴边控制） */
export const usePetPhysicsDriver = (options: PetPhysicsDriverOptions) => {
  /** 最新入参引用（rAF 闭包读取免重建循环） */
  const optionsRef = useRef(options);
  optionsRef.current = options;

  /** 实例内部状态（rAF 直写） */
  const instancesRef = useRef<DriverInstance[]>([]);
  /** 渲染快照（每帧 setState 触发重渲） */
  const [snapshots, setSnapshots] = useState<PetDriverSnapshot[]>([]);
  /** 快照引用（getSnapshot 实时读取） */
  const snapshotsRef = useRef<PetDriverSnapshot[]>([]);
  /** rAF 句柄 */
  const rafRef = useRef<number | null>(null);
  /** 上一帧时间戳（performance.now） */
  const lastFrameRef = useRef(0);
  /** 挂载时刻（铺放等待超时用） */
  const mountedAtRef = useRef(0);
  /** 物理已启动标记（铺放就绪或超时后置位） */
  const startedRef = useRef(false);
  /** 上一帧窗口尺寸（resize 检测） */
  const lastSizeRef = useRef<{ width: number; height: number } | null>(null);

  /** 取当前实例（注册槽位首个；拖拽/弹弓/贴边控制入口） */
  const primaryInstance = useCallback((): DriverInstance | null => {
    syncInstancesToMulti(
      instancesRef.current,
      resolveWanted(optionsRef.current),
      optionsRef.current.initialCenter,
    );
    return instancesRef.current[0] ?? null;
  }, []);

  /** 按 id 取目标实例（未找到回退首个；多实例交互路由入口） */
  const instanceById = useCallback(
    (id: string): DriverInstance | null => {
      syncInstancesToMulti(
        instancesRef.current,
        resolveWanted(optionsRef.current),
        optionsRef.current.initialCenter,
      );
      return instancesRef.current.find((inst) => inst.id === id) ?? instancesRef.current[0] ?? null;
    },
    [],
  );

  /** 拖拽开始：选中实例进入拖拽态（不受重力，等首个 move 喂目标；petId 缺省取首个） */
  const beginDrag = useCallback((petId?: string): void => {
    const inst = petId ? instanceById(petId) : primaryInstance();
    if (!inst || inst.peekSide) {
      return;
    }
    inst.dragging = true;
    inst.dragTarget = null;
    inst.track = [];
    inst.squash = null;
    inst.body.resting = false;
  }, [instanceById, primaryInstance]);

  /** 拖拽移动：喂弹簧目标并采样轨迹（computeThrowVelocity 数据源） */
  const moveDrag = useCallback(
    (point: { x: number; y: number }): void => {
      const inst = instancesRef.current.find((item) => item.dragging) ?? null;
      if (!inst || !inst.dragging) {
        return;
      }
      inst.dragTarget = point;
      inst.track.push({ x: point.x, y: point.y, t: performance.now() });
    },
    [],
  );

  /** 拖拽结束：按轨迹窗口算甩抛初速（温柔放下归零），贴近屏幕边缘则贴边收起 */
  const endDrag = useCallback((): void => {
    const inst = instancesRef.current.find((item) => item.dragging) ?? null;
    if (!inst || !inst.dragging) {
      return;
    }
    /** 最后采样点（松手指针位置，贴边判定用） */
    const last = inst.dragTarget;
    inst.dragging = false;
    inst.dragTarget = null;
    /** 甩抛初速（gentle=温柔放下原地落下） */
    const physics = optionsRef.current.getPhysics();
    const velocity = computeThrowVelocity(inst.track, physics?.throwPower ?? 1);
    inst.track = [];
    inst.body.resting = false;
    inst.body.vx = velocity.gentle ? 0 : velocity.vx;
    inst.body.vy = velocity.gentle ? 0 : velocity.vy;
    if (!last) {
      return;
    }
    // 贴边偷看：松手指针贴近左右屏幕边缘即贴边收起（露出可见条热区）
    const width = window.innerWidth;
    if (last.x <= PEEK_TRIGGER_PX) {
      enterPeekOnInstance(inst, 'left', width, window.innerHeight);
      optionsRef.current.onPeek('left');
    } else if (last.x >= width - PEEK_TRIGGER_PX) {
      enterPeekOnInstance(inst, 'right', width, window.innerHeight);
      optionsRef.current.onPeek('right');
    }
  }, []);

  /** 双击弹弓：向上初速弹起并落回（睡觉/贴边/拖拽中忽略；petId 缺省取首个） */
  const slingshot = useCallback((petId?: string): void => {
    const inst = petId ? instanceById(petId) : primaryInstance();
    if (!inst || inst.dragging || inst.peekSide) {
      return;
    }
    // 睡觉阶段忽略（醒来交互另行处理）
    const phase = optionsRef.current.phaseRef.current;
    if (phase === 'sleep-enter' || phase === 'sleep-loop') {
      return;
    }
    inst.squash = null;
    inst.body.resting = false;
    inst.body.vy = -SLINGSHOT_SPEED;
  }, [instanceById, primaryInstance]);

  /** 贴边唤回：实例回到边缘内侧位置并恢复物理（petId 缺省取首个贴边实例） */
  const wake = useCallback((petId?: string): void => {
    const inst = petId ? instanceById(petId) : primaryInstance();
    if (!inst || !inst.peekSide) {
      return;
    }
    wakeInstance(inst, window.innerWidth);
    optionsRef.current.onPeek(null);
  }, [instanceById, primaryInstance]);

  /** 回到原位：全部实例重置回 initialCenter（解 resting 置零初速并退出拖拽/贴边） */
  const resetToInitial = useCallback((): void => {
    syncInstancesToMulti(
      instancesRef.current,
      resolveWanted(optionsRef.current),
      optionsRef.current.initialCenter,
    );
    /** 初始中心（铺放推送坐标） */
    const center = optionsRef.current.initialCenter;
    for (const inst of instancesRef.current) {
      if (inst.peekSide) {
        optionsRef.current.onPeek(null);
      }
      inst.peekSide = null;
      inst.dragging = false;
      inst.dragTarget = null;
      inst.track = [];
      inst.body.vx = 0;
      inst.body.vy = 0;
      inst.body.resting = false;
      inst.body.x = center.x;
      inst.body.y = center.y;
    }
  }, []);

  /** 读取实例渲染快照（id 缺省取首个；state-report 与命中矩形数据源） */
  const getSnapshot = useCallback((id?: string): PetDriverSnapshot | null => {
    const list = snapshotsRef.current;
    if (list.length === 0) {
      return null;
    }
    return list.find((snap) => snap.id === id) ?? list[0];
  }, []);

  /** 驱动器启用态（注册列表非空才跑 rAF 循环） */
  const driverEnabled = resolveWanted(options) !== null;
  useEffect(() => {
    if (!driverEnabled) {
      return;
    }
    /** 循环 refs（单帧推进闭包消费） */
    const refs: DriverLoopRefs = {
      instancesRef,
      lastFrameRef,
      mountedAtRef,
      startedRef,
      lastSizeRef,
    };
    /** 挂载与首帧时间戳 */
    const now0 = performance.now();
    mountedAtRef.current = now0;
    lastFrameRef.current = now0;
    startedRef.current = false;
    lastSizeRef.current = null;
    /** 快照发布器（refs 同步 + setState） */
    const publish = (next: PetDriverSnapshot[]): void => {
      snapshotsRef.current = next;
      setSnapshots(next);
    };
    /** 单帧推进闭包 */
    const tickFrame = createDriverTickFrame(refs, optionsRef as MutableRefObject<DriverLoopOptions>, publish);
    /** rAF 步进循环 */
    const step = (): void => {
      tickFrame();
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [driverEnabled]);

  /** 控制器（方法引用稳定，snapshots 每帧更新；beginDrag/slingshot/wake 可带 petId 路由） */
  return useMemo(
    () => ({ snapshots, getSnapshot, beginDrag, moveDrag, endDrag, slingshot, wake, resetToInitial }),
    [snapshots, getSnapshot, beginDrag, moveDrag, endDrag, slingshot, wake, resetToInitial],
  );
};
