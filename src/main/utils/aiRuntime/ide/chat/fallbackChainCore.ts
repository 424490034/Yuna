/**
 * fallbackChainCore — 模型回退链（retry fallback）判定纯核心。
 *
 * 主轮失败（配额耗尽/限流/并发上限/模型容量/服务端错误等「换模型可解」的错误）时，
 * 从设置配置的回退链中择下一个模型重跑当前轮次，避免直接失败要求用户手动切换。
 * 判定链：错误可切换 → 触发策略放行 → 链中取出未尝试过的下一个候选。
 *
 * 零运行时依赖，供 ideChatService 与单测共享。
 */

/** 回退链映射：key = 主模型条目 id / 提供商 id / `default`；value = 有序回退模型条目 id 列表 */
export type RetryFallbackChainMap = Record<string, readonly string[]>;

/** 回退触发策略：any = 任意可切换错误；usage-limit = 仅用量上限；except-usage-limit = 除用量上限外 */
export type RetryFallbackOn = 'any' | 'usage-limit' | 'except-usage-limit';

/** 回退触发策略缺省值（与 omp retry.fallbackOn 缺省一致） */
export const DEFAULT_RETRY_FALLBACK_ON: RetryFallbackOn = 'any';

/** 一次轮次内回退尝试上限（防链式无限循环；含成功切换在内的总切换次数） */
export const RETRY_FALLBACK_MAX_ATTEMPTS = 3;

/** 归一化触发策略：非法值回退缺省 */
export function normalizeRetryFallbackOn(raw: unknown): RetryFallbackOn {
  if (raw === 'any' || raw === 'usage-limit' || raw === 'except-usage-limit') {
    return raw;
  }
  return DEFAULT_RETRY_FALLBACK_ON;
}

/** 归一化单个模型的回退列表：过滤空值/非字符串、去重、保序 */
function normalizeChainList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const value = item.trim();
    if (value === '' || seen.has(value)) {
      continue;
    }
    seen.add(value);
    out.push(value);
  }
  return out;
}

/** 归一化回退链映射（坏数据不进入解析链） */
export function normalizeFallbackChainMap(raw: unknown): RetryFallbackChainMap {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out: RetryFallbackChainMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const trimmedKey = key.trim();
    if (trimmedKey === '') {
      continue;
    }
    const list = normalizeChainList(value);
    if (list.length > 0) {
      out[trimmedKey] = list;
    }
  }
  return out;
}

/** 归一化全局回退列表（非 map 形态的单链配置） */
export function normalizeFallbackChainList(raw: unknown): string[] {
  return normalizeChainList(raw);
}

/**
 * 解析当前模型适用的回退候选源链：
 * 键优先级 主模型条目 id → 提供商 id → `default` → 全局链；全空返回空数组。
 */
export function resolveFallbackChain(params: {
  /** 按 key 的链映射 */
  chains: RetryFallbackChainMap;
  /** 全局回退链（map 未命中时的兜底） */
  globalChain?: readonly string[];
  /** 当前模型条目 id */
  modelId?: string;
  /** 当前模型提供商 id */
  providerId?: string;
}): readonly string[] {
  const { chains, globalChain } = params;
  const modelId = params.modelId?.trim();
  const providerId = params.providerId?.trim();
  if (modelId && chains[modelId]?.length) {
    return chains[modelId];
  }
  if (providerId && chains[providerId]?.length) {
    return chains[providerId];
  }
  if (chains.default?.length) {
    return chains.default;
  }
  return globalChain ?? [];
}

/**
 * 展开候选顺序：当前模型在链中时取其后的条目（不环绕，避免回退回自身或已试模型）；
 * 当前模型不在链中时返回整链（视为尚未作为主模型使用过）。
 */
export function orderFallbackCandidates(
  chain: readonly string[],
  currentModelId: string | undefined,
): string[] {
  const current = currentModelId?.trim();
  if (!current) {
    return [...chain];
  }
  const index = chain.indexOf(current);
  if (index < 0) {
    return [...chain];
  }
  return chain.slice(index + 1);
}

/** 触发策略是否放行：usage-limit 仅用量上限；except-usage-limit 仅非用量上限；any 全放行 */
export function retryFallbackAdmits(fallbackOn: RetryFallbackOn, usageLimit: boolean): boolean {
  if (fallbackOn === 'any') {
    return true;
  }
  if (fallbackOn === 'usage-limit') {
    return usageLimit;
  }
  return !usageLimit;
}

/**
 * 是否应触发模型回退：
 * 错误须「可切换」（可重试类或用量上限类），且触发策略放行。
 * 内容拒绝/参数错误/预算拒绝等切换模型无意义的错误不触发。
 */
export function shouldTriggerFallback(input: {
  fallbackOn: RetryFallbackOn;
  /** 错误被归类为可重试（限流/容量/传输/服务端） */
  retryable: boolean;
  /** 错误被归类为用量上限（配额窗口耗尽） */
  usageLimit: boolean;
  /** 签名内容拒绝：任何模型都同失败，禁止回退 */
  signedContentRejection?: boolean;
  /** 传输重试耗尽：禁止同模型重放，但回退链仍须获得机会 */
  retriesExhausted?: boolean;
}): boolean {
  // info 签名拒绝跨模型同失败，任何策略都不放行回退
  if (input.signedContentRejection) {
    return false;
  }
  // info 传输耗尽不再受 retryable/usageLimit 限制：回退链独立获得一次机会
  if (input.retriesExhausted) {
    return true;
  }
  if (!input.retryable && !input.usageLimit) {
    return false;
  }
  return retryFallbackAdmits(input.fallbackOn, input.usageLimit);
}

/**
 * 从候选顺序中取下一个未尝试过的回退模型：
 * 跳过已尝试集合（含主模型）中的条目；无剩余候选返回 undefined。
 */
export function pickFallbackModel(
  candidates: readonly string[],
  attempted: readonly string[],
): string | undefined {
  const tried = new Set(attempted.map((id) => id.trim()));
  for (const candidate of candidates) {
    if (!tried.has(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * 回退轮次预算是否仍允许再尝试（attempt 为已发生的回退次数）。
 */
export function canAttemptFallback(attempt: number): boolean {
  return attempt < RETRY_FALLBACK_MAX_ATTEMPTS;
}
