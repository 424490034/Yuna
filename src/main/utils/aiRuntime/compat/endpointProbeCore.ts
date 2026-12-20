/**
 * endpointProbeCore — GET-only 端点指纹探测执行（真实 HTTP，无推理）
 *
 * 口径：先读 `{base}/models`，未决时再并发读取各规则声明的少量 root 路由；
 * 传输失败（拿不到 HTTP 响应）不落结论，留待下次刷新重试。
 */
import { deadline } from '@deepseek-ai/dsh-timeout';

import { endpointProbePlan } from './endpointPlanCore';
import { concludeEndpointProbe } from './endpointDetectionCore';
import type {
  EndpointFetch,
  EndpointObservation,
  EndpointObservations,
  ProbeEndpointTypeInput,
} from './endpointDetectionTypes';
import type { EndpointTypeDetection } from './endpointTypeCacheCore';

// info 对外导出探测 fetch 类型，便于调用方注入
export type { EndpointFetch } from './endpointDetectionTypes';

/** 一次 GET；传输失败或超时返回 undefined */
async function observe(
  fetchImpl: EndpointFetch,
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<EndpointObservation | undefined> {
  const requestDeadline = deadline(undefined, timeoutMs, 'ENDPOINT_PROBE_TIMEOUT');
  try {
    const response = await fetchImpl(url, { headers, signal: requestDeadline.signal });
    const body = await response.text();
    const observed: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      observed[name.toLowerCase()] = value;
    });
    return { status: response.status, headers: observed, body };
  } catch {
    return undefined;
  } finally {
    requestDeadline[Symbol.dispose]();
  }
}

/** 用 GET-only 探测端点引擎类型；传输失败导致本轮不决时返回 undefined */
export async function probeEndpointType(
  input: ProbeEndpointTypeInput,
): Promise<EndpointTypeDetection | undefined> {
  const plan = endpointProbePlan(input.baseUrl);
  if (!plan) {
    return undefined;
  }
  const timeoutMs = input.timeoutMs ?? 3000;
  const models = await observe(input.fetch, plan.models, input.headers, timeoutMs);
  if (!models) {
    return undefined;
  }
  const root: Record<string, EndpointObservation | undefined> = {};
  const observations: EndpointObservations = { models, root };
  const fromListing = concludeEndpointProbe(plan, observations);
  if (fromListing) {
    return fromListing;
  }
  const responses = await Promise.all(
    plan.root.map((probe) => observe(input.fetch, probe.url, input.headers, timeoutMs)),
  );
  for (let index = 0; index < plan.root.length; index++) {
    const probe = plan.root[index];
    if (probe) {
      root[probe.path] = responses[index];
    }
  }
  return concludeEndpointProbe(plan, observations);
}
