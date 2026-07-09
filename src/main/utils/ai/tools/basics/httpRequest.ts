import * as z from 'zod';
import axios, { Method } from 'axios';
// info D5: 添加 outputSchema + strict + toModelOutput，对齐 cherry-studio 范式
// info HTTP 响应可能含敏感信息（Set-Cookie/Authorization/token），toModelOutput 脱敏后透传
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import {
  assertToolBrowserUrlAllowed,
  assertToolNetworkAllowed,
} from '../_shared/policyBridge';
import { toolError, toolOk } from '../_shared/toolResult';
import {
  assertUrlSafe,
  SsrFBlockedError,
  retryAsync,
  createDedupeCache,
} from '../../infra';
import { dynamicLogCreate } from '../../../logger';

const aiToolLogger = dynamicLogCreate('ai-tool');

/**
 * httpRequest 工具的参数类型定义
 */
type HttpRequestParams = {
  /** HTTP 请求方法 */
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  /** 请求的完整 URL */
  url: string;
  /** HTTP 请求头 */
  headers?: Record<string, string>;
  /** 请求体数据 */
  body?: unknown;
  /** 超时时间（毫秒） */
  timeoutMs?: number;
};

/**
 * GET 请求缓存数据类型
 */
type GetCacheData = {
  /** 响应状态码 */
  status: number;
  /** 响应数据 */
  data: unknown;
  /** 响应头 */
  headers: Record<string, unknown>;
};

/**
 * httpRequest 工具的输入参数 Schema
 */
const parameters = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']).describe('HTTP 请求方法'),
  url: z.string().describe('请求的完整 URL'),
  headers: z.record(z.string(), z.string()).describe('HTTP 请求头').optional(),
  body: z.unknown().describe('请求体数据（JSON/字符串/二进制等，按 axios 透传）').optional(),
  timeoutMs: z.number().describe('超时时间（毫秒，默认 10000）。').optional(),
});

// info D5: HTTP 请求成功输出 Schema — 含 request/response（可选 cached 标记缓存命中）
const httpRequestSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    request: z.object({
      method: z.string().describe('HTTP 方法'),
      url: z.string().describe('请求 URL'),
      headers: z.record(z.string(), z.string()).nullable().describe('请求头'),
      timeoutMs: z.number().describe('超时时间（毫秒）'),
    }),
    response: z.object({
      status: z.number().describe('HTTP 状态码'),
      statusText: z.string().describe('状态文本'),
      headers: z.record(z.string(), z.unknown()).describe('响应头（可能含敏感信息，toModelOutput 会脱敏）'),
      data: z.unknown().describe('响应体（按 axios 透传，类型不确定）'),
    }),
    cached: z.boolean().optional().describe('是否命中缓存'),
  }),
});

// info D5: HTTP 请求错误输出 Schema — SSRF/策略校验/网络异常
const httpRequestErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
  details: z.object({ url: z.string() }).optional().describe('相关 URL'),
});

// info D5: HTTP 请求输出 Schema — union 表达成功/失败二态
export const httpRequestOutputSchema = z.union([
  httpRequestSuccessSchema,
  httpRequestErrorSchema,
]);

// info D5: HTTP 请求输出类型
export type HttpRequestOutput = z.infer<typeof httpRequestOutputSchema>;

// info D5: 敏感响应头列表 — 这些头的值可能含 token/cookie，需脱敏
const SENSITIVE_RESPONSE_HEADERS = new Set([
  'set-cookie',
  'cookie',
  'authorization',
  'x-api-key',
  'x-auth-token',
  'proxy-authorization',
]);

// info D5: 脱敏响应头 — 把敏感头的值替换为 [REDACTED]，避免泄漏 token/cookie 给模型
function redactSensitiveHeaders(
  headers: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_RESPONSE_HEADERS.has(key.toLowerCase())) {
      result[key] = '[REDACTED]';
    } else {
      result[key] = value;
    }
  }
  return result;
}

// info D5: 类型守卫 — 判断输出是否为错误形态
function isHttpRequestError(
  output: unknown,
): output is { status: 'error'; message: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'status' in output &&
    (output as { status: unknown }).status === 'error' &&
    'message' in output
  );
}

