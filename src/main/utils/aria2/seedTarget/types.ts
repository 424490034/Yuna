/** 做种目标 */
export interface SeedTarget {
  /** 分享率目标，0 表示不限制 */
  seedRatio: number;
  /** 做种时长目标（分钟），0 表示不限制 */
  seedTime: number;
}

/** 做种目标补丁 */
export interface SeedTargetPatch {
  /** 分享率目标，缺省表示沿用原值 */
  seedRatio?: number;
  /** 做种时长目标（分钟），缺省表示沿用原值 */
  seedTime?: number;
}

/** 做种目标字段 */
export type SeedTargetField =
  | 'seedRatio'
  | 'seedTime'
  | 'seedTarget'
  | 'seedTargetState';

/** 默认做种目标 */
export const DEFAULT_SEED_TARGET: SeedTarget = {
  seedRatio: 1,
  seedTime: 0,
};

/** 做种目标取值范围 */
export const SEED_TARGET_LIMITS = {
  seedRatio: { min: 0, max: 100 },
  seedTime: { min: 0, max: 525600 },
} as const;

/** 达到目标的原因 */
export type SeedTargetReachedReason = 'ratio' | 'time';

/** 做种进度 */
export interface SeedTargetProgress {
  /** 已完成下载字节数 */
  completedBytes: number;
  /** 已上传字节数 */
  uploadedBytes: number;
  /** 已做种秒数，未知时为 null */
  seededSeconds: number | null;
}

/** 做种目标评估结果 */
export interface SeedTargetEvaluation {
  /** 当前分享率，无法计算时为 null */
  ratio: number | null;
  /** 是否达到分享率目标 */
  ratioReached: boolean;
  /** 是否达到做种时长目标 */
  timeReached: boolean;
  /** 是否达到任一目标 */
  reached: boolean;
  /** 达到目标的原因 */
  reason: SeedTargetReachedReason | null;
}

/** 达到目标后的动作 */
export type SeedTargetAction = 'stop' | 'none';

/** 做种目标动作判定入参 */
export interface SeedTargetActionInput {
  /** 是否已达到目标 */
  reached: boolean;
  /** aria2 任务状态 */
  status: string;
  /** 任务是否处于做种状态 */
  isSeeding: boolean;
}

/** 任务状态概要 */
export interface SeedTargetTaskStatus {
  /** aria2 任务状态 */
  status: string;
  /** 是否 BT 任务 */
  isBt: boolean;
}

/** 做种目标任务操作端口 */
export interface SeedTargetTaskPort {
  /** 查询任务状态 */
  getStatus(gid: string): Promise<SeedTargetTaskStatus>;
  /** 修改任务选项 */
  changeOptions(gid: string, options: Record<string, string>): Promise<void>;
  /** 暂停任务 */
  pause(gid: string): Promise<void>;
  /** 恢复任务 */
  resume(gid: string): Promise<void>;
}

/** 应用做种目标入参 */
export interface ApplySeedTargetInput {
  /** 任务 GID */
  gid: string;
  /** 目标补丁 */
  patch: SeedTargetPatch;
}

/** 应用做种目标结果 */
export interface ApplySeedTargetResult {
  /** 任务 GID */
  gid: string;
  /** 是否成功 */
  success: boolean;
  /** 是否在应用期间暂停并恢复 */
  paused: boolean;
  /** 实际应用的目标补丁 */
  applied: SeedTargetPatch;
  /** 失败原因 */
  error: string;
}
