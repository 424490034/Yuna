import type { IdeUsageEvent } from '../aiRuntime/ide/chat/usageStatsService';
import type {
  PeakHoursSpec,
  PeakMode,
  PetModelPrice,
  PetSettings,
} from './petSettings';
import { DEFAULT_PEAK_HOURS, CN_STATUTORY_HOLIDAYS, CN_STATUTORY_WORKDAYS } from './petSettings';
import {
  applyPriceMarkup,
  normalizeModelKey,
  normalizeProviderKey,
} from '../../../shared/ide/petPricing';
import { uncachedInputTokens } from '../../../shared/ide/tokenUsage';

/** 峰谷判定上下文（从 PetSettings 提取的峰谷配置切片） */
export interface PeakPricingContext {
  mode: PeakMode;
  globalMultiplier: number;
  globalHours: PeakHoursSpec;
  holidays: string[];
  workdays: string[];
}

/** 从设置提取峰谷判定上下文（内置节假日表合并用户自定义表） */
export function buildPeakContext(settings: PetSettings): PeakPricingContext {
  return {
    mode: settings.peakMode,
    globalMultiplier: settings.peakMultiplier,
    globalHours: settings.peakHours,
    holidays: [...new Set([...CN_STATUTORY_HOLIDAYS, ...settings.holidays])],
    workdays: [...new Set([...CN_STATUTORY_WORKDAYS, ...settings.workdays])],
  };
}

/** 事件费用三桶 + 总额（元） */
export interface EventCostCny {
  /** 输入（缓存未命中）费用 */
  input: number;
  /** 输出费用 */
  output: number;
  /** 缓存读取费用 */
  cacheRead: number;
  /** 缓存写入费用 */
  cacheWrite: number;
  /** 合计 */
  total: number;
}

/** 单会话用量汇总（收工气泡数据源） */
export interface ThreadUsageSummary extends EventCostCny {
  /** 会话线程 id */
  threadId: string;
  /** 输入（缓存未命中）token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 计费事件数 */
  turnCount: number;
}

/** 北京小时桶（分时段看板数据源） */
export interface HourBucket extends EventCostCny {
  /** 北京小时（0-23） */
  hourKey: number;
  /** 输入（缓存未命中）token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 计费事件数 */
  turnCount: number;
  /** 高峰计价标记（1=高峰 0=空闲；按北京时间工作日 9-12/14-18） */
  peak: 0 | 1;
}

/** 北京日桶（日趋势看板数据源） */
export interface DayBucket extends EventCostCny {
  /** 北京日期（YYYY-MM-DD） */
  dayKey: string;
  /** 输入（缓存未命中）token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 计费事件数 */
  turnCount: number;
}

/** 北京时间偏移（毫秒；UTC+8） */
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 北京本地日期字段（Y/M/D/H/weekday） */
const beijingFields = (atMs: number): { y: number; m: number; d: number; h: number; day: number; dayKey: string } => {
  const shifted = new Date(atMs + BEIJING_OFFSET_MS);
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth() + 1,
    d: shifted.getUTCDate(),
    h: shifted.getUTCHours(),
    day: shifted.getUTCDay(),
    dayKey: `${shifted.getUTCFullYear()}-${mm}-${dd}`,
  };
};

/** 北京日期键（YYYY-MM-DD） */
const beijingDayKey = (atMs: number): string => beijingFields(atMs).dayKey;

/** 小时是否落在峰谷时段规格内（区间含头不含尾） */
const hourInSpec = (hour: number, spec: PeakHoursSpec): boolean =>
  spec.some(({ start, end }) => hour >= start && hour < end);

/**
 * 北京高峰判定（峰谷计价上下文版）
 * 节假日整天空闲；周末空闲但调休补班日按工作日；工作日按时段规格
 */
export const isBeijingPeakWith = (atMs: number, ctx: PeakPricingContext): boolean => {
  if (ctx.mode === 'off') {
    return false;
  }
  const { h, day, dayKey } = beijingFields(atMs);
  // info 节假日整天空闲（优先级最高）
  if (ctx.holidays.includes(dayKey)) {
    return false;
  }
  // info 周末补班日按工作日峰谷；普通周末整天空闲
  if (day === 0 || day === 6) {
    return ctx.workdays.includes(dayKey) && hourInSpec(h, ctx.globalHours);
  }
  return hourInSpec(h, ctx.globalHours);
};

/** 求和工具（null/undefined 视为 0） */
const sum = (value: number | undefined): number => (value ?? 0);

/**
 * 按模型 id 查价目：
 * 1. 归一化模型 id 精确匹配；跨 provider 开关关闭时还要求 provider 相同；
 * 2. 兼容历史命名空间前缀（价目 id 以 `/` 结尾，如 `deepseek/`）。
 */
