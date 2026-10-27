/**
 * cacheWarmerCore — Anthropic 提示词缓存预热纯核心（洋葱圈 Core 层）
 * ：空闲期在缓存条目 TTL 过期前重放最近一次真实请求（maxOutputTokens=1）续期条目，
 * 降低下一轮真实请求的首 token 延迟与 cache-miss 费用。
 * 经济性以 token 成本单位估算（Anthropic 标准相对价：读 0.1x / 写 1.25x / 输入 1x），
 * 仅当「续接概率 × 丢失成本 − 预热成本」达到节省下限时才预热；
 * 未命中（无读取或有写入）、重放失败、新轮次、最大空闲窗口外自动停止。
 * 预热器生命周期类见 promptCacheWarmer.ts（本文件仅承载纯函数与数据形状）。
 */

/** Anthropic 默认提示词缓存条目 TTL（5 分钟；1h 层级 yuna 未启用，不区分） */
export const ANTHROPIC_PROMPT_CACHE_TTL_MS = 5 * 60_000;

/**
 * 预热模式（设置域 cacheWarmingMode 三态）：
 * - off：关闭预热
 * - streaming：仅活跃轮期内保护长工具执行中的昂贵前缀（轮结束即停）
 * - idle：轮结束后继续在空闲期续热（缺省，同时覆盖 streaming 的轮内保护语义由接线层决定）
 */
export type PromptCacheWarmingMode = 'off' | 'streaming' | 'idle';

/** 合法预热模式集合 */
export const PROMPT_CACHE_WARMING_MODES: readonly PromptCacheWarmingMode[] = [
  'off',
  'streaming',
  'idle',
];

/**
 * 解析预热模式（宽松：非法/缺失回退缺省 idle——与解析宽限）
 * @param raw 设置域原始值（agent 设置快照 cacheWarmingMode）
 * @returns 合法模式
 */
export function parseCacheWarmingMode(raw: unknown): PromptCacheWarmingMode {
  return typeof raw === 'string' && (PROMPT_CACHE_WARMING_MODES as readonly string[]).includes(raw)
    ? (raw as PromptCacheWarmingMode)
    : 'idle';
}

/** 预热阶段：streaming=活跃轮期内（续接概率按必然计）；idle=轮结束后的空闲期 */
export type PromptCacheWarmingPhase = 'streaming' | 'idle';

/** 空闲期预热最大窗口（超窗后不再续期；窗口越久续接估计越不可靠） */
export const MAX_IDLE_WARMING_AGE_MS = 30 * 60_000;

/** 活跃轮期预热最大窗口（轮期超过后不再轮内续热） */
export const MAX_WARMING_AGE_MS = 60 * 60_000;

/** 空闲期续接概率：真实请求在条目过期前到来的经验估计 */
export const IDLE_CONTINUATION_PROBABILITY = 0.15;

/** 活跃轮期续接概率：下一步请求必然到来（工具循环/下一消息在途），即轮内相位续接概率恒为 1 */
export const STREAMING_CONTINUATION_PROBABILITY = 1;

/**
 * 预期节省下限（token 成本单位）：$0.05 @ $3/M 输入价折算
 * （0.05 ÷ 3e-6 ≈ 16.7k 输入 token 单位，取整 16k）
 */
export const MIN_EXPECTED_SAVINGS_TOKEN_UNITS = 16_000;

/**
 * 计算 TTL 过期前的预热延迟：90% TTL 且至少保留 10 秒余量。
 * TTL ≤ 10 秒时无法安全安排，返回 undefined。
 */
export function getCacheWarmingDelayMs(ttlMs: number): number | undefined {
  if (ttlMs <= 10_000) {
    return undefined;
  }
  return Math.max(1, Math.floor(Math.min(ttlMs * 0.9, ttlMs - 10_000)));
}

