/**
 * 计量门面（统一 token 计数入口）
 *
 * 对外只暴露一个门面，内部按编码族路由到五级计量实现：
 * - 同步路径：本地精确（OpenAI / 国产四族）→ 本地近似 → 校准层；
 * - 异步路径：Claude 族可走官方 `count_tokens` 端点（按需调用，不做全量计数）。
 *
 * 降级方向恒为「精确 → 近似 → 校准」；任何一级不可用都不抛异常、不阻断会话。
 */
import { estimateCalibratedTokens, recordCalibrationSample } from './calibrationCore';
import {
  createAnthropicCountTokensBackend,
  type AnthropicCountMessage,
  type AnthropicCountTokensBackend,
  type AnthropicFetchImpl,
} from './anthropicCountTokensCore';
import { gptTokenizerCounter } from './gptTokenizerCounter';
import { hfTokenizerCounter } from './hfTokenizerCounter';
import { localApproximationCore } from './localApproximationCore';
import { resolveTokenizerRoute } from './tokenizerCatalog';
import { invalidateEstimateCache, readEstimateCache, writeEstimateCache } from './tokenizerEstimateCache';
import {
  TokenDegradeReason,
  TOKEN_METER_LEVEL_PRECEDENCE,
  type TokenCountContext,
  type TokenCountOutcome,
  type TokenCounterBackend,
  type TokenMeterLevel,
} from './tokenizerTypes';

/** 官方端点配置 */
export interface OfficialEndpointConfig {
  /** 端点根地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 两次调用最小间隔（毫秒） */
  minIntervalMs?: number;
  /** 单次请求超时（毫秒） */
  timeoutMs?: number;
  /** 请求实现（可注入替身，便于测试与离线环境） */
  fetchImpl?: AnthropicFetchImpl;
}

/** 计量请求入参 */
export interface TokenCountInput {
  /** 目标模型 id */
  modelId: string;
  /** 厂商 id（缺省时按模型 id 推断） */
  vendorId?: string;
  /** 待计量文本片段 */
  texts: readonly string[];
  /** 消息条数（用于框架常数） */
  messageCount?: number;
  /** 最低可接受层级（达不到时标注降级） */
  minLevel?: TokenMeterLevel;
}

/** 异步计量请求入参 */
export interface AsyncTokenCountInput extends TokenCountInput {
  /** 官方端点计数用的消息体（缺省时把文本拼成一条 user 消息） */
  messages?: readonly AnthropicCountMessage[];
}

/** 官方端点后端（懒创建，未配置时为 null） */
let officialBackend: AnthropicCountTokensBackend | null = null;
let officialBackendKey = '';

/**
 * 配置官方计数端点（按需调用：预算临界 / 发送前预检 / 抽样校验）
 *
 * @param config 端点配置；传 null 表示禁用官方端点
 */
export function configureOfficialEndpoint(config: OfficialEndpointConfig | null): void {
  if (!config || !config.baseUrl.trim() || !config.apiKey.trim()) {
    officialBackend = null;
    officialBackendKey = '';
    invalidateEstimateCache();
    return;
  }
  const key = `${config.baseUrl}|${config.apiKey}`;
  if (officialBackend && officialBackendKey === key) {
    return;
  }
  officialBackend = createAnthropicCountTokensBackend({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    minIntervalMs: config.minIntervalMs,
    timeoutMs: config.timeoutMs,
    fetchImpl: config.fetchImpl,
  });
  officialBackendKey = key;
  invalidateEstimateCache();
}

/** 取得官方端点后端（未配置时为 null） */
export function getOfficialEndpointBackend(): AnthropicCountTokensBackend | null {
  return officialBackend;
}

/** 按层级取同步后端 */
function resolveSyncBackend(level: TokenMeterLevel): TokenCounterBackend | null {
  if (level === 'local-exact') {
    return gptTokenizerCounter;
  }
  if (level === 'local-hf-exact') {
    return hfTokenizerCounter;
  }
  if (level === 'local-approx') {
    return localApproximationCore;
  }
  return null;
}

/** 组装计数上下文 */
function buildContext(input: TokenCountInput): TokenCountContext {
  const context: TokenCountContext = { modelId: input.modelId };
  if (input.vendorId) {
    context.vendorId = input.vendorId;
  }
  if (input.minLevel) {
    context.minLevel = input.minLevel;
  }
  return context;
}

/** 校准层计数 */
function countByCalibration(input: TokenCountInput): TokenCountOutcome {
  const tokens = estimateCalibratedTokens(input.texts, input.modelId, input.messageCount ?? 0);
  return { tokens, level: 'calibrated', exact: false };
}

/** 判定最终层级是否满足调用方要求的最低层级 */
function meetsMinLevel(level: TokenMeterLevel, minLevel: TokenMeterLevel | undefined): boolean {
  if (!minLevel) {
    return true;
  }
  return TOKEN_METER_LEVEL_PRECEDENCE[level] >= TOKEN_METER_LEVEL_PRECEDENCE[minLevel];
}

