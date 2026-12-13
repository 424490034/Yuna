/**
 * endpointTypeResolveCore — provider 端点类型解析与 GET-only 指纹探测编排（含缓存）
 *
 * 口径：
 * - 显式声明优先，其次读取进程内探测缓存，仅自定义 OpenAI chat 端点才会发起探测；
 * - 探测为只读 GET，命中缓存 7 天、未命中缓存 1 天，传输失败不落结论、下次重试；
 * - 未配置且未探测出时返回 undefined，调用方保持历史请求行为（零漂移）。
 */
import { aiLogger } from '../../logger';
import { probeEndpointType } from '../compat/endpointProbeCore';
import {
  closestEndpointType,
  endpointTypeProbeBaseUrl,
  resolveProviderEndpointType,
} from '../compat/endpointTypeCore';
import {
  readEndpointTypeDetection,
  writeEndpointTypeDetection,
  type EndpointTypeDetection,
} from '../compat/endpointTypeCacheCore';
import type { EndpointFetch } from '../compat/endpointDetectionTypes';

/** 端点类型解析入参（运行时账户解析层的最小切片） */
export interface RuntimeEndpointTypeInput {
  // info provider 运行时 key
  providerKey: string;
  // info 厂商 ID
  vendorId: string;
  // info provider base URL（缺省不探测）
  baseUrl: string | undefined;
  // info 协议（仅 OpenAI chat 端点参与探测）
  apiProtocol: string;
  // info 账户显式声明的端点类型（opt-in）
  explicitType?: string;
  // info 探测复用的请求头
  headers?: Record<string, string>;
  // info 已知（目录）provider 判定，缺省视为未知（允许名称推断）
  isKnownProvider?: (id: string) => boolean;
  // info 探测 fetch 注入（测试用），缺省全局 fetch
  fetchImpl?: EndpointFetch;
  // info 单次 GET 超时预算（毫秒），缺省较短以降低解析延迟
  timeoutMs?: number;
  // info 当前时间（测试用），缺省 Date.now
  now?: () => number;
}

/** 探测单次 GET 预算（毫秒）：本地引擎响应很快，短预算避免拖慢自定义端点解析 */
const DEFAULT_PROBE_TIMEOUT_MS = 1500;

/** 已知（目录）provider 判定门：未注入时一律视为未知 */
function knownProviderGate(
  input: RuntimeEndpointTypeInput,
): (id: string) => boolean {
  return input.isKnownProvider ?? (() => false);
}

/** 执行一次 best-effort 探测；异常或传输失败返回 undefined（下次重试） */
async function probeBestEffort(
  input: RuntimeEndpointTypeInput,
  baseUrl: string,
): Promise<EndpointTypeDetection | undefined> {
  const fetchImpl = input.fetchImpl ?? (globalThis.fetch as unknown as EndpointFetch);
  try {
    return await probeEndpointType({
      fetch: fetchImpl,
      baseUrl,
      headers: input.headers ?? {},
      timeoutMs: input.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS,
    });
  } catch (error) {
    aiLogger.warn(`[aiRuntime] 端点类型探测异常: ${String(error)}`);
    return undefined;
  }
}

/**
 * 解析 provider 端点类型：
 * - 显式声明：保守归一别名后直接采用（不探测）；
 * - 有新鲜缓存：直接按缓存结论解析（含未命中的 1 天负缓存）；
 * - 仅自定义 OpenAI chat 端点：GET-only 指纹探测，命中/未命中均写缓存；
 * - 其余情况按名称携带推断，未命中返回 undefined。
 */
export async function resolveRuntimeEndpointType(
  input: RuntimeEndpointTypeInput,
): Promise<string | undefined> {
  const explicit = input.explicitType?.trim();
  if (explicit) {
    return closestEndpointType(explicit) ?? explicit;
  }
  const isKnown = knownProviderGate(input);
  const { providerKey, baseUrl, apiProtocol } = input;
  if (!baseUrl) {
    return resolveProviderEndpointType(providerKey, { api: apiProtocol }, undefined, isKnown);
  }
  const config = { api: apiProtocol, baseUrl };
  const cached = readEndpointTypeDetection(
    providerKey,
    baseUrl,
    input.now?.() ?? Date.now(),
  );
  if (cached) {
    return resolveProviderEndpointType(providerKey, config, cached.type, isKnown);
  }
  const probeBase = endpointTypeProbeBaseUrl(providerKey, config, isKnown);
  if (!probeBase) {
    return resolveProviderEndpointType(providerKey, config, undefined, isKnown);
  }
  const detection = await probeBestEffort(input, probeBase);
  if (detection) {
    writeEndpointTypeDetection(providerKey, probeBase, detection);
    if (detection.type) {
      aiLogger.info(
        `[aiRuntime] 端点类型探测命中: provider=${providerKey}, type=${detection.type}, evidence=${detection.evidence ?? ''}`,
      );
    }
  }
  return resolveProviderEndpointType(providerKey, config, detection?.type, isKnown);
}
