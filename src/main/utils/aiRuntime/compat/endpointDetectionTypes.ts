/**
 * endpointDetectionTypes — 端点指纹探测共享类型（无运行时逻辑）
 */

/** 单次 GET 的观测结果（响应头名已归一为小写） */
export interface EndpointObservation {
  status: number;
  headers: Readonly<Record<string, string>>;
  body: string;
}

/** 一个探测计划的所有响应；缺失的响应表示传输失败 */
export interface EndpointObservations {
  /** `/models` 响应 */
  models?: EndpointObservation;
  /** 各 root 路由响应，按 root 相对路径索引 */
  root: Readonly<Record<string, EndpointObservation | undefined>>;
}

/** 一个 root 相对 GET */
export interface EndpointRootProbe {
  /** 规则中书写的路径（如 `/live`） */
  path: string;
  url: string;
}

/** 喂给检测的 GET 计划 */
export interface EndpointProbePlan {
  /** `{base}/models`（OpenAI 兼容模型列表） */
  models: string;
  /** 各规则读取的 root 相对路由（按路径升序） */
  root: readonly EndpointRootProbe[];
}

/** 命中的端点类型与对应规则证据 */
export interface EndpointTypeMatch {
  type: string;
  evidence: string;
}

/** 探测用 fetch 响应的最小结构 */
export interface EndpointFetchResponse {
  status: number;
  headers: { forEach(callback: (value: string, name: string) => void): void };
  text(): Promise<string>;
}

/** 探测用 fetch 的最小结构（与原生 fetch/Response 兼容） */
export type EndpointFetch = (
  url: string,
  init: { headers: Record<string, string>; signal?: AbortSignal },
) => Promise<EndpointFetchResponse>;

/** 端点探测入参 */
export interface ProbeEndpointTypeInput {
  /** 探测用 fetch 实现 */
  fetch: EndpointFetch;
  /** provider base URL */
  baseUrl: string;
  /** provider 自身请求头 */
  headers: Record<string, string>;
  /** 单次 GET 超时预算（毫秒），缺省 3000 */
  timeoutMs?: number;
}
