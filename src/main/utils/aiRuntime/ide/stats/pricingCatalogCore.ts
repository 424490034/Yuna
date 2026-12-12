/**
 * 模型定价目录内核（纯函数）：单价卡解析校验 / 长上下文分档 / 目录口径成本
 *
 * 口径：
 * - 单价单位为每百万 token 金额（目录登记统一 USD 口径）；
 * - 非法条目整体拒绝，由调用方告警跳过（宁可缺也不错）；
 * - 目录口径成本对输入去重：输入 token 总量先扣除缓存读/写，再分腿计价，避免双计。
 */

import { uncachedInputTokens } from '../../../../../shared/ide/tokenUsage';
import type {
  DiscoveredLongContextTier,
  DiscoveredModelPricing,
} from '../../../aiHelper/ai/provider/discoveredModelMetadataCore';
import {
  applyLongContextMultiplierRates,
  isLongContextThresholdReached,
} from '../../core/longContextCostCore';
import type { CostUsageSample } from './costAttributionCore';

/** 单价卡（每百万 token 金额） */
export interface PricingCard {
  /** 输入单价 */
  inputPerMillion: number;
  /** 输出单价 */
  outputPerMillion: number;
  /** 缓存读取单价（缺省同输入） */
  cacheReadPerMillion?: number;
  /** 缓存写入单价（缺省同输入；不单独计费的 provider 显式登记为输入率或 0） */
  cacheWritePerMillion?: number;
}

/** 长上下文分档卡（按输入 token 阈值切换单价） */
export interface LongContextPricingTier {
  /** 触发分档的输入 token 阈值 */
  inputThresholdTokens: number;
  /** 阈值是否含边界（缺省不含） */
  inputThresholdInclusive?: boolean;
  /** 分档输入单价 */
  inputPerMillion: number;
  /** 分档输出单价 */
  outputPerMillion: number;
  /** 分档缓存读取单价（缺省同分档输入） */
  cacheReadPerMillion?: number;
  /** 分档缓存写入单价（缺省同分档输入） */
  cacheWritePerMillion?: number;
}

/** 定价目录条目 */
export interface PricingCatalogEntry {
  /** 模型 id（精确匹配） */
  modelId: string;
  /** 基础单价卡 */
  card: PricingCard;
  /** 长上下文分档（可选，有可靠数据才登记） */
  longContext?: LongContextPricingTier;
}

/** 单价解析来源（目录命中 / 设置单价表回落 / 未知） */
export type PriceResolutionSource = 'catalog' | 'settings' | 'unknown';

/** 非负有限数值守卫 */
function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** 读取对象字段（非对象返回 undefined） */
function fieldOf(raw: unknown, key: string): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  return (raw as Record<string, unknown>)[key];
}

/**
 * 解析单价卡（非法返回 null）
 *
 * @param raw 原始条目
 * @returns 合法单价卡或 null
 */
export function parsePricingCard(raw: unknown): PricingCard | null {
  const input = fieldOf(raw, 'inputPerMillion');
  const output = fieldOf(raw, 'outputPerMillion');
  if (!isNonNegativeFiniteNumber(input) || !isNonNegativeFiniteNumber(output)) {
    return null;
  }
  const card: PricingCard = { inputPerMillion: input, outputPerMillion: output };
  const cacheRead = fieldOf(raw, 'cacheReadPerMillion');
  if (cacheRead !== undefined) {
    if (!isNonNegativeFiniteNumber(cacheRead)) {
      return null;
    }
    card.cacheReadPerMillion = cacheRead;
  }
  const cacheWrite = fieldOf(raw, 'cacheWritePerMillion');
  if (cacheWrite !== undefined) {
    if (!isNonNegativeFiniteNumber(cacheWrite)) {
      return null;
    }
    card.cacheWritePerMillion = cacheWrite;
  }
  return card;
}

/**
 * 解析长上下文分档（非法返回 null）
 *
 * @param raw 原始分档
 * @returns 合法分档或 null
 */
export function parseLongContextPricingTier(raw: unknown): LongContextPricingTier | null {
  const card = parsePricingCard(raw);
  if (!card) {
    return null;
  }
  const threshold = fieldOf(raw, 'inputThresholdTokens');
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0) {
    return null;
  }
  const tier: LongContextPricingTier = {
    ...card,
    inputThresholdTokens: threshold,
  };
  const inclusive = fieldOf(raw, 'inputThresholdInclusive');
  if (inclusive !== undefined) {
    if (typeof inclusive !== 'boolean') {
      return null;
    }
    tier.inputThresholdInclusive = inclusive;
  }
  return tier;
}

