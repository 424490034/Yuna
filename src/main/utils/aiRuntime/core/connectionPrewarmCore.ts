/**
 * LLM 连接预热核心（空闲期建连，首包跳过 DNS/TCP/TLS）
 *
 * 口径：
 * - 仅对声明预热能力且命中 provider 自身端点的目标预热；
 * - 预热目标优先取请求真实到达的 origin（dispatch 记录），无记录时回退端点 URL 推断；
 * - 无凭据 HEAD 探活（不计费，host 以 401/404/405 应答即完成建连）；
 * - 同 origin 节流（30s），失败静默（错误边界内），不影响主链路。
 */

import { aiLogger } from '../../logger';
import { customFetch, systemProxyFetch } from '../observability/customFetch';
import { resolveProxyFetch } from './proxyFetch';
import type { ModelCapabilities } from './types';
import { isProviderOwnedEndpoint, type FetchLike } from './requestCompressionCore';

/** 同 origin 两次预热的最小间隔（连接池保活时间远大于该值，更密只会徒增请求） */
const PREWARM_INTERVAL_MS = 30_000;

/** 单次预热超时（探活请求不应占用主链路等待时间） */
const PREWARM_TIMEOUT_MS = 10_000;

/** origin 最近一次预热时间（节流记忆） */
const prewarmedAt = new Map<string, number>();

/** 各 provider 最后一次真实 POST 请求到达的 origin（预热目标的真实性依据） */
const dispatchOrigins = new Map<string, string>();

/** dispatch 记录上限（防长会话内存膨胀；超限整体清空，代价仅一次重新学习） */
const DISPATCH_ORIGIN_CACHE_MAX = 1024;

/** 记录一次真实 POST 请求到达的 origin（URL 解析失败静默忽略） */
export function recordDispatchOrigin(providerKey: string, url: string): void {
  try {
    const origin = new URL(url).origin;
    if (dispatchOrigins.get(providerKey) === origin) return;
    if (dispatchOrigins.size >= DISPATCH_ORIGIN_CACHE_MAX) dispatchOrigins.clear();
    dispatchOrigins.set(providerKey, origin);
  } catch {
    return;
  }
}

/** 读取 provider 最后一次真实请求到达的 origin（无记录返回 undefined） */
export function lastDispatchOrigin(providerKey: string): string | undefined {
  return dispatchOrigins.get(providerKey);
}

/** 预热目标解析入参 */
export interface PrewarmOriginInput {
  /** vendor ID（provider 自身端点判定的键） */
  vendorId: string;
  /** 端点能力位（预热声明来源；缺省不预热） */
  capabilities?: ModelCapabilities;
  /** 端点请求 URL（无 dispatch 记录时的 origin 推断来源） */
  url: string;
  /** provider 键（dispatch 记录查询键；缺省用 vendorId） */
  providerKey?: string;
}

/**
 * 解析预热目标 origin：未声明预热或非 provider 自身端点返回 undefined；
 * dispatch 记录（真实到达 origin）优先，回退端点 URL 推断。错误边界内，绝不抛出。
 */
export function resolvePrewarmOrigin(input: PrewarmOriginInput): string | undefined {
  try {
    const { vendorId, capabilities, url, providerKey } = input;
    if (capabilities?.supportsConnectionPrewarm !== true) return undefined;
    if (!isProviderOwnedEndpoint(vendorId, url)) return undefined;
    const dispatched = lastDispatchOrigin(providerKey ?? vendorId);
    if (dispatched) return dispatched;
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/** 预热执行入参（fetch 单独注入，与目标解析解耦） */
export type PrewarmConnectionInput = PrewarmOriginInput;

/**
 * 对目标 origin 建连/保活：无凭据 HEAD 探活，节流 per origin，失败静默。
 * 响应体立即取消（探活请求无业务语义）。
 */
export async function prewarmModelConnection(
  fetch: FetchLike,
  input: PrewarmConnectionInput,
): Promise<void> {
  let origin: string | undefined;
  try {
    origin = resolvePrewarmOrigin(input);
    if (!origin) return;
    const now = Date.now();
    const last = prewarmedAt.get(origin);
    if (last !== undefined && now - last < PREWARM_INTERVAL_MS) return;
    prewarmedAt.set(origin, now);
    const response = await fetch(origin, {
      method: 'HEAD',
      headers: {},
      signal: AbortSignal.timeout(PREWARM_TIMEOUT_MS),
    });
    await response.body?.cancel();
  } catch (error) {
    aiLogger.info(
      `[Prewarm/${input.vendorId}] 连接预热失败（不影响主链路）: origin=${origin ?? 'unknown'}, ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 解析预热专用底层 fetch：provider 代理存在时走代理 session（与真实请求同连接池），
 * 否则走默认网络栈。惰性解析并缓存 per 调用。
 */
export async function resolvePrewarmFetch(
  proxyUrl?: string,
  proxyNoProxy?: string[],
  useSystemProxy?: boolean,
): Promise<FetchLike> {
  // info 未配置模型代理：默认直连；用户开启跟随系统代理时用默认会话 fetch
  const directFetch = useSystemProxy ? systemProxyFetch : customFetch;
  if (!proxyUrl?.trim()) return directFetch;
  const proxied = await resolveProxyFetch(proxyUrl, proxyNoProxy);
  return (proxied ?? directFetch) as FetchLike;
}

/** 后台预热入参（fetch 由代理配置解析，调用方无需注入） */
export interface PrewarmInBackgroundInput extends PrewarmOriginInput {
  /** Provider 级 HTTP(S) 代理（存在时预热走同代理连接池） */
  proxyUrl?: string;
  /** 代理绕过规则 */
  proxyNoProxy?: string[];
  /** 未配置模型代理时是否跟随系统代理 */
  useSystemProxy?: boolean;
}

/**
 * 后台预热入口（fire-and-forget）：解析预热 fetch 后执行探活。
 * 整体处于错误边界内，任何失败只留日志，绝不影响主链路。
 */
export async function prewarmConnectionInBackground(
  input: PrewarmInBackgroundInput,
): Promise<void> {
  try {
    const fetch = await resolvePrewarmFetch(
      input.proxyUrl,
      input.proxyNoProxy,
      input.useSystemProxy,
    );
    await prewarmModelConnection(fetch, input);
  } catch (error) {
    aiLogger.info(
      `[Prewarm/${input.vendorId}] 连接预热失败（不影响主链路）: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 测试钩子：清空节流与 dispatch 记忆 */
export function resetConnectionPrewarmForTesting(): void {
  prewarmedAt.clear();
  dispatchOrigins.clear();
}