// info D5: 把 execute 返回值转为模型可见内容
// info 错误降级文案（统一加前缀避免双重前缀），成功脱敏响应头后透传 json
function httpRequestMappingOutput(output: unknown): ToolModelOutput {
  if (isHttpRequestError(output)) {
    return { type: 'text', value: `HTTP 请求失败: ${output.message}` };
  }
  // info 成功时脱敏响应头，避免泄漏 token/cookie 给模型
  const success = output as {
    details: { response: { headers: Record<string, unknown> } };
  };
  const redactedDetails = {
    ...success.details,
    response: {
      ...success.details.response,
      headers: redactSensitiveHeaders(success.details.response.headers),
    },
  };
  return { type: 'json', value: { ...success, details: redactedDetails } };
}

/** GET 请求去重缓存，防止重复请求同一 URL */
const httpGetCache = createDedupeCache<GetCacheData>({
  ttlMs: 30000,
  maxSize: 100,
});

/**
 * 生成请求缓存键
 * @param method - HTTP 方法
 * @param url - 请求 URL
 * @returns 缓存键字符串
 */
function generateCacheKey(method: string, url: string): string {
  return `${method.toUpperCase()}:${url}`;
}

/**
 * 发送 HTTP 请求工具
 * 支持 GET, POST, PUT, DELETE, PATCH 方法
 * 用于与外部 API 交互
 */
export const httpRequest: AnyAgentTool<HttpRequestParams> = {
  name: 'httpRequest',
  description:
    '发送 HTTP 请求。支持 GET, POST, PUT, DELETE, PATCH 方法。用于与外部 API 交互。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: httpRequestOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功脱敏响应头后透传 json
  toModelOutput: ({ output }) => httpRequestMappingOutput(output),
  execute: async (params: HttpRequestParams): Promise<unknown> => {
    const { method, url, headers, body, timeoutMs } = params;
    try {
      // SSRF 防护：验证 URL 安全性
      try {
        assertUrlSafe(url);
      } catch (error) {
        if (error instanceof SsrFBlockedError) {
          // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
          return toolError({
            message: error.message,
            details: { url },
          });
        }
        throw error;
      }

      // 原有策略校验
      try {
        assertToolBrowserUrlAllowed(url);
        const urlObj = new URL(url);
        const port = urlObj.port ? Number(urlObj.port) : undefined;
        assertToolNetworkAllowed(
          urlObj.hostname,
          Number.isFinite(port) ? port : undefined,
        );
      } catch (e) {
        // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
        const message = e instanceof Error ? e.message : String(e);
        return toolError({
          message,
          details: { url },
        });
      }

      // GET 请求去重缓存检查
      const cacheKey = generateCacheKey(method, url);
      if (method === 'GET') {
        const cached = httpGetCache.peek(cacheKey);
        if (cached) {
          aiToolLogger.debug(`[httpRequest] 命中缓存: ${cacheKey}`);
          return toolOk({
            summary: '请求完成（缓存）',
            details: {
              request: { method, url, headers, timeoutMs: timeoutMs ?? 10000 },
              response: {
                status: cached.status,
                statusText: 'OK (cached)',
                headers: cached.headers,
                data: cached.data,
              },
              cached: true,
            },
          });
        }
      }

      // 使用重试机制发送请求
      const response = await retryAsync(
        async () => {
          const res = await axios({
            method: method as Method,
            url,
            headers,
            data: body,
            timeout: timeoutMs ?? 10000,
            validateStatus: () => true,
          });
          return res;
        },
        {
          attempts: 3,
          minDelayMs: 200,
          maxDelayMs: 5000,
          jitter: 0.1,
          onRetry: (info) => {
            aiToolLogger.debug(
              `[httpRequest] 重试 ${info.attempt}/${info.maxAttempts}，延迟 ${info.delayMs}ms，URL: ${url}，错误: ${info.err instanceof Error ? info.err.message : String(info.err)}`,
            );
          },
        },
      );

      // 缓存成功的 GET 请求结果
      if (method === 'GET' && response.status >= 200 && response.status < 300) {
        httpGetCache.set(cacheKey, {
          status: response.status,
          data: response.data as unknown,
          headers: response.headers as Record<string, unknown>,
        });
      }

      return toolOk({
        summary: '请求完成',
        details: {
          request: { method, url, headers, timeoutMs: timeoutMs ?? 10000 },
          response: {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            data: response.data as unknown,
          },
        },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};
