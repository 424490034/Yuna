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
} from './anthropicCountTokensCore';import { gptTokenizerCounter } from './gptTokenizerCounter';
import { hfTokenizerCounter } from './hfTokenizerCounter';
import { kimiBpeCounter } from './kimiBpeCounter';
import { localApproximationCore } from './localApproximationCore';
import { minimaxTokenizerCounter } from './minimaxTokenizerCounter';
import { resolveTokenizerRoute, type TokenizerRoute } from './tokenizerCatalog';
import { warnTokenizerDegradeOnce } from './tokenizerDegradeLog';
import { invalidateEstimateCache } from './tokenizerEstimateCache';
import {
  buildFragmentScopeKey,
  planFragmentCounts,
  writeFragmentTokens,
} from './tokenizerFragmentCache';
import { isTokenizerTableProvidedForTableId } from './tokenizerTableCore';
import {
  TokenDegradeReason,
  TOKEN_METER_LEVEL_PRECEDENCE,
  type TokenCountContext,
  type TokenCountOutcome,
  type TokenCounterBackend,
  type TokenizerFamily,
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
  /** 系统提示（与常规轮同口径，参与官方计量） */
  system?: string;
  /** 工具定义（与常规轮同口径，参与官方计量） */
  tools?: readonly unknown[];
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
  /**
   * 计数模式：
   * - `strict`：强制走精确层（官方端点 / 本地精确），失败再降级；
   * - `approximate`：缺省，按路由层级计数；
   * - `upperbound`：直接返回字节上界（永不低于真实 token 数，零分词开销）。
   */
  mode?: TokenCountMode;
}

/** 计数模式（与 omp 三模式同口径） */
export type TokenCountMode = 'strict' | 'approximate' | 'upperbound';

/** 预算判定结论 */
export interface TokenBudgetCheck {
  /** 是否在预算内 */
  fits: boolean;
  /** 本次判定使用的 token 数（短路时为字节上界） */
  tokens: number;
  /** 是否为精确值 */
  exact: boolean;
  /** 是否走了字节上界短路 */
  shortCircuited: boolean;
}

/** 异步计量请求入参 */
export interface AsyncTokenCountInput extends TokenCountInput {
  /** 官方端点计数用的消息体（缺省时把文本拼成一条 user 消息） */
  messages?: readonly AnthropicCountMessage[];
  /** 中止信号（透传官方端点调用；中止后停止重试并降级近似层） */
  signal?: AbortSignal;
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
  const key = `${config.baseUrl}|${config.apiKey}|${config.system ?? ''}|${config.tools?.length ?? 0}`;
  if (officialBackend && officialBackendKey === key) {
    return;
  }
  officialBackend = createAnthropicCountTokensBackend({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    minIntervalMs: config.minIntervalMs,
    timeoutMs: config.timeoutMs,
    fetchImpl: config.fetchImpl,
    ...(config.system ? { system: config.system } : {}),
    ...(config.tools ? { tools: config.tools } : {}),
  });
  officialBackendKey = key;
  invalidateEstimateCache();
}

/** 取得官方端点后端（未配置时为 null） */
export function getOfficialEndpointBackend(): AnthropicCountTokensBackend | null {
  return officialBackend;
}

