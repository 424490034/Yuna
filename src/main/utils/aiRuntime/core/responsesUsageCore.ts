/**
 * responsesUsageCore — Responses/Codex usage 缓存归属纯核心。
 *
 * 口径：
 * - 缓存读取取 input_tokens_details.cached_tokens（回退顶层 cache_read_input_tokens）；
 * - 缓存写入取 cache_creation_input_tokens，缺失时累加 cache_write_tokens_details 的各 TTL 桶；
 * - noCache = input_tokens − cacheRead − cacheWrite，且不为负；
 * - 缺失字段保持 undefined，不伪造 0（避免把「未知」展示成「无缓存」）。
 */

import type { JSONObject, LanguageModelV3Usage } from '@ai-sdk/provider';

/** Responses/Codex usage 原始形状（字段均可选，网关差异较大） */
export interface ResponsesUsageRaw {
  // info 输入 token 数（含缓存读写）
  input_tokens?: number;
  // info 输出 token 数
  output_tokens?: number;
  // info 总 token 数
  total_tokens?: number;
  // info 输入明细（OpenAI 兼容 cached_tokens）
  input_tokens_details?: {
    // info 命中缓存的输入 token 数
    cached_tokens?: number;
  };
  // info 顶层缓存读取（部分端点形态）
  cache_read_input_tokens?: number;
  // info 顶层缓存写入（Anthropic 形态）
  cache_creation_input_tokens?: number;
  // info 缓存写入 TTL 桶（Codex/Responses 仅报桶时按桶求和）
  cache_write_tokens_details?:
    | number
    | Record<string, number | undefined>;
  // info 输出明细（reasoning token）
  output_tokens_details?: {
    // info reasoning token 数
    reasoning_tokens?: number;
  };
  // info xAI 语音计费字段（顶层 seconds）随 raw 原样透传
  seconds?: number;
}

/** 归一化后的缓存归属 */
export interface ResponsesCacheUsage {
  // info 缓存读取 token 数
  cacheRead?: number;
  // info 缓存写入 token 数
  cacheWrite?: number;
  // info 未命中缓存的输入 token 数
  noCache?: number;
}

/** 转有限数字；非法值返回 undefined */
function toFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 累加 TTL 桶（支持数字直传与对象多桶） */
function sumTtlBuckets(value: unknown): number | undefined {
  const direct = toFiniteNumber(value);
  if (direct !== undefined) {
    return direct;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  let sum = 0;
  let seen = false;
  for (const bucket of Object.values(value as Record<string, unknown>)) {
    const tokens = toFiniteNumber(bucket);
    if (tokens !== undefined) {
      sum += tokens;
      seen = true;
    }
  }
  return seen ? sum : undefined;
}

/**
 * 解析缓存读取/写入归属。
 *
 * @param raw Responses/Codex usage 原始载荷
 * @returns 缓存归属（缺失字段为 undefined）
 */
export function resolveResponsesCacheUsage(
  raw?: ResponsesUsageRaw,
): ResponsesCacheUsage {
  if (!raw) {
    return {};
  }
  const inputTotal = toFiniteNumber(raw.input_tokens);
  const cacheRead =
    toFiniteNumber(raw.input_tokens_details?.cached_tokens) ??
    toFiniteNumber(raw.cache_read_input_tokens);
  const cacheWrite =
    toFiniteNumber(raw.cache_creation_input_tokens) ??
    sumTtlBuckets(raw.cache_write_tokens_details);
  const noCache =
    inputTotal !== undefined
      ? Math.max(0, inputTotal - (cacheRead ?? 0) - (cacheWrite ?? 0))
      : undefined;
  return { cacheRead, cacheWrite, noCache };
}

/**
 * 构造 AI SDK V3 usage（缓存读写不再置 undefined）。
 *
 * @param raw Responses/Codex usage 原始载荷
 * @returns 语言模型 usage
 */
export function buildResponsesLanguageUsage(
  raw?: ResponsesUsageRaw,
): LanguageModelV3Usage {
  const cache = resolveResponsesCacheUsage(raw);
  return {
    inputTokens: {
      total: raw?.input_tokens,
      noCache: cache.noCache ?? raw?.input_tokens,
      cacheRead: cache.cacheRead,
      cacheWrite: cache.cacheWrite,
    },
    outputTokens: {
      total: raw?.output_tokens,
      text: raw?.output_tokens,
      reasoning: raw?.output_tokens_details?.reasoning_tokens,
    },
    raw: raw as unknown as JSONObject,
  };
}
