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
  convertPriceAmount,
  normalizeModelKey,
  normalizeProviderKey,
  type PriceCurrency,
} from '../../../shared/ide/petPricing';
import { uncachedInputTokens } from '../../../shared/ide/tokenUsage';
import { queryModelPricingCard } from '../aiRuntime/ide/stats/pricingCatalog';

/** 峰谷判定上下文（从 PetSettings 提取的峰谷配置与全局币种切片） */
export interface PeakPricingContext {
  mode: PeakMode;
  globalMultiplier: number;
  globalHours: PeakHoursSpec;
  holidays: string[];
  workdays: string[];
  /** 全局统计币种（费用统一换算到该币种） */
  currency: PriceCurrency;
  /** 1 USD = ? CNY（<=0 表示未配置） */
  usdToCny: number;
}

/** 从设置提取峰谷判定上下文（内置节假日表合并用户自定义表） */
export function buildPeakContext(settings: PetSettings): PeakPricingContext {
  return {
    mode: settings.peakMode,
    globalMultiplier: settings.peakMultiplier,
    globalHours: settings.peakHours,
    holidays: [...new Set([...CN_STATUTORY_HOLIDAYS, ...settings.holidays])],
    workdays: [...new Set([...CN_STATUTORY_WORKDAYS, ...settings.workdays])],
    currency: settings.pricingCurrency,
    usdToCny: settings.usdToCny,
  };
}

/** 事件费用四桶 + 总额（全局币种） */
export interface EventCost {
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
  /** 缓存节省（相对全量未缓存输入的差额；可能为 0） */
  saved?: number;
}

/** 旧名兼容（元口径时代的导出名） */
export type EventCostCny = EventCost;