/** 按层级与已解析族取同步后端（同层内按族分派到专用后端） */
function resolveSyncBackend(level: TokenMeterLevel, family: TokenizerFamily): TokenCounterBackend | null {
  if (level === 'local-exact') {
    // info MiniMax 族用原生 MiniMax 词表，其余本地精确族沿用 OpenAI 词表后端
    if (family === 'minimax') {
      return minimaxTokenizerCounter;
    }
    return gptTokenizerCounter;
  }
  if (level === 'local-hf-exact') {
    if (family === 'kimi') {
      return kimiBpeCounter;
    }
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
  return { tokens, level: 'calibrated', exact: false, source: 'calibration' };
}

/**
 * 字节上界（UTF-8 字节数）
 *
 * token 数不会超过原始字节数，因此可作「永不低于真实值」的廉价上界。
 */
export function byteUpperBound(texts: readonly string[]): number {
  let total = 0;
  for (const text of texts) {
    total += Buffer.byteLength(text, 'utf8');
  }
  return total;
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

/** 输出降级告警（同表同原因仅首次） */
function warnDegrade(route: TokenizerRoute, reason: string): void {
  warnTokenizerDegradeOnce(
    `${route.family}|${route.tableId ?? ''}|${reason}`,
    `编码族 ${route.family} 计数降级：${reason}`,
  );
}

/** 判定版本级表是否缺位（目录按版本声明但本地未提供该表） */
function isFamilyLevelPending(route: TokenizerRoute): boolean {
  return route.tableId !== undefined && !isTokenizerTableProvidedForTableId(route.tableId);
}

/**
 * 收敛同步计数结论：先补最低层级校验，再补 family-level 标注
 *
 * 版本级表缺位时计数只能落在族级路径上，结论需携带 family-level 原因；
 * 已有更具体降级原因时不覆盖。
 */
function finalizeSyncOutcome(
  outcome: TokenCountOutcome,
  route: TokenizerRoute,
  minLevel: TokenMeterLevel | undefined,
): TokenCountOutcome {
  const checked = withMinLevelCheck(outcome, minLevel);
  if (checked.degradeReason || checked.level === 'official-api' || !isFamilyLevelPending(route)) {
    return checked;
  }
  warnTokenizerDegradeOnce(
    `${route.family}|${route.tableId ?? ''}|${TokenDegradeReason.FamilyLevel}`,
    `编码族 ${route.family} 按版本声明词表（${route.tableId}）但本地未提供版本级表，计数按族级路径降级`,
  );
  return { ...checked, degradeReason: TokenDegradeReason.FamilyLevel };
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
  // info 上界模式：直接返回字节上界（零分词开销，永不低于真实值）
  if (input.mode === 'upperbound') {
    return {
      tokens: byteUpperBound(input.texts),
      level: route.level,
      exact: false,
      source: 'byte-upperbound',
      degradeReason: 'upperbound-mode',
    };
  }
  const chain: TokenMeterLevel[] = [route.level, ...route.fallbackLevels];
  const minLevel = input.minLevel;
  // info strict 模式：跳过近似 / 校准层，失败即降级到下一精确层
  const strictChain = input.mode === 'strict'
    ? chain.filter((level) => level === 'local-exact' || level === 'local-hf-exact' || level === 'official-api')
    : chain;
  const effectiveChain = strictChain.length > 0 ? strictChain : chain;
  const context = buildContext(input);
  let degradeReason: string | undefined;
  for (const level of effectiveChain) {
    if (level === 'official-api') {
      continue;
    }
    if (level === 'calibrated') {
      const outcome = countByCalibration(input);
      const reason = degradeReason ?? (route.family === 'unknown' ? TokenDegradeReason.UnknownFamily : undefined);
      return finalizeSyncOutcome(
        {
          ...outcome,
          ...(reason ? { degradeReason: reason } : {}),
        },
        route,
        minLevel,
      );
    }
    const backend = resolveSyncBackend(level, route.family);
    if (!backend) {
      continue;
    }
    if (!backend.isAvailable(context)) {
      const specific = backend.describeUnavailable?.(context);
      const previous = degradeReason;
      degradeReason = degradeReason ?? specific ?? TokenDegradeReason.BackendUnavailable;
      if (degradeReason !== previous) {
        warnDegrade(route, degradeReason);
      }
      continue;
    }
    // info 分片键纳入 vendor，避免同名模型跨厂商互相污染；后端计数与 messageCount 无关
    const fragmentScope = buildFragmentScopeKey(input.vendorId, input.modelId, level);
    const plan = planFragmentCounts(fragmentScope, input.texts);
    // info 全片段命中：历史部分直接复用，不再进入后端分词
    if (plan.missingTexts.length === 0) {
      return finalizeSyncOutcome(
        {
          tokens: plan.cachedTokens,
          level,
          exact: isExactLevel(level),
          source: backend.id,
          ...(degradeReason ? { degradeReason } : {}),
        },
        route,
        minLevel,
      );
    }
    try {
      // info 只对新增/变化片段计数；各后端按文本逐段累加，求和口径与整段一致
      let tokens = plan.cachedTokens;
      for (const text of plan.missingTexts) {
        const fragmentTokens = backend.count([text], context);
        writeFragmentTokens(fragmentScope, text, fragmentTokens);
        tokens += fragmentTokens;
      }
      return finalizeSyncOutcome(
        {
          tokens,
          level,
          exact: isExactLevel(level),
          source: backend.id,
          ...(degradeReason ? { degradeReason } : {}),
        },
        route,
        minLevel,
      );
    } catch {
      const previous = degradeReason;
      degradeReason = degradeReason ?? TokenDegradeReason.BackendError;
      if (degradeReason !== previous) {
        warnDegrade(route, degradeReason);
      }
    }
  }
  const outcome = countByCalibration(input);
  // info strict 模式：精确层全部不可用时回退字节上界（永不低于真实值），而不是近似值
  if (input.mode === 'strict') {
    return {
      tokens: byteUpperBound(input.texts),
      level: route.level,
      exact: false,
      source: 'byte-upperbound',
      degradeReason: degradeReason ?? 'strict-fallback-upperbound',
    };
  }
  return finalizeSyncOutcome(
    {
      ...outcome,
      degradeReason: degradeReason ?? TokenDegradeReason.UnknownFamily,
    },
    route,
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
    const outcome = await officialBackend.countMessages(messages, buildContext(input), {
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (outcome.level === 'official-api') {
      return outcome;
    }
    return { ...outcome, degradeReason: outcome.degradeReason ?? TokenDegradeReason.OfficialApiError };
  }
  return countTokensSync(input);
}

/**
 * 预算判定（字节上界短路）
 *
 * 与精确计数同口径：字节上界已在预算内 → 直接判通过，不做任何分词；
 * 上界超出预算才付精确计数（避免热路径为「明显够用」的请求反复分词）。
 *
 * @param input 计量请求（`mode` 会被忽略）
 * @param budget token 预算
 * @returns 预算判定结论
 */
export function checkTokenBudget(input: TokenCountInput, budget: number): TokenBudgetCheck {
  const texts = input.texts;
  const upper = byteUpperBound(texts);
  if (upper <= budget) {
    return { fits: true, tokens: upper, exact: false, shortCircuited: true };
  }
  const outcome = countTokensSync({ ...input, mode: 'strict' });
  return {
    fits: outcome.tokens <= budget,
    tokens: outcome.tokens,
    exact: outcome.exact,
    shortCircuited: false,
  };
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
