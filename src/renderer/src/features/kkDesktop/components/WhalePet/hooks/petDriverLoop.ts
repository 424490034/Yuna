/**
 * petDriverLoop — 驱动器 rAF 单帧推进（门控/resize/暂停判定 + tick 调度）。
 *
 * 从 usePetPhysicsDriver 拆分：createDriverTickFrame 返回闭包 tickFrame，
 * 由 hook 的 rAF 循环每帧调用；实例状态经 refs 由 hook 持有。
 */
import { DEFAULT_PET_PHYSICS, DT_MAX, type PetPhysicsConfigInput } from '../physics/constants';
import {
  type PetDriverTickInstance,
  type PetDriverTickOptions,
  tickPetDriverInstances,
} from './petDriverTick';
import { syncInstancesToMulti, type DriverInstance } from './petDriverInstance';
import { writebackAndSnapshot, type PetDriverSnapshot } from './petDriverFrame';
import type { MutableRefObject } from 'react';
import type { PetPhase } from './usePetAnimation';

/** 物理启动等待铺放推送的超时（ms，超时用兜底位置启动） */
const READY_TIMEOUT_MS = 2000;

/** 循环依赖 refs */
export type DriverLoopRefs = {
  /** 实例内部状态（rAF 直写） */
  instancesRef: MutableRefObject<DriverInstance[]>;
  /** 上一帧时间戳 */
  lastFrameRef: MutableRefObject<number>;
  /** 挂载时刻（铺放等待超时用） */
  mountedAtRef: MutableRefObject<number>;
  /** 物理已启动标记 */
  startedRef: MutableRefObject<boolean>;
  /** 上一帧窗口尺寸（resize 检测） */
  lastSizeRef: MutableRefObject<{ width: number; height: number } | null>;
};

/** 世界坐标物理边界（多窗口一宠一窗：物理在世界坐标推进，窗口逐帧跟随本体） */
export type PetWorldBounds = {
  /** 左界 */
  minX: number;
  /** 上界 */
  minY: number;
  /** 右界 */
  maxX: number;
  /** 下界 */
  maxY: number;
};

/** 循环依赖配置 */
export type DriverLoopOptions = {
  /** 注册实例列表（多实例；null=禁用驱动器；兼容旧单实例字段 instance） */
  instances?: readonly { id: string; size: number; fixed?: boolean }[] | null;
  /** 注册实例（单实例兼容入口；instances 未给时生效） */
  instance?: { id: string; size: number; fixed?: boolean } | null;
  /** 初始中心坐标（世界坐标；多实例铺开基点） */
  initialCenter: { x: number; y: number };
  /** 世界坐标物理边界（缺省用窗口内界 0..innerWidth/Height） */
  worldBounds?: PetWorldBounds;
  /** 铺放推送是否已就绪 */
  ready: boolean;
  /** 面板模式暂停 */
  suspend: boolean;
  /** 物理配置求值（settings.physics 实时读取） */
  getPhysics: () => PetPhysicsConfigInput | null | undefined;
  /** 当前阶段引用（睡觉阶段暂停物理） */
  phaseRef: MutableRefObject<PetPhase>;
  /** 移动速度回调（动画 moves 池判定） */
  onLocomotion: (speed: number) => void;
  /** 远端实例状态读取（跨窗碰撞：其他窗口上报的世界坐标包围盒与速度） */
  remoteStates?: () => Record<
    string,
    { x: number; y: number; vx: number; vy: number; size: number; bottomPad: number }
  >;
  /** 碰撞发起回调（把动量经主进程转发给目标窗口） */
  onCollide?: (targetId: string, vx: number, vy: number) => void;
};

/** 快照发布器类型（hook 内 setSnapshots + refs 写入） */
export type SnapshotPublisher = (snapshots: PetDriverSnapshot[]) => void;

/** 解析注册实例列表（instances 优先，兼容旧单实例字段 instance 包装为单元素数组） */
const resolveWantedInstances = (
  opt: DriverLoopOptions,
): readonly { id: string; size: number; fixed?: boolean }[] | null => {
  if (opt.instances !== undefined) {
    return opt.instances;
  }
  return opt.instance ? [opt.instance] : null;
};