/** 判定该层级是否为精确计数（近似层与校准层都不精确） */
function isExactLevel(level: TokenMeterLevel): boolean {
  return level === 'local-exact' || level === 'local-hf-exact' || level === 'official-api';
}

/** 补齐最低层级不满足时的降级标记 */
function withMinLevelCheck(
  outcome: TokenCountOutcome,
  minLevel: TokenMeterLevel | undefined,
): TokenCountOutcome {
  if (meetsMinLevel(outcome.level, minLevel)) {
    return outcome;
  }
  return {
    ...outcome,
    degradeReason: outcome.degradeReason ?? TokenDegradeReason.LevelNotReachable,
  };
}

/**
 * 同步计数（热路径使用；不触网）
 *
 * @param input 计量请求
 * @returns 计数结论（含生效层级与降级原因）
 */
export function countTokensSync(input: TokenCountInput): TokenCountOutcome {
  const route = resolveTokenizerRoute(input.modelId, input.vendorId);
  const chain: TokenMeterLevel[] = [route.level, ...route.fallbackLevels];
  const minLevel = input.minLevel;
  const context = buildContext(input);
  let degradeReason: string | undefined;
  for (const level of chain) {
    if (level === 'official-api') {
      continue;
    }
    if (level === 'calibrated') {
      const outcome = countByCalibration(input);
      const reason = degradeReason ?? (route.family === 'unknown' ? TokenDegradeReason.UnknownFamily : undefined);
      return withMinLevelCheck(
        {
          ...outcome,
          ...(reason ? { degradeReason: reason } : {}),
        },
        minLevel,
      );
    }
    const backend = resolveSyncBackend(level);
    if (!backend) {
      continue;
    }
    if (!backend.isAvailable(context)) {
      degradeReason = degradeReason ?? TokenDegradeReason.BackendUnavailable;
      continue;
    }
    const cached = readEstimateCache(input.modelId, level, input.texts);
    if (cached !== undefined) {
      return withMinLevelCheck(
        {
          tokens: cached,
          level,
          exact: isExactLevel(level),
          ...(degradeReason ? { degradeReason } : {}),
        },
        minLevel,
      );
    }
    try {
      const tokens = backend.count(input.texts, context);
      writeEstimateCache(input.modelId, level, input.texts, tokens);
      return withMinLevelCheck(
        {
          tokens,
          level,
          exact: isExactLevel(level),
          ...(degradeReason ? { degradeReason } : {}),
        },
        minLevel,
      );
    } catch {
      degradeReason = degradeReason ?? TokenDegradeReason.BackendError;
    }
  }
  const outcome = countByCalibration(input);
  return withMinLevelCheck(
    {
      ...outcome,
      degradeReason: degradeReason ?? TokenDegradeReason.UnknownFamily,
    },
    minLevel,
  );
}

/** 把文本片段拼成官方端点可接受的消息体 */
function buildFallbackMessages(texts: readonly string[]): AnthropicCountMessage[] {
  const content = texts.join('\n');
  return content ? [{ role: 'user', content }] : [];
}

/**
 * 异步计数（可走官方端点；按需调用，不做全量计数）
 *
 * @param input 计量请求
 * @returns 计数结论（含生效层级与降级原因）
 */
export async function countTokensAsync(input: AsyncTokenCountInput): Promise<TokenCountOutcome> {
  const route = resolveTokenizerRoute(input.modelId, input.vendorId);
  if (route.level === 'official-api' && officialBackend?.isAvailable(buildContext(input))) {
    const messages = input.messages ?? buildFallbackMessages(input.texts);
    const outcome = await officialBackend.countMessages(messages, buildContext(input));
    if (outcome.level === 'official-api') {
      return outcome;
    }
    return { ...outcome, degradeReason: outcome.degradeReason ?? TokenDegradeReason.OfficialApiError };
  }
  return countTokensSync(input);
}

/**
 * 文本计数便捷入口（返回 token 数，不含层级信息）
 *
 * @param text 文本
 * @param context 模型与厂商上下文
 * @returns token 数
 */
export function countTextTokens(text: string, context: { modelId: string; vendorId?: string }): number {
  return countTokensSync({
    modelId: context.modelId,
    ...(context.vendorId ? { vendorId: context.vendorId } : {}),
    texts: [text],
  }).tokens;
}

/**
 * 记录一次实测校准（provider usage 回流）
 *
 * @param sample 校准样本
 */
export function recordMeasuredUsage(sample: {
  modelId: string;
  estimatedTokens: number;
  measuredTokens: number;
  messageCount?: number;
}): void {
  recordCalibrationSample(sample);
  invalidateEstimateCache();
}
