/**
 * petDriverInstance — 物理驱动器实例内部状态与贴边/唤回纯操作。
 *
 * 实例状态由驱动器 rAF 直写；本模块提供创建、贴边收起（冻结于边缘
 * 可见条位置）与唤回（回到边缘内侧）的位置结算，均不依赖 React。
 */
import type { PetBody } from '../physics/constants';
import type { PeekSide } from './usePetWindow';

/** 贴边收起后保留的可见条宽（px，与 PeekEdge/PeekHit 同宽） */
export const PEEK_VISIBLE_PX = 40;

/** 对外 API 位置目标（spring=弹簧跟随；line=匀速直线） */
export interface ApiMoveTarget {
  /** 目标中心 x（窗口内） */
  x: number;
  /** 目标中心 y（窗口内） */
  y: number;
  /** 移动模式 */
  mode: 'spring' | 'line';
}

/** 驱动器实例内部状态（rAF 直写） */
export interface DriverInstance {
  /** 实例唯一 id */
  id: string;
  /** 刚体状态（x/y 为窗口内中心坐标） */
  body: PetBody;
  /** 朝向（显著 vx 驱动翻转） */
  facing: 'left' | 'right';
  /** 拖拽中 */
  dragging: boolean;
  /** 拖拽弹簧目标（窗口内中心坐标） */
  dragTarget: { x: number; y: number } | null;
  /** 对外 API 位置目标（非 null 时本帧朝目标移动） */
  apiTarget: ApiMoveTarget | null;
  /** 拖拽轨迹采样（200ms 窗口甩拽数据源，按时间升序） */
  track: { x: number; y: number; t: number }[];
  /** 落地挤压状态（null=无） */
  squash: { landSpeed: number; startAt: number } | null;
  /** 贴边收起方向（非 null 时实例冻结于贴边位置） */
  peekSide: PeekSide | null;
  /** 固定位置（不重力下落/不产生自由位移） */
  fixed: boolean;
}

/** 创建驱动器实例（初始中心为窗口内坐标） */
export const createDriverInstance = (
  id: string,
  size: number,
  center: { x: number; y: number },
  fixed = false,
): DriverInstance => ({
  id,
  body: {
    x: center.x,
    y: center.y,
    vx: 0,
    vy: 0,
    size,
    resting: false,
  },
  facing: 'left',
  dragging: false,
  dragTarget: null,
  apiTarget: null,
  track: [],
  squash: null,
  peekSide: null,
  fixed,
});

/** 世界坐标边界（贴边锚定用） */
export interface PetWorldEdges {
  /** 左界 */
  minX: number;
  /** 上界 */
  minY: number;
  /** 右界 */
  maxX: number;
  /** 下界 */
  maxY: number;
}

/** 进入贴边收起：实例冻结于世界边缘可见条位置（本体大部移出屏幕缘被裁切，露条即热区） */
export const enterPeekOnInstance = (
  inst: DriverInstance,
  side: PeekSide,
  world: PetWorldEdges,
): void => {
  inst.peekSide = side;
  inst.dragging = false;
  inst.apiTarget = null;
  inst.body.vx = 0;
  inst.body.vy = 0;
  inst.body.resting = true;
  // 刚体半边长
  const half = inst.body.size / 2;
  // 左贴边：本体大部移出世界左缘（露右条）；右贴边：大部移出世界右缘（露左条）
  inst.body.x =
    side === 'left' ? world.minX + PEEK_VISIBLE_PX - half : world.maxX - PEEK_VISIBLE_PX + half;
  inst.body.y = Math.min(Math.max(inst.body.y, world.minY + half), world.maxY - half);
};

/** 贴边唤回：实例回到世界边缘内侧位置并恢复物理运动 */
export const wakeInstance = (inst: DriverInstance, world: PetWorldEdges): void => {
  // 唤回前贴边方向
  const side = inst.peekSide;
  inst.peekSide = null;
  inst.apiTarget = null;
  inst.body.resting = false;
  inst.body.vx = 0;
  inst.body.vy = 0;
  const half = inst.body.size / 2;
  inst.body.x =
    side === 'left' ? world.minX + PEEK_VISIBLE_PX + half : world.maxX - PEEK_VISIBLE_PX - half;
};

/** 写入固定位置开关；从固定切回自由时解除 resting，让重力重新接管 */
const applyFixedFlag = (inst: DriverInstance, next: boolean): void => {
  if (inst.fixed === next) {
    return;
  }
  inst.fixed = next;
  if (!next) {
    inst.body.resting = false;
    inst.body.vx = 0;
    inst.body.vy = 0;
  }
};

/** 同步实例注册表：id 变化重建（回初始位置）、size 变化仅更新边长；null 全部注销 */
export const syncInstancesTo = (
  list: DriverInstance[],
  wanted: { id: string; size: number; fixed?: boolean } | null,
  initialCenter: { x: number; y: number },
): DriverInstance[] => {
  if (!wanted) {
    list.length = 0;
    return list;
  }
  const existing = list.find((inst) => inst.id === wanted.id);
  if (existing) {
    existing.body.size = wanted.size;
    applyFixedFlag(existing, wanted.fixed === true);
    return list;
  }
  list.length = 0;
  list.push(createDriverInstance(wanted.id, wanted.size, initialCenter, wanted.fixed === true));
  return list;
};

/**
 * 多实例注册表同步：wanted 数组逐只同步。
 * 新增实例以初始中心创建追加；既有实例保留现场仅更新 size；消失实例注销；
 * 顺序按 wanted 重排（渲染与互撞次序稳定）。wanted null 清空全部。
 */
export const syncInstancesToMulti = (
  list: DriverInstance[],
  wanted: readonly { id: string; size: number; fixed?: boolean }[] | null,
  initialCenter: { x: number; y: number },
): DriverInstance[] => {
  if (!wanted || wanted.length === 0) {
    list.length = 0;
    return list;
  }
  /** 消失实例 id 集（注销） */
  const wantedIds = new Set(wanted.map((item) => item.id));
  for (let i = list.length - 1; i >= 0; i--) {
    if (!wantedIds.has(list[i].id)) {
      list.splice(i, 1);
    }
  }
  /** 按 wanted 顺序重排并补建缺失实例 */
  const rebuilt: DriverInstance[] = [];
  for (const item of wanted) {
    const existing = list.find((inst) => inst.id === item.id);
    if (existing) {
      existing.body.size = item.size;
      applyFixedFlag(existing, item.fixed === true);
      rebuilt.push(existing);
    } else {
      rebuilt.push(createDriverInstance(item.id, item.size, initialCenter, item.fixed === true));
    }
  }
  list.length = 0;
  list.push(...rebuilt);
  return list;
};