/** 单会话用量汇总（收工气泡数据源） */
export interface ThreadUsageSummary extends EventCost {
  /** 汇总币种（全局统计币种） */
  currency: PriceCurrency;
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
export interface HourBucket extends EventCost {
  /** 汇总币种（全局统计币种） */
  currency: PriceCurrency;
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
export interface DayBucket extends EventCost {
  /** 汇总币种（全局统计币种） */
  currency: PriceCurrency;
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
 * 1. provider 精确匹配优先；
 * 2. 未单独配置时沿用 crossProvider 的同模型价目（整条继承，含币种）；
 * 3. 兼容历史命名空间前缀（价目 id 以 `/` 结尾，如 `deepseek/`）。
 */
export function findModelPrice(
  modelId: string,
  pricing: PetModelPrice[],
  providerId?: string,
): PetModelPrice | null {
  const modelKey = normalizeModelKey(modelId);
  const providerKey = providerId ? normalizeProviderKey(providerId) : '';
  /** provider 精确匹配（事件缺 provider 时不做硬性拦截） */
  const providerExact = (price: PetModelPrice): boolean =>
    !providerKey || normalizeProviderKey(price.providerId) === providerKey;
  /** 跨 provider 继承（必须显式开启） */
  const crossProvider = (price: PetModelPrice): boolean =>
    price.crossProvider !== false && (!providerKey || normalizeProviderKey(price.providerId) !== providerKey);
  /** 模型精确匹配 */
  const exactModel = (price: PetModelPrice): boolean => normalizeModelKey(price.modelId) === modelKey;
  /** 历史前缀匹配 */
  const prefixModel = (price: PetModelPrice): boolean =>
    price.modelId.endsWith('/') && modelId.startsWith(price.modelId);
  return (
    pricing.find((price) => exactModel(price) && providerExact(price)) ??
    pricing.find((price) => exactModel(price) && crossProvider(price)) ??
    pricing.find((price) => prefixModel(price) && providerExact(price)) ??
    pricing.find((price) => prefixModel(price) && crossProvider(price)) ??
    null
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

/** 按设置价目自身币种计算四桶费用（峰谷 + 加价） */
const computePricedCost = (
  event: IdeUsageEvent,
  price: PetModelPrice,
  ctx?: PeakPricingContext,
): EventCost => {
  // info 峰谷上下文缺省时按全空闲价（兼容旧调用）
  const active = ctx ? resolvePeakPrice(price, event.at, ctx) : null;
  const baseUnit = active ?? {
    input: price.input,
    output: price.output,
    cacheRead: price.cacheRead,
    cacheWrite: price.cacheWrite,
  };
  // info 先算峰谷价，再按模型加价配置统一加价（固定金额按价目自身币种；负价归 0 防虚减耗用）
  const nonNegative = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
  const unit = {
    input: nonNegative(applyPriceMarkup(nonNegative(baseUnit.input), price.markupMode, price.markupValue)),
    output: nonNegative(applyPriceMarkup(nonNegative(baseUnit.output), price.markupMode, price.markupValue)),
    cacheRead: nonNegative(applyPriceMarkup(nonNegative(baseUnit.cacheRead), price.markupMode, price.markupValue)),
    cacheWrite: nonNegative(applyPriceMarkup(nonNegative(baseUnit.cacheWrite), price.markupMode, price.markupValue)),
  };
  // info 单价口径：价目币种 / 百万 token
  const M = 1_000_000;
  // info input 为含缓存的总 prompt，费用桶只按真实未缓存输入计价，避免缓存命中被重复计费
  const uncachedInput = uncachedInputTokens(event.input, event.cacheRead, event.cacheWrite);
  const input = (uncachedInput / M) * unit.input;
  const output = (sum(event.output) / M) * unit.output;
  const cacheRead = (sum(event.cacheRead) / M) * unit.cacheRead;
  const cacheWrite = (sum(event.cacheWrite) / M) * unit.cacheWrite;
  // info 缓存节省 = 全量 prompt 按输入价 − 实际 prompt 四桶价；用于解释命中/未命中费用对比
  const promptTotal = uncachedInput + sum(event.cacheRead) + sum(event.cacheWrite);
  const noCachePromptCost = (promptTotal / M) * unit.input;
  const saved = Math.max(0, noCachePromptCost - (input + cacheRead + cacheWrite));
  return { input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite, saved };
};

/** 内置目录口径四桶费用（USD；未登记返回 null） */
const computeCatalogCostBuckets = (event: IdeUsageEvent): EventCost | null => {
  const card = queryModelPricingCard(event.modelId, sum(event.input));
  if (!card) {
    return null;
  }
  const M = 1_000_000;
  const uncachedInput = uncachedInputTokens(event.input, event.cacheRead, event.cacheWrite);
  const cacheReadRate = card.cacheReadPerMillion ?? card.inputPerMillion;
  const cacheWriteRate = card.cacheWritePerMillion ?? card.inputPerMillion;
  const input = (uncachedInput / M) * card.inputPerMillion;
  const output = (sum(event.output) / M) * card.outputPerMillion;
  const cacheRead = (sum(event.cacheRead) / M) * cacheReadRate;
  const cacheWrite = (sum(event.cacheWrite) / M) * cacheWriteRate;
  // info 缓存节省 = 全量 prompt 按输入价 − 实际 prompt 四桶价；用于解释命中/未命中费用对比
  const promptTotal = uncachedInput + sum(event.cacheRead) + sum(event.cacheWrite);
  const noCachePromptCost = (promptTotal / M) * card.inputPerMillion;
  const saved = Math.max(0, noCachePromptCost - (input + cacheRead + cacheWrite));
  return { input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite, saved };
};

/** 单事件费用四桶计算（设置价目优先 → 内置目录 USD 回落 → 0；统一换算到全局币种） */
export function computeEventCost(
  event: IdeUsageEvent,
  pricing: PetModelPrice[],
  ctx?: PeakPricingContext,
): EventCost {
  const price = findModelPrice(event.modelId, pricing, event.providerId);
  const sourceCurrency: PriceCurrency = price?.currency ?? 'USD';
  const raw = price ? computePricedCost(event, price, ctx) : computeCatalogCostBuckets(event);
  if (!raw) {
    return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, saved: 0 };
  }
  const targetCurrency = ctx?.currency ?? sourceCurrency;
  const usdToCny = ctx?.usdToCny ?? 0;
  const input = convertPriceAmount(raw.input, sourceCurrency, targetCurrency, usdToCny);
  const output = convertPriceAmount(raw.output, sourceCurrency, targetCurrency, usdToCny);
  const cacheRead = convertPriceAmount(raw.cacheRead, sourceCurrency, targetCurrency, usdToCny);
  const cacheWrite = convertPriceAmount(raw.cacheWrite, sourceCurrency, targetCurrency, usdToCny);
  const saved = convertPriceAmount(raw.saved ?? 0, sourceCurrency, targetCurrency, usdToCny);
  return { input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite, saved };
}

/** 旧名兼容：历史调用方按元口径命名，行为已改为全局币种 */
export const computeEventCostCny = computeEventCost;

/** 费用四桶累加 */
const addCost = (a: EventCost, b: EventCost): EventCost => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  total: a.total + b.total,
  saved: (a.saved ?? 0) + (b.saved ?? 0),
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
    currency: ctx?.currency ?? ('USD' as PriceCurrency),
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
    saved: 0,
  };
  for (const e of events) {
    if (e.threadId !== threadId || e.at < fromMs || e.at >= toMs) {
      continue;
    }
    const cost = computeEventCostCny(e, pricing, ctx);
    // info 输入桶按未缓存输入统计（与费用四桶同口径）
    empty.inputTokens += uncachedInputTokens(e.input, e.cacheRead, e.cacheWrite);
    empty.outputTokens += sum(e.output);
    empty.cacheReadTokens += sum(e.cacheRead);
    empty.cacheWriteTokens += sum(e.cacheWrite);
    empty.turnCount += 1;
    Object.assign(empty, addCost(empty, cost));
  }
  return empty;
}

/**
 * 聚合最近一轮（turn / turn-error）费用
 * 预热与子代理事件不计入「本轮」：它们不属于用户可见的当前轮次统计。
 * @param events 用量事件
 * @param threadId 会话线程 id
 * @param fromMs 范围起点（含）
 * @param toMs 范围终点（不含）
 * @param pricing 设置价目
 * @param ctx 峰谷/币种上下文
 * @returns 最近一轮汇总；无轮次事件返回 null
 */
export function aggregateLastTurnUsage(
  events: IdeUsageEvent[],
  threadId: string,
  fromMs: number,
  toMs: number,
  pricing: PetModelPrice[],
  ctx?: PeakPricingContext,
): ThreadUsageSummary | null {
  let latest: IdeUsageEvent | null = null;
  for (const event of events) {
    if (event.threadId !== threadId || event.at < fromMs || event.at >= toMs) {
      continue;
    }
    const purpose = event.purpose ?? 'turn';
    if (purpose !== 'turn' && purpose !== 'turn-error') {
      continue;
    }
    if (!latest || event.at >= latest.at) {
      latest = event;
    }
  }
  if (!latest) {
    return null;
  }
  return aggregateThreadUsage([latest], threadId, latest.at, latest.at + 1, pricing, ctx);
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
        currency: ctx?.currency ?? 'USD',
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
    // info 输入桶按未缓存输入统计（与费用四桶同口径）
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
        currency: ctx?.currency ?? 'USD',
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
    // info 输入桶按未缓存输入统计（与费用四桶同口径）
    bucket.inputTokens += uncachedInputTokens(e.input, e.cacheRead, e.cacheWrite);
    bucket.outputTokens += sum(e.output);
    bucket.cacheReadTokens += sum(e.cacheRead);
    bucket.cacheWriteTokens += sum(e.cacheWrite);
    bucket.turnCount += 1;
    Object.assign(bucket, addCost(bucket, computeEventCostCny(e, pricing, ctx)));
  }
  return [...map.values()].sort((a, b) => a.dayKey.localeCompare(b.dayKey));
}
