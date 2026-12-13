/**
 * endpointPlanCore — 端点探测 URL 与计划生成（纯函数，无 IO）
 */
import { SERVING_ENGINE_ROOT_PATHS } from './servingEngineDetectionRules';
import type { EndpointProbePlan } from './endpointDetectionTypes';

/** 解析 URL；非法返回 undefined */
function parseUrl(baseUrl: string): URL | undefined {
  try {
    return new URL(baseUrl.trim());
  } catch {
    return undefined;
  }
}

/** base URL 挂载的服务器根：去查询/片段/尾斜杠与尾部 `/v1` 段 */
export function endpointRootUrl(baseUrl: string): string | undefined {
  const url = parseUrl(baseUrl);
  if (!url) {
    return undefined;
  }
  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  return url.toString().replace(/\/+$/, '');
}

/** 该 base URL 的探测 GET 计划；URL 非法返回 undefined */
export function endpointProbePlan(baseUrl: string): EndpointProbePlan | undefined {
  const url = parseUrl(baseUrl);
  const root = endpointRootUrl(baseUrl);
  if (!url || root === undefined) {
    return undefined;
  }
  url.hash = '';
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/models`;
  return {
    models: url.toString(),
    root: SERVING_ENGINE_ROOT_PATHS.map((path) => ({ path, url: `${root}${path}` })),
  };
}