export function findModelPrice(
  modelId: string,
  pricing: PetModelPrice[],
  providerId?: string,
): PetModelPrice | null {
  const modelKey = normalizeModelKey(modelId);
  const providerKey = providerId ? normalizeProviderKey(providerId) : '';
  /** 跨 provider 关闭时要求 provider 一致；事件缺 provider 时不做硬性拦截 */
  const providerMatches = (price: PetModelPrice): boolean =>
    price.crossProvider !== false ||
    !providerKey ||
    normalizeProviderKey(price.providerId) === providerKey;
  const exact = pricing.find(
    (price) => normalizeModelKey(price.modelId) === modelKey && providerMatches(price),
  );
  if (exact) {
    return exact;
  }
  return (
    pricing.find(
      (price) =>
        price.modelId.endsWith('/') &&
        modelId.startsWith(price.modelId) &&
        providerMatches(price),
    ) ?? null
  );
}

/** 单事件高峰单价解析：模型 peakMode 覆盖全局模式；双套价 > 独立倍数 > 全局倍数；非高峰/关闭返回 null（按空闲价） */
/** 判定某价目在给定时刻是否处于高峰（只读单模型峰谷配置，不再使用全局峰谷） */
const isPeakForPrice = (
  price: PetModelPrice,
  atMs: number,
  ctx: PeakPricingContext,
): boolean => {
  const mode: PeakMode = price.peakMode ?? 'off';
  if (mode === 'off') {
    return false;
  }
  const hoursSpec: PeakHoursSpec = price.peakHours ?? DEFAULT_PEAK_HOURS;
  const { h, day, dayKey } = beijingFields(atMs);
  const isWeekend = day === 0 || day === 6;
  const onHoliday = ctx.holidays.includes(dayKey);
  const onMakeupWorkday = isWeekend && ctx.workdays.includes(dayKey);
  return !onHoliday && (!isWeekend || onMakeupWorkday) && hourInSpec(h, hoursSpec);
};

/** 单事件高峰单价解析：仅使用模型自身峰谷配置；非高峰/关闭返回 null（按基础价） */
const resolvePeakPrice = (
  price: PetModelPrice,
  atMs: number,
  ctx: PeakPricingContext,
): { input: number; output: number; cacheRead: number; cacheWrite: number } | null => {
  if (!isPeakForPrice(price, atMs, ctx)) {
    return null;
  }
  const mode: PeakMode = price.peakMode ?? 'off';
  // info 双套价模式：模型录了任一 peak 桶价即按双套价（未录桶回退基础价）
  const hasExplicit =
    mode === 'explicit' ||
    (price.peakInput ?? 0) > 0 ||
    (price.peakOutput ?? 0) > 0 ||
    (price.peakCacheRead ?? 0) > 0 ||
    (price.peakCacheWrite ?? 0) > 0;
  if (hasExplicit) {
    return {
      input: price.peakInput ?? price.input,
      output: price.peakOutput ?? price.output,
      cacheRead: price.peakCacheRead ?? price.cacheRead,
      cacheWrite: price.peakCacheWrite ?? price.cacheWrite,
    };
  }
  // info 倍率模式：只使用模型独立倍数（缺省 1 不改变基础价）
  const multiplier =
    price.peakMultiplier && price.peakMultiplier > 0 ? price.peakMultiplier : 1;
  return {
    input: price.input * multiplier,
    output: price.output * multiplier,
    cacheRead: price.cacheRead * multiplier,
    cacheWrite: price.cacheWrite * multiplier,
  };
};

/** 单事件费用三桶计算（峰谷上下文版：high 事件按高峰价） */
export function computeEventCostCny(
  event: IdeUsageEvent,
  pricing: PetModelPrice[],
  ctx?: PeakPricingContext,
): EventCostCny {
  const price = findModelPrice(event.modelId, pricing, event.providerId);
  if (!price) {
    return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
  }
  // info 峰谷上下文缺省时按全空闲价（兼容旧调用）
  const active = ctx ? resolvePeakPrice(price, event.at, ctx) : null;
  const baseUnit = active ?? {
    input: price.input,
    output: price.output,
    cacheRead: price.cacheRead,
    cacheWrite: price.cacheWrite,
  };
  // info 先算峰谷价，再按模型加价配置统一加价
  const unit = {
    input: applyPriceMarkup(baseUnit.input, price.markupMode, price.markupValue),
    output: applyPriceMarkup(baseUnit.output, price.markupMode, price.markupValue),
    cacheRead: applyPriceMarkup(baseUnit.cacheRead, price.markupMode, price.markupValue),
    cacheWrite: applyPriceMarkup(baseUnit.cacheWrite, price.markupMode, price.markupValue),
  };
  // info 单价口径：元/百万 token
  const M = 1_000_000;
  // info input 为含缓存的总 prompt，费用桶只按真实未缓存输入计价，避免缓存命中被重复计费
  const uncachedInput = uncachedInputTokens(event.input, event.cacheRead, event.cacheWrite);
  const input = (uncachedInput / M) * unit.input;
  const output = (sum(event.output) / M) * unit.output;
  const cacheRead = (sum(event.cacheRead) / M) * unit.cacheRead;
  const cacheWrite = (sum(event.cacheWrite) / M) * unit.cacheWrite;
  const total = input + output + cacheRead + cacheWrite;
  return { input, output, cacheRead, cacheWrite, total };
}