/** 创建驱动器单帧推进闭包 */
export function createDriverTickFrame(
  refs: DriverLoopRefs,
  optionsRef: MutableRefObject<DriverLoopOptions>,
  publish: SnapshotPublisher,
): () => void {
  /** 单帧推进 */
  return (): void => {
    const opt = optionsRef.current;
    const now = performance.now();
    /** 帧间隔（夹取 DT_MAX，保证弹簧 dt 语义） */
    const dt = Math.min(Math.max((now - refs.lastFrameRef.current) / 1000, 0), DT_MAX);
    refs.lastFrameRef.current = now;

    // 同步实例注册（多实例 id/size 变化）与窗口尺寸
    syncInstancesToMulti(refs.instancesRef.current, resolveWantedInstances(opt), opt.initialCenter);
    const instances = refs.instancesRef.current;
    if (instances.length === 0) {
      return;
    }
    // info 世界坐标边界：多窗口模型传显示器工作区并集；缺省回退窗口内界
    const bounds = opt.worldBounds ?? {
      minX: 0,
      minY: 0,
      maxX: window.innerWidth,
      maxY: window.innerHeight,
    };
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;

    // 铺放就绪门控：推送到达或超时前不启动物理（避免兜底位置抢跑真初始位置）
    if (!refs.startedRef.current) {
      if (!opt.ready && now - refs.mountedAtRef.current < READY_TIMEOUT_MS) {
        return;
      }
      refs.startedRef.current = true;
      instances[0].body.x = opt.initialCenter.x;
      instances[0].body.y = opt.initialCenter.y;
    }

    // 世界边界变化检测：主动解除 resting 并夹回界内（stepBody resting 早退不校验边界）
    const lastSize = refs.lastSizeRef.current;
    if (lastSize && (lastSize.width !== width || lastSize.height !== height)) {
      for (const inst of instances) {
        inst.body.resting = false;
        const half = inst.body.size / 2;
        inst.body.x = Math.min(Math.max(inst.body.x, bounds.minX + half), bounds.maxX - half);
        inst.body.y = Math.min(Math.max(inst.body.y, bounds.minY + half), bounds.maxY - half);
      }
    }
    refs.lastSizeRef.current = { width, height };

    // 睡觉/贴边/面板模式 → 实例冻结（tick 入参 paused 标记）
    const phase = opt.phaseRef.current;
    const asleep = phase === 'sleep-enter' || phase === 'sleep-loop';

    // 组装 tick 入参并推进一帧
    const tickInput: PetDriverTickInstance[] = instances.map((inst) => ({
      id: inst.id,
      body: { ...inst.body },
      dragging: inst.dragging,
      dragTarget: inst.dragTarget,
      apiTarget: inst.apiTarget,
      paused: asleep || inst.peekSide !== null || opt.suspend,
      fixed: inst.fixed,
    }));
    const tickOptions: PetDriverTickOptions = {
      bounds,
      physics: opt.getPhysics() ?? DEFAULT_PET_PHYSICS,
    };
    const stepped = tickPetDriverInstances(tickInput, dt, tickOptions);
    // info 对外 API 位置到达即清除目标（避免持续吸附；容差 1px）
    for (let i = 0; i < stepped.length; i++) {
      const target = stepped[i].apiTarget;
      if (!target) {
        continue;
      }
      const body = stepped[i].body;
      if (Math.hypot(target.x - body.x, target.y - body.y) <= 1) {
        instances[i].apiTarget = null;
      }
    }

    // info 跨窗碰撞：与其它窗口上报的实例做分离 + 反弹，较快方发起并回传动量（单侧结算避免双弹）
    const remotes = opt.remoteStates?.() ?? {};
    if (opt.onCollide && !asleep && !opt.suspend) {
      for (const inst of stepped) {
        /** 本实例半边长 */
        const half = inst.body.size / 2;
        for (const [rid, remote] of Object.entries(remotes)) {
          if (rid === inst.id || !remote || remote.size <= 0) {
            continue;
          }
          /** 远端中心 */
          const rcx = remote.x + remote.size / 2;
          const rcy = remote.y + remote.size / 2;
          /** 中心距 */
          const dx = inst.body.x - rcx;
          const dy = inst.body.y - rcy;
          const dist = Math.hypot(dx, dy);
          /** 分离临界距 */
          const minDist = half + remote.size / 2;
          if (dist <= 0.001 || dist >= minDist) {
            continue;
          }
          /** 双方速度（仅较快方发起，等价「飞行方撞目标」） */
          const localSpeed = Math.hypot(inst.body.vx, inst.body.vy);
          const remoteSpeed = Math.hypot(remote.vx, remote.vy);
          if (localSpeed + 1 < remoteSpeed) {
            continue;
          }
          /** 法线（本地指向外） */
          const nx = dx / dist;
          const ny = dy / dist;
          /** 位置分离 */
          const overlap = minDist - dist;
          inst.body.x += nx * overlap;
          inst.body.y += ny * overlap;
          /** 速度沿法线反弹 */
          const vn = inst.body.vx * nx + inst.body.vy * ny;
          if (vn < 0) {
            inst.body.vx -= 2 * vn * nx;
            inst.body.vy -= 2 * vn * ny;
          }
          /** 回传动量给目标窗口（反向法线 + 最小推力） */
          const push = Math.max(120, localSpeed * 0.6);
          opt.onCollide(rid, nx * push, ny * push);
        }
      }
    }

    // 写回 + 落地挤压 + 朝向 + 快照发布
    const nextSnapshots = writebackAndSnapshot({
      instances,
      before: tickInput.map((item) => item.body),
      after: stepped.map((item) => item.body),
      now,
      onLocomotion: opt.onLocomotion,
    });
    publish(nextSnapshots);
  };
}
