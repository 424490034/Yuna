/**
 * sharpshooterMemoryTypes — Sharpshooter 记忆共享类型与守卫
 *
 * 统一候选、记录、事件与状态的字段口径，供抽取、整理与持久化模块复用。
 */

/** 记忆类别列表（顺序即展示优先级） */
export const SHARPSHOOTER_MEMORY_KINDS = ['preference', 'decision', 'constraint', 'fact'] as const;

/** 记忆类别 */
export type SharpshooterMemoryKind = (typeof SHARPSHOOTER_MEMORY_KINDS)[number];

/** 记忆来源列表 */
export const SHARPSHOOTER_MEMORY_SOURCES = ['user', 'assistant', 'tool', 'session'] as const;

/** 记忆来源 */
export type SharpshooterMemorySource = (typeof SHARPSHOOTER_MEMORY_SOURCES)[number];

/** 记忆状态列表 */
export const SHARPSHOOTER_MEMORY_STATUSES = ['active', 'superseded', 'rejected'] as const;

/** 记忆状态 */
export type SharpshooterMemoryStatus = (typeof SHARPSHOOTER_MEMORY_STATUSES)[number];

/** 历史事件类型列表 */
export const SHARPSHOOTER_MEMORY_EVENT_TYPES = ['added', 'merged', 'superseded', 'rejected'] as const;

/** 历史事件类型 */
export type SharpshooterMemoryEventType = (typeof SHARPSHOOTER_MEMORY_EVENT_TYPES)[number];

/** 默认记忆配额 */
export const SHARPSHOOTER_MEMORY_DEFAULT_QUOTA = 500;

/** 记忆配额硬上限 */
export const SHARPSHOOTER_MEMORY_HARD_QUOTA = 5000;

/** 默认历史上限 */
export const SHARPSHOOTER_HISTORY_DEFAULT_LIMIT = 200;

/** 历史硬上限 */
export const SHARPSHOOTER_HISTORY_HARD_LIMIT = 2000;

/** 类别展示序号 */
export const SHARPSHOOTER_KIND_RANK: Record<SharpshooterMemoryKind, number> = {
  preference: 0,
  decision: 1,
  constraint: 2,
  fact: 3,
};

/** 状态排序序号（活跃优先） */
export const SHARPSHOOTER_STATUS_RANK: Record<SharpshooterMemoryStatus, number> = {
  active: 0,
  superseded: 1,
  rejected: 2,
};

/** 来源展示序号 */
export const SHARPSHOOTER_SOURCE_RANK: Record<SharpshooterMemorySource, number> = {
  user: 0,
  assistant: 1,
  tool: 2,
  session: 3,
};

/** 候选记忆 */
export interface SharpshooterMemoryCandidate {
  /** 稳定标识（由类别与去重键派生） */
  id: string;
  /** 去重键（类别 + 归一化正文） */
  dedupeKey: string;
  /** 记忆类别 */
  kind: SharpshooterMemoryKind;
  /** 正文 */
  text: string;
  /** 主要来源 */
  source: SharpshooterMemorySource;
  /** 置信度（0~1） */
  confidence: number;
  /** 标签 */
  tags: string[];
  /** 创建时间（毫秒） */
  createdAt: number;
}

/** 已落库记忆 */
export interface SharpshooterMemoryRecord extends SharpshooterMemoryCandidate {
  /** 生命周期状态 */
  status: SharpshooterMemoryStatus;
  /** 更新时间（毫秒） */
  updatedAt: number;
  /** 累计来源（含合并来源） */
  sources: SharpshooterMemorySource[];
  /** 取代当前记录的新记录标识 */
  supersededBy?: string;
  /** 被拒绝原因 */
  rejectedReason?: string;
}

/** 记忆历史事件 */
export interface SharpshooterMemoryEvent {
  /** 事件标识 */
  id: string;
  /** 事件类型 */
  type: SharpshooterMemoryEventType;
  /** 发生时间（毫秒） */
  at: number;
  /** 关联记忆标识 */
  memoryId: string;
  /** 关联的对照记忆标识 */
  relatedId?: string;
  /** 触发来源 */
  source: SharpshooterMemorySource;
  /** 事件原因 */
  reason?: string;
}

/** 记忆库状态 */
export interface SharpshooterMemoryState {
  /** 记忆记录 */
  memories: SharpshooterMemoryRecord[];
  /** 有界历史 */
  history: SharpshooterMemoryEvent[];
}

/** 判断记忆类别是否合法 */
export function isSharpshooterMemoryKind(value: unknown): value is SharpshooterMemoryKind {
  return typeof value === 'string' && (SHARPSHOOTER_MEMORY_KINDS as readonly string[]).includes(value);
}

/** 判断记忆来源是否合法 */
export function isSharpshooterMemorySource(value: unknown): value is SharpshooterMemorySource {
  return typeof value === 'string' && (SHARPSHOOTER_MEMORY_SOURCES as readonly string[]).includes(value);
}

/** 判断记忆状态是否合法 */
export function isSharpshooterMemoryStatus(value: unknown): value is SharpshooterMemoryStatus {
  return typeof value === 'string' && (SHARPSHOOTER_MEMORY_STATUSES as readonly string[]).includes(value);
}

/** 判断历史事件类型是否合法 */
export function isSharpshooterMemoryEventType(value: unknown): value is SharpshooterMemoryEventType {
  return typeof value === 'string' && (SHARPSHOOTER_MEMORY_EVENT_TYPES as readonly string[]).includes(value);
}

/** 稳定字符串比较（避免区域设置影响排序） */
export function compareSharpshooterStrings(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/** 归一化正文空白 */
export function normalizeSharpshooterText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** 去空、去重并排序字符串列表 */
export function normalizeSharpshooterStringList(values: readonly string[]): string[] {
  /** 去重集合 */
  const unique = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') {
      continue;
    }
    /** 去空白后的值 */
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      unique.add(trimmed);
    }
  }
  return [...unique].sort(compareSharpshooterStrings);
}

/** 将置信度收敛到 0~1 */
export function normalizeSharpshooterConfidence(value: unknown, fallback = 0.5): number {
  /** 安全回退值 */
  const safeFallback = typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : 0.5;
  /** 实际取值 */
  const candidate = typeof value === 'number' && Number.isFinite(value) ? value : safeFallback;
  return Math.min(1, Math.max(0, candidate));
}

/** 上限收敛参数 */
export interface SharpshooterLimitOptions {
  /** 原始上限 */
  value: number | undefined;
  /** 回退上限 */
  fallback: number;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
}

/** 将上限收敛到指定区间 */
export function clampSharpshooterLimit(options: SharpshooterLimitOptions): number {
  if (options.value === undefined || !Number.isFinite(options.value)) {
    return options.fallback;
  }
  return Math.min(options.max, Math.max(options.min, Math.floor(options.value)));
}

/** 创建空记忆状态 */
export function createSharpshooterMemoryState(): SharpshooterMemoryState {
  return { memories: [], history: [] };
}
