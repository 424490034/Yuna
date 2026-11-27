/**
 * physics/constants — 桌宠物理引擎纯函数模块共享常量与类型。
 *
 * 全部数值常量为物理规格精确值，禁止修改；
 * 类型仅在渲染层本地声明，不 import 渲染层外模块。
 */

/** 宠物刚体状态（x/y 为中心坐标，单位 px；速度单位 px/s） */
export interface PetBody {
  /** 中心 x 坐标 */
  x: number;
  /** 中心 y 坐标 */
  y: number;
  /** 水平速度 */
  vx: number;
  /** 垂直速度 */
  vy: number;
  /** 边长（px），碰撞质量∝size² */
  size: number;
  /** 是否已静止贴地 */
  resting: boolean;
}

/** 物理边界（窗口内可活动区域，单位 px） */
export interface Bounds {
  /** 左边界 */
  minX: number;
  /** 上边界 */
  minY: number;
  /** 右边界 */
  maxX: number;
  /** 下边界 */
  maxY: number;
}

/**
 * 物理引擎配置入参（与主进程 petSettingsSchema.ts 的 PetPhysicsConfig
 * 字段契约一致：gravity/restitution/groundFriction/ceilingBounce/
 * throwPower/petCollision/dragSpring；本地声明避免跨层 import）
 */
export interface PetPhysicsConfigInput {
  /** 重力加速度（0-5000） */
  gravity: number;
  /** 反弹系数（0-1） */
  restitution: number;
  /** 地面摩擦 */
  groundFriction: number;
  /** 触顶反弹 */
  ceilingBounce: boolean;
  /** 抛掷力度系数 */
  throwPower: number;
  /** 多实例间碰撞 */
  petCollision: boolean;
  /** 拖拽弹簧跟随 */
  dragSpring: boolean;
}

/** 轨迹采样点（t 为毫秒时间戳，x/y 单位 px） */
export interface TrackPoint {
  /** 采样 x 坐标 */
  x: number;
  /** 采样 y 坐标 */
  y: number;
  /** 毫秒时间戳 */
  t: number;
}

// —— 物理常量（精确值，禁改）——

/** 重力加速度（px/s²） */
export const GRAVITY = 1400;

/** 反弹系数（墙/地共用） */
export const RESTITUTION = 0.78;

/** 落地水平衰减（/s，指数） */
export const GROUND_FRICTION = 2.5;

/** 拖拽弹簧刚度 */
export const DRAG_SPRING_K = 200;

/** 拖拽弹簧阻尼（ζ≈1.06 过阻尼） */
export const DRAG_SPRING_C = 30;

/** 单子步最大位移（px） */
export const SUBSTEP_PX = 8;

/** 单帧最大子步数 */
export const SUBSTEP_MAX = 64;

/** 甩抛初速上限（px/s） */
export const THROW_CAP = 3600;

/** 低于该速度判温柔放下（px/s） */
export const THROW_MIN = 500;

/** 实例互撞恢复系数 */
export const COLLISION_E = 0.995;

/** 落地挤压总时长（ms） */
export const SQUASH_MS = 220;

/** 挤压压缩段时长占比（0~45% ease-in 压缩） */
export const SQUASH_COMPRESS_RATIO = 0.45;

/** 回弹过冲 scaleY 峰值 */
export const SQUASH_OVERSHOOT = 1.12;

/** 挤压深度映射最低落地速度（px/s） */
export const SQUASH_SPEED_MIN = 300;

/** 挤压深度映射最高落地速度（px/s） */
export const SQUASH_SPEED_MAX = 1500;

/** 最低落地速度对应压缩深度（scaleY 最小值） */
export const SQUASH_DEPTH_MAX = 0.75;

/** 最高落地速度对应压缩深度（scaleY 最小值） */
export const SQUASH_DEPTH_MIN = 0.55;

/** 轨迹窗口（ms） */
export const TRACK_MS = 200;

/** 端点均速统计窗口（ms） */
export const TRACK_AVG_MS = 150;

/** 末段加速增益上限（占比） */
export const TRACK_GAIN_MAX = 0.6;

/** 单帧最大时间步长（s） */
export const DT_MAX = 0.05;

/** 判静止水平速度阈值（px/s） */
export const RESTING_VX = 20;

/** 判静止垂直速度阈值（px/s） */
export const RESTING_VY = 30;

/** easeOutBack 过冲系数（由 SQUASH_OVERSHOOT=1.12 反解） */
export const SQUASH_BACK_C1 = 1.895;

/** easeOutBack 曲线峰值（供过冲归一化使用） */
export const SQUASH_EASE_MAX = 1 + (4 * SQUASH_BACK_C1 ** 3) / (27 * (SQUASH_BACK_C1 + 1) ** 2);

/** 默认物理引擎参数（与主进程 PetPhysicsConfig 默认值一致） */
export const DEFAULT_PET_PHYSICS: PetPhysicsConfigInput = {
  gravity: GRAVITY,
  restitution: RESTITUTION,
  groundFriction: GROUND_FRICTION,
  ceilingBounce: true,
  throwPower: 1.0,
  petCollision: true,
  dragSpring: true,
};
