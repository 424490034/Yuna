/**
 * 扩展搜索源测试公共夹具
 * 提供请求构造、fetch 采集桩与响应样例（不访问真实网络）
 */
import { parseSearchQuery } from '../../../query';
import type { ParsedSearchRequest } from '../../types';
import type { EngineConfig } from '../../../engine';

// 单次请求采集结果
export interface Captured {
  // 请求地址
  url: string;
  // 请求头（小写键）
  headers: Record<string, string>;
  // JSON 请求体
  body: Record<string, unknown>;
  // 是否携带中断信号
  hasSignal: boolean;
}

// 构造解析后的搜索请求（与引擎下发的结构一致）
export function makeRequest(query: string, overrides: Partial<ParsedSearchRequest> = {}): ParsedSearchRequest {
  const parsed = parseSearchQuery(query);
  return {
    query: parsed.raw,
    parsed,
    sites: parsed.sites,
    excludedSites: parsed.excludedSites,
    after: parsed.after,
    before: parsed.before,
    count: 5,
    timeoutMs: 5_000,
    ...overrides,
  };
}

// 构造可采集请求的 fetch 桩
export function makeFetch(captured: Captured[], payload: unknown, status = 200): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    const rawHeaders = init?.headers;
    if (rawHeaders && !Array.isArray(rawHeaders) && !(rawHeaders instanceof Headers)) {
      for (const [key, value] of Object.entries(rawHeaders)) {
        headers[key.toLowerCase()] = String(value);
      }
    }
    captured.push({
      url: String(input),
      headers,
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      hasSignal: init?.signal instanceof AbortSignal,
    });
    return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
}

// 构造引擎配置
export function makeConfig(overrides: Partial<EngineConfig> = {}): EngineConfig {
  return { keysByProvider: {}, timeoutMs: 5_000, ...overrides };
}

// Sofya 响应夹具
export const SOFYA_RESULTS = {
  results: [
    { title: 'Bun v1.4.3', url: 'https://bun.com/blog/bun-v1.4.3', content: 'Fixes 166 issues,\n  addressing 122.' },
    { title: '', url: 'https://bun.com/docs', content: '' },
    { title: '重复', url: 'https://bun.com/blog/bun-v1.4.3', content: 'duplicate' },
    { title: '非法', url: 'javascript:alert(1)', content: 'dropped' },
  ],
};

// Keenable 响应夹具
export const KEENABLE_RESULTS = {
  results: [
    { title: 'Bun v1.4.3', url: 'https://bun.com/blog/bun-v1.4.3', snippet: 'release notes', description: '' },
    { title: 'Bun docs', url: 'https://bun.com/docs', snippet: '', description: 'legacy description' },
    { title: '非法', url: 'ftp://bun.com/file', snippet: 'dropped' },
  ],
};
