/**
 * 原生压缩客户端（Anthropic Messages 压缩 beta）
 *
 * 口径：
 * - 裸 HTTP + beta 头；请求体只含「待摘要前缀」，与常规轮同域构造；
 * - 5xx / 429 走退避重试（上限可配），4xx 判失败不重试；
 * - 返回值区分「成功」「可重试失败」「不可重试失败」，调用方据此决定回退本地摘要。
 */
import { customFetch } from '../../../observability/customFetch';
// info 接口版本单一出口：与压缩探针/SDK 路径共用解析（缺省 2023-06-01，可配覆盖）
import { resolveAnthropicApiVersion } from '../../../core/anthropicApiVersionCore';
import {
  ANTHROPIC_COMPACTION_BETA,
  buildAnthropicMessagesUrl,
} from './anthropicCompactionProbe';
import { mergeCompactionHeaders } from './compactionHeaderMergeCore';

/** 压缩请求构造入参 */
export interface AnthropicCompactionRequestInput {
  /** 端点根地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型标识 */
  model: string;
  /** 系统提示（可与常规轮同口径） */
  system?: string;
  /** 待摘要消息（已切分） */
  messages: readonly unknown[];
  /** 工具定义（可选，必须与常规轮同口径） */
  tools?: readonly unknown[];
  /** 压缩指令 */
  instructions?: string;
  /** 输出上限 */
  maxTokens?: number;
  /** 透传自定义请求头（provider headers） */
  headers?: Record<string, string>;
  /** OAuth access token（存在时使用 Authorization Bearer，不再发送 x-api-key） */
  oauthToken?: string;
  /** 接口版本覆盖（provider 配置 anthropicApiVersion 时透传；缺省 2023-06-01） */
  apiVersion?: string;
}

/** 压缩请求 */
export interface AnthropicCompactionRequest {
  /** 请求地址 */
  url: string;
  /** 请求头（含 beta 头） */
  headers: Record<string, string>;
  /** 请求体 JSON 文本 */
  body: string;
}

/** 失败分类 */
export type CompactionFailureKind = 'ok' | 'client-error' | 'rate-limited' | 'server-error' | 'network-error' | 'invalid-response';

/** 压缩执行结论 */
export interface AnthropicCompactionResult {
  /** 是否成功 */
  ok: boolean;
  /** 压缩摘要 */
  summary?: string;
  /** 签名块（原样回放） */
  signature?: string;
  /** 压缩报告用量（provider 返回时） */
  usage?: { inputTokens?: number; outputTokens?: number };
  /** 失败分类 */
  failure?: CompactionFailureKind;
  /** HTTP 状态码（网络异常为 0） */
  status: number;
  /** 实际尝试次数 */
  attempts: number;
  /** 说明 */
  message: string;
}

/** 响应替身（结构兼容全局 fetch） */
export interface CompactionFetchResponse {
  /** 状态码 */
  status: number;
  /** 响应体文本 */
  text(): Promise<string>;
}

/** 请求实现（可注入替身） */
export type CompactionFetchImpl = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<CompactionFetchResponse>;

/** 客户端选项 */
export interface AnthropicCompactionClientOptions {
  /** 端点根地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 输出上限 */
  maxTokens?: number;
  /** 最大尝试次数（含首次） */
  maxAttempts?: number;
  /** 单次请求超时 */
  timeoutMs?: number;
  /** 退避基数（毫秒） */
  backoffMs?: number;
  /** 幂等键（可选，重试不重复计费） */
  idempotencyKey?: string;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 请求实现 */
  fetchImpl?: CompactionFetchImpl;
  /** 退避等待（可注入，测试用） */
  sleep?: (ms: number) => Promise<void>;
}

/** 默认请求实现 */
const defaultFetchImpl: CompactionFetchImpl = (url, init) => customFetch(url, init);

/**
 * 构造原生压缩请求
 *
 * @param input 请求入参
 * @returns 请求（URL / 头 / 体）
 */
export function buildAnthropicCompactionRequest(
  input: AnthropicCompactionRequestInput,
): AnthropicCompactionRequest {
  const body: Record<string, unknown> = {
    model: input.model,
    messages: input.messages,
    compaction: {
      type: 'summarize',
      ...(input.instructions ? { instructions: input.instructions } : {}),
    },
    max_tokens: input.maxTokens ?? 8192,
    ...(input.system ? { system: input.system } : {}),
    ...(input.tools && input.tools.length > 0 ? { tools: input.tools } : {}),
  };
  return {
    url: buildAnthropicMessagesUrl(input.baseUrl),
    headers: mergeCompactionHeaders(
      {
        'content-type': 'application/json',
        ...(input.oauthToken
          ? { authorization: `Bearer ${input.oauthToken}` }
          : { 'x-api-key': input.apiKey }),
        'anthropic-version': resolveAnthropicApiVersion(input.apiVersion),
        'anthropic-beta': ANTHROPIC_COMPACTION_BETA,
      },
      input.headers,
    ),
    body: JSON.stringify(body),
  };
}

