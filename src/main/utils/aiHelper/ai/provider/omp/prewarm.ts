// info OMP Provider 连接预热：对端点 origin 发送无凭据 HEAD 建连，按 origin 节流
// info 失败静默并返回 skipped，绝不影响主链路

import { resolveOmpProviderBaseUrl, type OmpEnv } from './registry';
import type { OmpProviderDefinition } from './types';

// info fetch 注入签名
export type OmpPrewarmFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

// info 预热入参
export interface OmpPrewarmInput {
  // info Provider 定义
  definition: OmpProviderDefinition;
  // info 环境变量快照
  env?: OmpEnv;
  // info 显式端点覆盖
  baseUrl?: string;
  // info fetch 注入
  fetchImpl?: OmpPrewarmFetch;
  // info 当前时间（缺省 Date.now）
  now?: number;
}

// info 预热结论
export interface OmpPrewarmResult {
  // info 结论
  status: 'prewarmed' | 'skipped';
  // info 预热 origin
  origin?: string;
  // info 跳过原因
  reason?: string;
}

// info 同 origin 最小预热间隔
const PREWARM_INTERVAL_MS = 30_000;

// info 单次预热超时
const PREWARM_TIMEOUT_MS = 10_000;

// info origin 最近预热时间（节流记忆）
const prewarmedAt = new Map<string, number>();

// info 对 Provider 端点执行建连预热
export async function prewarmOmpProviderConnection(
  input: OmpPrewarmInput,
): Promise<OmpPrewarmResult> {
  const { definition } = input;
  if (!definition.supportsConnectionPrewarm) {
    return { status: 'skipped', reason: 'prewarm_not_supported' };
  }
  const baseUrl =
    input.baseUrl?.trim() ||
    resolveOmpProviderBaseUrl(definition, input.env ?? process.env);
  if (!baseUrl) {
    return { status: 'skipped', reason: 'missing_base_url' };
  }
  let origin: string;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return { status: 'skipped', reason: 'invalid_base_url' };
  }

  const now = input.now ?? Date.now();
  const last = prewarmedAt.get(origin);
  if (last !== undefined && now - last < PREWARM_INTERVAL_MS) {
    return { status: 'skipped', reason: 'throttled', origin };
  }
  prewarmedAt.set(origin, now);

  try {
    const fetchImpl = input.fetchImpl ?? fetch;
    const response = await fetchImpl(origin, {
      method: 'HEAD',
      headers: {},
      signal: AbortSignal.timeout(PREWARM_TIMEOUT_MS),
    });
    await response.body?.cancel();
    return { status: 'prewarmed', origin };
  } catch {
    return { status: 'skipped', reason: 'prewarm_failed', origin };
  }
}

// info 测试钩子：清空节流记忆
export function resetOmpPrewarmForTesting(): void {
  prewarmedAt.clear();
}