/** 费用三桶累加 */
const addCost = (a: EventCostCny, b: EventCostCny): EventCostCny => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  total: a.total + b.total,
});

/** 按会话聚合用量与费用（fromMs 含头 / toMs 不含尾；ctx 缺省按全空闲价） */
export function aggregateThreadUsage(
  events: IdeUsageEvent[],
  threadId: string,
  fromMs: number,
  toMs: number,
  pricing: PetModelPrice[],
  ctx?: PeakPricingContext,
): ThreadUsageSummary {
  /** 空汇总 */
  const empty = {
    threadId,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    turnCount: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
  };
  for (const e of events) {
    if (e.threadId !== threadId || e.at < fromMs || e.at >= toMs) {
      continue;
    }
    const cost = computeEventCostCny(e, pricing, ctx);
    // info 输入桶按未缓存输入统计（与费用三桶同口径）
    empty.inputTokens += uncachedInputTokens(e.input, e.cacheRead, e.cacheWrite);
    empty.outputTokens += sum(e.output);
    empty.cacheReadTokens += sum(e.cacheRead);
    empty.cacheWriteTokens += sum(e.cacheWrite);
    empty.turnCount += 1;
    Object.assign(empty, addCost(empty, cost));
  }
  return empty;
}

/** 按北京小时聚合（fromMs..toMs 窗口内事件；ctx 缺省按全空闲价） */
export function aggregateUsageByHour(
  events: IdeUsageEvent[],
  fromMs: number,
  toMs: number,
  pricing: PetModelPrice[],
  ctx?: PeakPricingContext,
): HourBucket[] {
  /** 桶映射（北京小时 → 桶） */
  const map = new Map<number, HourBucket>();
  for (const e of events) {
    if (e.at < fromMs || e.at >= toMs) {
      continue;
    }
    const { h } = beijingFields(e.at);
    let bucket = map.get(h);
    if (!bucket) {
      bucket = {
        hourKey: h,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        turnCount: 0,
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
        peak: 0,
      };
      map.set(h, bucket);
    }
    // info 高峰标记按事件所属模型的单模型峰谷配置判定
    if (ctx) {
      const price = findModelPrice(e.modelId, pricing, e.providerId);
      if (price && isPeakForPrice(price, e.at, ctx)) {
        bucket.peak = 1;
      }
    }
    // info 输入桶按未缓存输入统计（与费用三桶同口径）
    bucket.inputTokens += uncachedInputTokens(e.input, e.cacheRead, e.cacheWrite);
    bucket.outputTokens += sum(e.output);
    bucket.cacheReadTokens += sum(e.cacheRead);
    bucket.cacheWriteTokens += sum(e.cacheWrite);
    bucket.turnCount += 1;
    Object.assign(bucket, addCost(bucket, computeEventCostCny(e, pricing, ctx)));
  }
  return [...map.values()].sort((a, b) => a.hourKey - b.hourKey);
}

/** 按北京日聚合（fromMs..toMs 窗口内事件） */
export function aggregateUsageByDay(
  events: IdeUsageEvent[],
  fromMs: number,
  toMs: number,
  pricing: PetModelPrice[],
  ctx?: PeakPricingContext,
): DayBucket[] {
  /** 桶映射（北京日期 → 桶） */
  const map = new Map<string, DayBucket>();
  for (const e of events) {
    if (e.at < fromMs || e.at >= toMs) {
      continue;
    }
    const key = beijingDayKey(e.at);
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        dayKey: key,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        turnCount: 0,
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
      };
      map.set(key, bucket);
    }
    // info 输入桶按未缓存输入统计（与费用三桶同口径）
    bucket.inputTokens += uncachedInputTokens(e.input, e.cacheRead, e.cacheWrite);
    bucket.outputTokens += sum(e.output);
    bucket.cacheReadTokens += sum(e.cacheRead);
    bucket.cacheWriteTokens += sum(e.cacheWrite);
    bucket.turnCount += 1;
    Object.assign(bucket, addCost(bucket, computeEventCostCny(e, pricing, ctx)));
  }
  return [...map.values()].sort((a, b) => a.dayKey.localeCompare(b.dayKey));
}
