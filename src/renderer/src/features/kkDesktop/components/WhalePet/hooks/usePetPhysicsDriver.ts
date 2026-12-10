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
/** 对外 API 抛掷默认速度（px/s，力度 1 倍） */
const DEFAULT_API_THROW_SPEED = 900;
/** 对外 API 抛掷速度上限（px/s，与物理甩抛上限同量级） */
const MAX_API_THROW_SPEED = 3600;

/** 解析注册实例列表（instances 优先，兼容旧单实例字段 instance 包装为单元素数组） */
const resolveWanted = (
  opt: PetPhysicsDriverOptions,
): readonly { id: string; size: number; fixed?: boolean }[] | null => {
  if (opt.instances !== undefined) {
    return opt.instances;
  }
  return opt.instance ? [opt.instance] : null;
};

/** 驱动器入参（循环选项 + 贴边回调） */
export type PetPhysicsDriverOptions = DriverLoopOptions & {
  /** 贴边状态回调（驱动器贴边/唤回时通知） */
  onPeek: (side: PeekSide | null) => void;
  /** 每帧快照回调（窗口跟随：按本体世界坐标设置窗口内容区边界） */
  onTick?: (snapshots: PetDriverSnapshot[]) => void;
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
  /** 读取实例渲染快照（拖动结束换算主进程持久化坐标） */
  getSnapshot?: (petId?: string) => PetDriverSnapshot | null;
};

/** 对外 API 动作入参（按实例路由） */
export type PetDriverApiMoveInput = {
  /** 目标实例 id */
  petId: string;
  /** 目标中心 x（窗口内 px） */
  x: number;
  /** 目标中心 y（窗口内 px） */
  y: number;
  /** 移动模式（direct 直达 / spring 弹簧 / line 匀速直线） */
  mode: 'direct' | 'spring' | 'line';
};

/** 对外 API 抛掷入参 */
export type PetDriverApiThrowInput = {
  /** 目标实例 id */
  petId: string;
  /** 角度（度，0=向右，90=向下） */
  angle: number;
  /** 力度倍率（已夹取） */
  power: number;
};