/** 按状态码归类失败 */
export function classifyCompactionFailure(status: number): CompactionFailureKind {
  if (status === 429) {
    return 'rate-limited';
  }
  if (status >= 500) {
    return 'server-error';
  }
  if (status >= 400) {
    return 'client-error';
  }
  return 'invalid-response';
}

/**
 * 解析响应中的压缩块
 *
 * @param payload 响应体文本
 * @returns 摘要与签名；无法解析返回 null
 */
export function parseCompactionResponse(
  payload: string,
): { summary: string; signature?: string } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const content = (parsed as { content?: unknown }).content;
  if (!Array.isArray(content)) {
    return null;
  }
  for (const block of content) {
    if (!block || typeof block !== 'object') {
      continue;
    }
    const record = block as {
      type?: unknown;
      content?: unknown;
      summary?: unknown;
      text?: unknown;
      signature?: unknown;
      encrypted_content?: unknown;
    };
    if (record.type !== 'compaction') {
      continue;
    }
    const summary =
      typeof record.content === 'string'
        ? record.content
        : typeof record.summary === 'string'
          ? record.summary
          : typeof record.text === 'string'
            ? record.text
            : '';
    if (!summary) {
      continue;
    }
    const signature =
      typeof record.signature === 'string' && record.signature
        ? record.signature
        : typeof record.encrypted_content === 'string' && record.encrypted_content
          ? record.encrypted_content
          : undefined;
    return {
      summary,
      ...(signature ? { signature } : {}),
    };
  }
  return null;
}

/** 解析压缩响应中的用量（缺失时返回 undefined） */
function parseCompactionUsage(
  payload: string,
): { inputTokens?: number; outputTokens?: number } | undefined {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!parsed || typeof parsed !== 'object') {
      return undefined;
    }
    const usage = (parsed as { usage?: unknown }).usage;
    if (!usage || typeof usage !== 'object') {
      return undefined;
    }
    const record = usage as { input_tokens?: unknown; output_tokens?: unknown };
    const inputTokens = typeof record.input_tokens === 'number' ? record.input_tokens : undefined;
    const outputTokens = typeof record.output_tokens === 'number' ? record.output_tokens : undefined;
    return inputTokens === undefined && outputTokens === undefined
      ? undefined
      : { ...(inputTokens === undefined ? {} : { inputTokens }), ...(outputTokens === undefined ? {} : { outputTokens }) };
  } catch {
    return undefined;
  }
}

/**
 * 执行原生压缩请求（带退避重试）
 *
 * @param options 客户端选项
 * @param request 压缩请求
 * @returns 执行结论
 */
export async function executeAnthropicCompaction(
  options: AnthropicCompactionClientOptions,
  request: AnthropicCompactionRequest,
): Promise<AnthropicCompactionResult> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 2);
  const timeoutMs = options.timeoutMs ?? 300_000;
  const backoffMs = options.backoffMs ?? 500;
  const fetchImpl = options.fetchImpl ?? defaultFetchImpl;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let lastFailure: CompactionFailureKind = 'network-error';
  let lastStatus = 0;
  let lastMessage = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) {
      throw new Error('原生压缩已取消');
    }
    const controller = new AbortController();
    const onAbort = (): void => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(request.url, {
        method: 'POST',
        headers: options.idempotencyKey
          ? { ...request.headers, 'idempotency-key': options.idempotencyKey }
          : request.headers,
        body: request.body,
        signal: controller.signal,
      });
      lastStatus = response.status;
      const payload = await response.text();
      if (response.status < 200 || response.status >= 300) {
        lastFailure = classifyCompactionFailure(response.status);
        lastMessage = payload.slice(0, 200);
        if (lastFailure === 'client-error') {
          return {
            ok: false,
            failure: lastFailure,
            status: lastStatus,
            attempts: attempt,
            message: lastMessage,
          };
        }
        // info 429 / 5xx：可按退避重试
        if (attempt < maxAttempts) {
          await sleep(backoffMs * attempt);
          continue;
        }
        break;
      }
      const compaction = parseCompactionResponse(payload);
      if (!compaction) {
        lastFailure = 'invalid-response';
        lastMessage = '响应中未找到压缩块';
        if (attempt < maxAttempts) {
          await sleep(backoffMs * attempt);
          continue;
        }
        break;
      }
      return {
        ok: true,
        summary: compaction.summary,
        ...(compaction.signature ? { signature: compaction.signature } : {}),
        ...(parseCompactionUsage(payload)
          ? { usage: parseCompactionUsage(payload) as { inputTokens?: number; outputTokens?: number } }
          : {}),
        status: lastStatus,
        attempts: attempt,
        message: '原生压缩成功',
      };
    } catch (error) {
      if (options.signal?.aborted) {
        throw error instanceof Error ? error : new Error('原生压缩已取消');
      }
      lastFailure = 'network-error';
      lastMessage = error instanceof Error ? error.message : String(error);
      if (attempt < maxAttempts) {
        await sleep(backoffMs * attempt);
        continue;
      }
    } finally {
      options.signal?.removeEventListener('abort', onAbort);
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    failure: lastFailure,
    status: lastStatus,
    attempts: maxAttempts,
    message: lastMessage || '原生压缩失败',
  };
}