/**
 * 解析目录条目（非法返回 null）
 *
 * @param raw 原始条目
 * @returns 合法条目或 null
 */
export function parsePricingCatalogEntry(raw: unknown): PricingCatalogEntry | null {
  const modelId = fieldOf(raw, 'modelId');
  if (typeof modelId !== 'string' || modelId.trim().length === 0) {
    return null;
  }
  const card = parsePricingCard(fieldOf(raw, 'card'));
  if (!card) {
    return null;
  }
  const entry: PricingCatalogEntry = { modelId: modelId.trim(), card };
  const longContextRaw = fieldOf(raw, 'longContext');
  if (longContextRaw !== undefined) {
    const tier = parseLongContextPricingTier(longContextRaw);
    if (!tier) {
      return null;
    }
    entry.longContext = tier;
  }
  return entry;
}

/**
 * 构建定价目录（非法条目跳过并回调告警）
 *
 * @param input 构建入参：source 原始条目数组；onInvalid 非法条目回调
 * @returns 模型 id → 条目映射
 */
export function buildPricingCatalog(input: {
  source: readonly unknown[];
  onInvalid?: (modelId: string) => void;
}): Map<string, PricingCatalogEntry> {
  const catalog = new Map<string, PricingCatalogEntry>();
  for (const raw of input.source) {
    const entry = parsePricingCatalogEntry(raw);
    if (!entry) {
      const rawId = fieldOf(raw, 'modelId');
      const label = typeof rawId === 'string' && rawId.trim().length > 0 ? rawId.trim() : '(unnamed)';
      input.onInvalid?.(label);
      continue;
    }
    catalog.set(entry.modelId, entry);
  }
  return catalog;
}

/**
 * 按优先级解析生效单价卡（显式覆盖 → 发现值 → 内置目录；逐腿回退）
 *
 * 口径：
 * - 显式覆盖存在则整体使用（用户设置价目）；
 * - 发现值按腿覆盖，缺失的输入/输出腿回退内置卡同名腿；
 * - 发现值缺输入或输出腿且内置卡也无该腿时整体回退内置卡；
 * - 全部缺失返回 null（由调用方继续回落设置单价表或记未知）。
 *
 * @param input 优先级入参：显式覆盖卡 / 发现单价 / 内置回落卡
 * @returns 生效单价卡或 null
 */
export function resolvePricingCardPriority(input: {
  /** 用户显式覆盖卡（最高优先） */
  override?: PricingCard | null;
  /** 发现到的单价（每百万 token，可部分缺腿） */
  discovered?: DiscoveredModelPricing;
  /** 内置目录回落卡（最低优先） */
  fallback?: PricingCard | null;
}): PricingCard | null {
  if (input.override) {
    return input.override;
  }
  const fallback = input.fallback ?? null;
  const discovered = input.discovered;
  if (!discovered) {
    return fallback;
  }
  const inputPerMillion = discovered.inputPerMillion ?? fallback?.inputPerMillion;
  const outputPerMillion = discovered.outputPerMillion ?? fallback?.outputPerMillion;
  // info 输入/输出是计价必需腿；发现值与内置卡都缺时整体回退内置卡（可能为 null）
  if (inputPerMillion === undefined || outputPerMillion === undefined) {
    return fallback;
  }
  const cacheReadPerMillion =
    discovered.cacheReadPerMillion ?? fallback?.cacheReadPerMillion;
  const cacheWritePerMillion =
    discovered.cacheWritePerMillion ?? fallback?.cacheWritePerMillion;
  return {
    inputPerMillion,
    outputPerMillion,
    ...(cacheReadPerMillion !== undefined ? { cacheReadPerMillion } : {}),
    ...(cacheWritePerMillion !== undefined ? { cacheWritePerMillion } : {}),
  };
}

/**
 * 按输入 token 阈值选择发现单价（长上下文分档切换）
 *
 * 未达阈值原样返回发现单价；达到阈值切换长上下文腿，缺失缓存腿沿用基础发现值。
 *
 * @param input 发现单价 / 长上下文分档 / 输入 token 总量
 * @returns 生效发现单价（无发现单价返回 undefined）
 */