/** 桌宠物理驱动器（实例注册槽位 + rAF 循环 + 拖拽/弹弓/贴边控制） */
export const usePetPhysicsDriver = (options: PetPhysicsDriverOptions) => {
  /** 最新入参引用（rAF 闭包读取免重建循环） */
  const optionsRef = useRef(options);
  optionsRef.current = options;

  /** 读取世界坐标边界（缺省回退窗口内界） */
  const worldEdges = useCallback(() => {
    return (
      optionsRef.current.worldBounds ?? {
        minX: 0,
        minY: 0,
        maxX: window.innerWidth,
        maxY: window.innerHeight,
      }
    );
  }, []);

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
    inst.apiTarget = null;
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
    inst.apiTarget = null;
    /** 甩抛初速（gentle=温柔放下原地落下） */
    const physics = optionsRef.current.getPhysics();
    const velocity = computeThrowVelocity(inst.track, physics?.throwPower ?? 1);
    inst.track = [];
    inst.body.resting = false;
    inst.body.vx = velocity.gentle ? 0 : velocity.vx;
    inst.body.vy = velocity.gentle ? 0 : velocity.vy;
    // info 固定位置实例不保留甩抛初速，落点即最终位置
    if (inst.fixed) {
      inst.body.vx = 0;
      inst.body.vy = 0;
      inst.body.resting = true;
    }
    if (!last) {
      return;
    }
    // 贴边偷看：松手指针贴近左右世界边缘即贴边收起（露出可见条热区）
    const world = worldEdges();
    if (last.x <= world.minX + PEEK_TRIGGER_PX) {
      enterPeekOnInstance(inst, 'left', world);
      optionsRef.current.onPeek('left');
    } else if (last.x >= world.maxX - PEEK_TRIGGER_PX) {
      enterPeekOnInstance(inst, 'right', world);
      optionsRef.current.onPeek('right');
    }
  }, [worldEdges]);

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
    inst.apiTarget = null;
    inst.body.resting = false;
    inst.body.vy = -SLINGSHOT_SPEED;
  }, [instanceById, primaryInstance]);

  /** 贴边唤回：实例回到边缘内侧位置并恢复物理（petId 缺省取首个贴边实例） */
  const wake = useCallback((petId?: string): void => {
    const inst = petId ? instanceById(petId) : primaryInstance();
    if (!inst || !inst.peekSide) {
      return;
    }
    wakeInstance(inst, worldEdges());
    optionsRef.current.onPeek(null);
  }, [instanceById, primaryInstance, worldEdges]);

  /**
   * 对外 API 位置移动（归一化坐标已由调用方换算为窗口内像素）
   * @returns 夹取后的实际目标坐标（窗口内 px）
   */
  const moveToApi = useCallback(
    (input: PetDriverApiMoveInput): { x: number; y: number } => {
      const inst = instanceById(input.petId);
      const world = worldEdges();
      /** 目标中心（按刚体半边长夹取到世界边界内） */
      const half = inst ? inst.body.size / 2 : 0;
      const x = Math.min(Math.max(input.x, world.minX + half), Math.max(world.minX + half, world.maxX - half));
      const y = Math.min(Math.max(input.y, world.minY + half), Math.max(world.minY + half, world.maxY - half));
      if (!inst) {
        return { x, y };
      }
      // info 移动不打断动画：仅改物理目标；拖拽中/贴边中忽略
      if (inst.dragging || inst.peekSide) {
        return { x, y };
      }
      inst.body.resting = false;
      if (input.mode === 'direct') {
        inst.apiTarget = null;
        inst.body.x = x;
        inst.body.y = y;
        inst.body.vx = 0;
        inst.body.vy = 0;
      } else {
        inst.apiTarget = { x, y, mode: input.mode };
      }
      return { x, y };
    },
    [instanceById, worldEdges],
  );

  /** 对外 API 抛掷：按角度与力度给初速度（物理接管；拖拽/贴边中忽略） */
  const throwApi = useCallback(
    (input: PetDriverApiThrowInput): boolean => {
      const inst = instanceById(input.petId);
      if (!inst || inst.dragging || inst.peekSide) {
        return false;
      }
      /** 弧度 */
      const rad = (input.angle * Math.PI) / 180;
      /** 初速（力度按默认抛掷上限映射） */
      const speed = Math.min(
        Math.max(input.power, 0) * DEFAULT_API_THROW_SPEED,
        MAX_API_THROW_SPEED,
      );
      inst.apiTarget = null;
      inst.squash = null;
      inst.body.resting = false;
      inst.body.vx = Math.cos(rad) * speed;
      inst.body.vy = Math.sin(rad) * speed;
      return true;
    },
    [instanceById],
  );

  /** 被撞动量注入（跨窗碰撞：目标窗口接收发起方回传的初速） */
  const applyImpulse = useCallback(
    (petId: string, vx: number, vy: number): void => {
      const inst = instanceById(petId);
      if (!inst || inst.peekSide) {
        return;
      }
      inst.apiTarget = null;
      inst.squash = null;
      inst.body.resting = false;
      inst.body.vx += vx;
      inst.body.vy += vy;
    },
    [instanceById],
  );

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
      inst.apiTarget = null;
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
    /** 快照发布器（refs 同步 + setState；静止时浅比较跳过，防整树 60fps 重渲） */
    const publish = (next: PetDriverSnapshot[]): void => {
      /** 上一帧快照 */
      const prev = snapshotsRef.current;
      // info 全部字段逐一比对：无变化则仅刷 refs 不 setState（数组引用恒新，浅比较需逐实例逐字段）
      const unchanged =
        prev.length === next.length &&
        prev.every((item, index) => {
          const other = next[index];
          return (
            item.id === other.id &&
            item.x === other.x &&
            item.y === other.y &&
            item.size === other.size &&
            item.facing === other.facing &&
            item.scaleY === other.scaleY &&
            item.peeked === other.peeked
          );
        });
      snapshotsRef.current = next;
      if (!unchanged) {
        setSnapshots(next);
      }
      // info 窗口跟随：每帧把本体世界坐标交给上层换算窗口内容区边界
      optionsRef.current.onTick?.(next);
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
    () => ({
      snapshots,
      getSnapshot,
      beginDrag,
      moveDrag,
      endDrag,
      slingshot,
      wake,
      resetToInitial,
      moveToApi,
      throwApi,
      applyImpulse,
    }),
    [
      snapshots,
      getSnapshot,
      beginDrag,
      moveDrag,
      endDrag,
      slingshot,
      wake,
      resetToInitial,
      moveToApi,
      throwApi,
      applyImpulse,
    ],
  );
};
