/** 梦境系统类型定义 */

/** 梦境阶段 */
export type DreamingPhase = 'light' | 'deep' | 'rem';

/** 梦境配置 */
export interface DreamingConfig {
  /** 是否启用梦境系统 */
  enabled: boolean;
  /** 时区 */
  timezone: string;
  /** 调度表达式 */
  schedule: string;
  /** 记忆老化半衰期（天） */
  recencyHalfLifeDays: number;
  /** 最大年龄（天） */
  maxAgeDays: number;
}

/** 梦境统计信息 */
export interface DreamingStats {
  /** 短期记忆数量 */
  shortTermCount: number;
  /** 回忆信号数量 */
  recallSignalCount: number;
  /** 每日信号数量 */
  dailySignalCount: number;
  /** 总信号数量 */
  totalSignalCount: number;
  /** 阶段信号数量 */
  phaseSignalCount: number;
  /** 浅睡阶段命中次数 */
  lightPhaseHitCount: number;
  /** REM 阶段命中次数 */
  remPhaseHitCount: number;
  /** 已提升总数 */
  promotedTotal: number;
  /** 今日已提升数 */
  promotedToday: number;
  /** 存储路径 */
  storePath?: string;
  /** 阶段信号路径 */
  phaseSignalPath?: string;
  /** 最后提升时间 */
  lastPromotedAt?: string;
  /** 存储错误 */
  storeError?: string;
  /** 阶段信号错误 */
  phaseSignalError?: string;
}

/** 梦境状态响应 */
export interface DreamingStatus {
  /** 是否启用 */
  enabled: boolean;
  /** 配置信息 */
  config?: DreamingConfig;
  /** 统计信息 */
  stats?: DreamingStats;
  /** 下次运行时间 */
  nextRunAt?: string;
  /** 当前阶段 */
  currentPhase?: DreamingPhase;
  /** 是否正在运行 */
  isRunning?: boolean;
}

/** 梦境日记 */
export interface DreamDiary {
  /** 智能体 ID */
  agentId: string;
  /** 是否找到日记文件 */
  found: boolean;
  /** 日记文件路径 */
  path: string;
  /** 日记内容 */
  content?: string;
  /** 更新时间戳 */
  updatedAtMs?: number;
}

/** 记忆状态响应 */
export interface MemoryStatus {
  /** 智能体 ID */
  agentId: string;
  /** 提供商 ID */
  provider?: string;
  /** 嵌入状态 */
  embedding: {
    ok: boolean;
    error?: string;
  };
  /** 梦境状态 */
  dreaming?: DreamingStatus;
}

/** 梦境系统 API 响应 */
export interface DreamingApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}