export function selectDiscoveredPricingForInput(input: {
  /** 基础发现单价 */
  discovered?: DiscoveredModelPricing;
  /** 发现到的长上下文分档 */
  longContext?: DiscoveredLongContextTier;
  /** 输入 token 总量（provider 回报口径） */
  inputTokens: number;
}): DiscoveredModelPricing | undefined {
  const { discovered, longContext } = input;
  if (!discovered) {
    return undefined;
  }
  if (!longContext) {
    return discovered;
  }
  const reaches = isLongContextThresholdReached({
    inputTokens: input.inputTokens,
    inputThreshold: longContext.inputThreshold,
    inputThresholdInclusive: longContext.inputThresholdInclusive,
  });
  if (!reaches) {
    return discovered;
  }
  // info 绝对价形：输入/输出腿齐全，直接整单切换
  if (longContext.inputPerMillion !== undefined && longContext.outputPerMillion !== undefined) {
    const cacheReadPerMillion = longContext.cacheReadPerMillion ?? discovered.cacheReadPerMillion;
    const cacheWritePerMillion =
      longContext.cacheWritePerMillion ?? discovered.cacheWritePerMillion;
    return {
      inputPerMillion: longContext.inputPerMillion,
      outputPerMillion: longContext.outputPerMillion,
      ...(cacheReadPerMillion !== undefined ? { cacheReadPerMillion } : {}),
      ...(cacheWritePerMillion !== undefined ? { cacheWritePerMillion } : {}),
    };
  }
  // info 倍率形：以基础发现单价 × 倍率展开；基础腿缺失时保持原单价
  if (
    longContext.inputMultiplier !== undefined &&
    discovered.inputPerMillion !== undefined &&
    discovered.outputPerMillion !== undefined
  ) {
    const rates = applyLongContextMultiplierRates({
      base: {
        inputPerMillion: discovered.inputPerMillion,
        outputPerMillion: discovered.outputPerMillion,
        ...(discovered.cacheReadPerMillion !== undefined
          ? { cacheReadPerMillion: discovered.cacheReadPerMillion }
          : {}),
        ...(discovered.cacheWritePerMillion !== undefined
          ? { cacheWritePerMillion: discovered.cacheWritePerMillion }
          : {}),
      },
      spec: {
        inputThreshold: longContext.inputThreshold,
        ...(longContext.inputThresholdInclusive !== undefined
          ? { inputThresholdInclusive: longContext.inputThresholdInclusive }
          : {}),
        inputMultiplier: longContext.inputMultiplier,
        ...(longContext.outputMultiplier !== undefined
          ? { outputMultiplier: longContext.outputMultiplier }
          : {}),
        ...(longContext.cacheWriteMultiplier !== undefined
          ? { cacheWriteMultiplier: longContext.cacheWriteMultiplier }
          : {}),
      },
      inputTokens: input.inputTokens,
    });
    return {
      inputPerMillion: rates.inputPerMillion,
      outputPerMillion: rates.outputPerMillion,
      ...(rates.cacheReadPerMillion !== undefined
        ? { cacheReadPerMillion: rates.cacheReadPerMillion }
        : {}),
      ...(rates.cacheWritePerMillion !== undefined
        ? { cacheWritePerMillion: rates.cacheWritePerMillion }
        : {}),
    };
  }
  return discovered;
}

/**
 * 按输入 token 阈值解析生效单价卡（长上下文分档切换）
 *
 * @param entry 目录条目
 * @param inputTokens 输入 token 总量（provider 回报口径）
 * @returns 生效单价卡
 */
export function resolveEffectivePricingCard(
  entry: PricingCatalogEntry,
  inputTokens: number,
): PricingCard {
  const tier = entry.longContext;
  if (!tier) {
    return entry.card;
  }
  const reaches =
    inputTokens > tier.inputThresholdTokens ||
    (tier.inputThresholdInclusive === true && inputTokens === tier.inputThresholdTokens);
  return reaches ? tier : entry.card;
}

/**
 * 目录口径成本：输入扣除缓存读/写后分腿计价（去重不双计）
 *
 * @param sample 用量样本（与成本归因样本同形状）
 * @param card 生效单价卡
 * @returns 金额
 */
export function computeCatalogCost(sample: CostUsageSample, card: PricingCard): number {
  const cacheRead = Math.max(0, sample.cacheReadTokens ?? 0);
  const cacheWrite = Math.max(0, sample.cacheWriteTokens ?? 0);
  // info 输入 token 为 provider 回报总量（含缓存读/写），按统一助手扣除未缓存部分
  const input = uncachedInputTokens(sample.inputTokens, cacheRead, cacheWrite);
  const output = Math.max(0, sample.outputTokens ?? 0);
  const cacheReadRate = card.cacheReadPerMillion ?? card.inputPerMillion;
  const cacheWriteRate = card.cacheWritePerMillion ?? card.inputPerMillion;
  return (
    (input * card.inputPerMillion +
      output * card.outputPerMillion +
      cacheRead * cacheReadRate +
      cacheWrite * cacheWriteRate) /
    1_000_000
  );
}
