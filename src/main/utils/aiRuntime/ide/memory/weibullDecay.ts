/**
 * weibullDecay — 分类型 Weibull 记忆衰减（洋葱圈纯函数）
 * 单一线性新鲜度斜率替换为分类型 Weibull 生存函数 exp(-((age/eta)^k))：
 * 每类记忆有独立形状 k 与尺度 eta（小时），eta 越大衰减越慢、k 越小长尾保留越强。
 */

import type { MemoryType } from './memoryTypesCore';

/** Weibull 参数（k=形状，eta=尺度小时） */
export interface WeibullParams {
  readonly k: number;
  readonly eta: number;
}

/** 分类型 Weibull 参数表（长尾类 eta 大 k 小；瞬时类 eta 小 k 大） */
export const WEIBULL_PARAMS = {
  profile: { k: 0.3, eta: 8760.0 },
  preference: { k: 0.4, eta: 4380.0 },
  relationship: { k: 0.35, eta: 8760.0 },
  learning: { k: 0.7, eta: 1440.0 },
  fact: { k: 0.8, eta: 720.0 },
  entity: { k: 0.5, eta: 4380.0 },
  setup: { k: 0.6, eta: 2160.0 },
  pattern: { k: 0.6, eta: 1680.0 },
  context: { k: 0.85, eta: 360.0 },
  observation: { k: 0.9, eta: 480.0 },
  artifact: { k: 0.75, eta: 2160.0 },
  project: { k: 0.85, eta: 1080.0 },
  goal: { k: 0.9, eta: 720.0 },
  decision: { k: 1.0, eta: 336.0 },
  commitment: { k: 1.0, eta: 240.0 },
  event: { k: 1.2, eta: 168.0 },
  instruction: { k: 0.9, eta: 480.0 },
  error: { k: 1.1, eta: 336.0 },
  issue: { k: 1.1, eta: 336.0 },
  request: { k: 1.5, eta: 72.0 },
  general: { k: 1.0, eta: 168.0 },
} as const satisfies Record<string, WeibullParams>;

/** Weibull 记忆类型（参数表键集合） */
export type WeibullMemoryType = keyof typeof WEIBULL_PARAMS;

/** 未登记类型回退指数衰减的半衰期（小时） */
export const DEFAULT_HALFLIFE_HOURS = 168.0;

/** 五类记忆 → Weibull 类型映射（yuna 记忆分类到分型参数） */
const MEMORY_TYPE_TO_WEIBULL: Record<MemoryType, WeibullMemoryType> = {
  user: 'preference',
  feedback: 'instruction',
  project: 'project',
  reference: 'fact',
  session: 'event',
};

/** 五类记忆映射为 Weibull 类型 */
export function memoryTypeToWeibullType(type: MemoryType): WeibullMemoryType {
  return MEMORY_TYPE_TO_WEIBULL[type];
}

/** 参数查表（未登记返回 undefined） */
function paramsFor(memoryType: string): WeibullParams | undefined {
  return (WEIBULL_PARAMS as Record<string, WeibullParams>)[memoryType];
}

/**
 * 按龄期（小时）计算 Weibull 衰减因子（0~1；未登记类型回退指数半衰期）
 */
export function weibullDecayFactor(ageHours: number, memoryType = 'general'): number {
  if (!Number.isFinite(ageHours) || ageHours <= 0) {
    return 1.0;
  }
  const params = paramsFor(memoryType);
  if (!params) {
    return Math.exp(-ageHours / DEFAULT_HALFLIFE_HOURS);
  }
  if (params.eta <= 0) {
    return 0.0;
  }
  return Math.exp(-((ageHours / params.eta) ** params.k));
}

/** 时间戳解析（毫秒数 / Date / ISO 字符串；非法返回 null） */
function parseTimestamp(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Date(value) : null;
  }
  const normalized = value.replace('Z', '+00:00');
  const parsed = new Date(normalized);
  if (Number.isFinite(parsed.getTime())) {
    return parsed;
  }
  // info 仅日期串（YYYY-MM-DD）回退本地零点解析
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized.slice(0, 26));
  if (dateOnly) {
    const fallback = new Date(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3]),
    );
    return Number.isFinite(fallback.getTime()) ? fallback : null;
  }
  return null;
}

/**
 * 记忆时间戳 → 新鲜度权重（0~1；未来时间视为 1.0）
 * halflifeHours 显式给出时按其指数衰减（覆盖分型参数）
 */
export function weibullBoost(
  timestamp: string | number | Date | null | undefined,
  queryTimeMs: number = Date.now(),
  memoryType = 'general',
  halflifeHours?: number | null,
): number {
  const memoryTime = parseTimestamp(timestamp);
  if (!memoryTime || !Number.isFinite(queryTimeMs)) {
    return 0.0;
  }
  const ageHours = (queryTimeMs - memoryTime.getTime()) / 3_600_000.0;
  if (ageHours < 0) {
    return 1.0;
  }
  if (halflifeHours !== null && halflifeHours !== undefined) {
    if (halflifeHours <= 0) {
      return 0.0;
    }
    return Math.exp(-ageHours / halflifeHours);
  }
  return weibullDecayFactor(ageHours, memoryType);
}
