/**
 * longContextCostCore — 长上下文倍率价档纯核心
 *
 * 部分模型在提示输入超过阈值后整单切换到更高价档，价档以「基础单价 × 倍率」
 * 表达而非绝对单价：输入与缓存读取共用同一倍率，输出可用独立倍率覆盖。
 * 本模块只做阈值判定与倍率展开，不读取模型行数据、无 IO，便于单测。
 */

/** 基础每百万 token 单价（无长上下文加价时的常规价） */
export interface BaseTokenRates {
  /** 输入单价 */
  inputPerMillion: number;
  /** 输出单价 */
  outputPerMillion: number;
  /** 缓存读取单价（缺省同输入） */
  cacheReadPerMillion?: number;
  /** 缓存写入单价（缺省同输入） */
  cacheWritePerMillion?: number;
}

/** 长上下文倍率档定义 */
export interface LongContextMultiplierSpec {
  /** 触发加价的输入 token 阈值 */
  inputThreshold: number;
  /** 阈值是否含边界（缺省不含） */
  inputThresholdInclusive?: boolean;
  /** 输入与缓存读取倍率 */
  inputMultiplier: number;
  /** 输出倍率（缺省同输入倍率） */
  outputMultiplier?: number;
  /** 缓存读取倍率（缺省同输入倍率） */
  cacheReadMultiplier?: number;
  /** 缓存写入倍率（缺省同输入倍率） */
  cacheWriteMultiplier?: number;
}

/** 展开后的生效单价（含是否已进入长上下文档） */
export interface LongContextEffectiveRates extends BaseTokenRates {
  /** 本次是否命中长上下文加价档 */
  longContextApplied: boolean;
}

/**
 * 判定输入 token 是否达到长上下文阈值
 *
 * @param input 输入 token 总量、阈值与是否含边界
 * @returns 是否命中加价档（阈值非法时恒 false）
 */
export function isLongContextThresholdReached(input: {
  /** 输入 token 总量 */
  inputTokens: number;
  /** 触发阈值 */
  inputThreshold: number;
  /** 阈值是否含边界 */
  inputThresholdInclusive?: boolean;
}): boolean {
  if (!Number.isFinite(input.inputThreshold) || input.inputThreshold <= 0) {
    return false;
  }
  if (!Number.isFinite(input.inputTokens) || input.inputTokens < 0) {
    return false;
  }
  if (input.inputTokens > input.inputThreshold) {
    return true;
  }
  return (
    input.inputThresholdInclusive === true && input.inputTokens === input.inputThreshold
  );
}

/** 读取非负有限倍率（非法返回 undefined） */
function readMultiplier(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
}

/**
 * 按倍率档展开生效单价
 *
 * 未达阈值时原样返回基础单价；达到阈值时输入与缓存读取按输入倍率放大，
 * 输出按独立倍率（缺省同输入倍率）放大，缓存写入同理。
 *
 * @param input 基础单价、倍率档与输入 token 总量
 * @returns 生效单价与是否命中加价档
 */
export function applyLongContextMultiplierRates(input: {
  /** 基础单价 */
  base: BaseTokenRates;
  /** 长上下文倍率档 */
  spec: LongContextMultiplierSpec;
  /** 输入 token 总量 */
  inputTokens: number;
}): LongContextEffectiveRates {
  const { base, spec, inputTokens } = input;
  const reached = isLongContextThresholdReached({
    inputTokens,
    inputThreshold: spec.inputThreshold,
    inputThresholdInclusive: spec.inputThresholdInclusive,
  });
  if (!reached) {
    return { ...base, longContextApplied: false };
  }
  const inputMultiplier = readMultiplier(spec.inputMultiplier);
  // info 输入倍率缺失或非法时不加价，避免把整单价格算成 0
  if (inputMultiplier === undefined) {
    return { ...base, longContextApplied: false };
  }
  const outputMultiplier = readMultiplier(spec.outputMultiplier) ?? inputMultiplier;
  const cacheReadMultiplier = readMultiplier(spec.cacheReadMultiplier) ?? inputMultiplier;
  const cacheWriteMultiplier = readMultiplier(spec.cacheWriteMultiplier) ?? inputMultiplier;
  const cacheReadPerMillion =
    base.cacheReadPerMillion === undefined
      ? undefined
      : base.cacheReadPerMillion * cacheReadMultiplier;
  const cacheWritePerMillion =
    base.cacheWritePerMillion === undefined
      ? undefined
      : base.cacheWritePerMillion * cacheWriteMultiplier;
  return {
    inputPerMillion: base.inputPerMillion * inputMultiplier,
    outputPerMillion: base.outputPerMillion * outputMultiplier,
    ...(cacheReadPerMillion !== undefined ? { cacheReadPerMillion } : {}),
    ...(cacheWritePerMillion !== undefined ? { cacheWritePerMillion } : {}),
    longContextApplied: true,
  };
}