/** 预热/停手决策（token 成本单位口径） */
export interface CacheWarmingDecision {
  /** 最近一次真实请求的完整前缀体积（input + cacheRead + cacheWrite） */
  promptTokens: number;
  /** 本次决策所处阶段（streaming=轮内必然续接；idle=空闲期经验概率） */
  phase: PromptCacheWarmingPhase;
  /** 本次预热成本：重放请求读全量前缀（0.1x）+ 1 输出 token */
  warmCost: number;
  /** 条目丢失成本：下次真实请求按写入价（1.25x）与命中价（0.1x）的差 */
  missCost: number;
  /** 真实请求在过期前到来的估计概率（按阶段取值） */
  continuationProbability: number;
  /** 期望节省 = 续接概率 × 丢失成本 − 预热成本 */
  expectedSavings: number;
  /** 前缀体积是否可用（为 0 时经济性不可判定） */
  economicsAvailable: boolean;
  /** 决策：warm 达到节省下限；stop 未达或不可判定 */
  action: 'warm' | 'stop';
}

/** 经济性评估可调参数（缺省 Anthropic 标准相对价） */
export interface CacheWarmingEconomicsOptions {
  continuationProbability?: number;
  /** 预热阶段（缺省 idle；streaming 阶段缺省概率为 1） */
  phase?: PromptCacheWarmingPhase;
  /** cache 命中读价因子（相对 1 输入 token） */
  cacheReadFactor?: number;
  /** cache 写入价因子 */
  cacheWriteFactor?: number;
  /** 未命中输入价因子 */
  inputFactor?: number;
  /** 单输出 token 价因子 */
  outputFactor?: number;
  /** 预期节省下限（token 成本单位） */
  minExpectedSavings?: number;
}

/** 评估预热经济性：期望节省达下限才值得预热（价格未知/体积为 0 一律 stop） */
export function evaluateCacheWarmingDecision(
  promptTokens: number,
  options?: CacheWarmingEconomicsOptions,
): CacheWarmingDecision {
  const opts = options ?? {};
  const phase: PromptCacheWarmingPhase = opts.phase ?? 'idle';
  // info 续接概率按阶段取值：轮内下一步请求必然到来（轮内相位），空闲期走经验常数
  const continuationProbability =
    opts.continuationProbability ??
    (phase === 'streaming' ? STREAMING_CONTINUATION_PROBABILITY : IDLE_CONTINUATION_PROBABILITY);
  const readFactor = opts.cacheReadFactor ?? 0.1;
  const writeFactor = opts.cacheWriteFactor ?? 1.25;
  const inputFactor = opts.inputFactor ?? 1;
  const outputFactor = opts.outputFactor ?? 5;
  const tokens = Math.max(0, Math.floor(promptTokens));
  // info 预热成本：全量前缀按命中价读 + 1 输出 token
  const warmCost = tokens * readFactor + outputFactor;
  // info 丢失成本：写入价（写新条目）或输入价与命中价的差，取非负
  const missPrice = Math.max(writeFactor, 0) > 0 ? writeFactor : inputFactor;
  const missCost = Math.max(0, tokens * (missPrice - readFactor));
  const economicsAvailable = tokens > 0;
  const expectedSavings = continuationProbability * missCost - warmCost;
  const min = opts.minExpectedSavings ?? MIN_EXPECTED_SAVINGS_TOKEN_UNITS;
  return {
    promptTokens: tokens,
    phase,
    warmCost,
    missCost,
    continuationProbability,
    expectedSavings,
    economicsAvailable,
    action: economicsAvailable && expectedSavings >= min ? 'warm' : 'stop',
  };
}

/** 重放结果（宿主从 provider usage 归一化提取；null 表示重放失败） */
export interface CacheWarmReplayResult {
  /** cache 命中读取 token 数 */
  cachedTokens: number;
  /** cache 写入 token 数（>0 表示重放重写了条目而非命中） */
  cachedWriteTokens: number;
}
