/**
 * Responses 原生压缩请求与结果解析
 *
 * 口径：
 * - 仅专用压缩请求追加 compaction_trigger，普通对话请求保持逐字节不变；
 * - 压缩项必须恰好 1 个且带可回放签名（encrypted_content 兜底）；
 * - 保留预算与 usage 回传调用方，失败归类复用统一失败码。
 */
import { customFetch } from '../../../observability/customFetch';
import type { CompactionFailureKind, CompactionFetchImpl } from './anthropicCompactionClientCore';
import {
  parseCompactionOutputItems,
  validateCompactionItems,
  type CompactionOutputItem,
} from './responsesCompactionParseCore';
import { buildCompactionTriggerItem } from './responsesCompactionRequestCore';
import { mergeCompactionHeaders } from './compactionHeaderMergeCore';

/** Responses 压缩请求入参 */
export interface ResponsesCompactionRequestInput {
  /** 端点根地址（含 /v1 等前缀） */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型 id */
  model: string;
  /** 历史输入项（Responses input 形状） */
  input: readonly unknown[];
  /** 系统指令 */
  instructions?: string;
  /** 工具定义 */
  tools?: readonly unknown[];
  /** 保留最近 token 预算 */
  keepRecentTokens?: number;
  /** 自定义请求头 */
  headers?: Record<string, string>;
}

/** Responses 压缩结果 */
export interface ResponsesCompactionResult {
  /** 是否成功 */
  ok: boolean;
  /** 摘要文本 */
  summary?: string;
  /** 可回放签名（encrypted_content） */
  signature?: string;
  /** 保留集 token 数 */
  keptTokens?: number;
  /** 用量 */
  usage?: { inputTokens?: number; outputTokens?: number };
  /** 失败归类 */
  failure?: CompactionFailureKind;
}

/** 执行选项 */
export interface ResponsesCompactionExecuteOptions {
  /** 请求超时（毫秒） */
  timeoutMs?: number;
  /** 最大尝试次数 */
  maxAttempts?: number;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 请求实现（测试注入） */
  fetchImpl?: CompactionFetchImpl;
}

/** 缺省 fetch（统一网络观测） */
const defaultFetchImpl: CompactionFetchImpl = (url, init) => customFetch(url, init);

/** 拼接 Responses 端点 */
function buildResponsesUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/responses`;
}

/** 构造请求体（末项追加压缩触发） */
export function buildResponsesCompactionBody(
  input: ResponsesCompactionRequestInput,
): Record<string, unknown> {
  return {
    model: input.model,
    input: [...input.input, buildCompactionTriggerItem(input.keepRecentTokens)],
    ...(input.instructions ? { instructions: input.instructions } : {}),
    ...(input.tools && input.tools.length > 0 ? { tools: input.tools } : {}),
  };
}

/** 从 JSON 响应提取压缩项与用量 */
function readJsonCompaction(
  payload: unknown,
): { items: CompactionOutputItem[]; usage?: { inputTokens?: number; outputTokens?: number } } {
  if (!payload || typeof payload !== 'object') {
    return { items: [] };
  }
  const record = payload as {
    output?: unknown;
    usage?: { input_tokens?: unknown; output_tokens?: unknown };
  };
  const events: Record<string, unknown>[] = [];
  if (Array.isArray(record.output)) {
    for (const item of record.output) {
      if (item && typeof item === 'object') {
        events.push({ type: 'compaction', ...(item as Record<string, unknown>) });
      }
    }
  }
  const parsed = parseCompactionOutputItems(events);
  const usage =
    typeof record.usage?.input_tokens === 'number' || typeof record.usage?.output_tokens === 'number'
      ? {
          ...(typeof record.usage.input_tokens === 'number'
            ? { inputTokens: record.usage.input_tokens }
            : {}),
          ...(typeof record.usage.output_tokens === 'number'
            ? { outputTokens: record.usage.output_tokens }
            : {}),
        }
      : undefined;
  return { items: parsed.items, ...(usage ? { usage } : {}) };
}

/** 从 SSE 文本提取压缩项与用量 */
function readSseCompaction(payload: string): {
  items: CompactionOutputItem[];
  usage?: { inputTokens?: number; outputTokens?: number };
} {
  const events: Record<string, unknown>[] = [];
  let usage: { inputTokens?: number; outputTokens?: number } | undefined;
  for (const line of payload.split(/\r?\n/)) {
    if (!line.startsWith('data:')) {
      continue;
    }
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') {
      continue;
    }
    try {
      const event: unknown = JSON.parse(data);
      if (!event || typeof event !== 'object') {
        continue;
      }
      events.push(event as Record<string, unknown>);
      const completed = event as {
        response?: { usage?: { input_tokens?: unknown; output_tokens?: unknown } };
      };
      const rawUsage = completed.response?.usage;
      if (rawUsage) {
        usage = {
          ...(typeof rawUsage.input_tokens === 'number'
            ? { inputTokens: rawUsage.input_tokens }
            : {}),
          ...(typeof rawUsage.output_tokens === 'number'
            ? { outputTokens: rawUsage.output_tokens }
            : {}),
        };
      }
    } catch {
      // info 非 JSON 数据行忽略，不破坏整条流解析
    }
  }
  return { items: parseCompactionOutputItems(events).items, ...(usage ? { usage } : {}) };
}

/**
 * 执行 Responses 原生压缩请求
 *
 * @param input 请求入参
 * @param options 执行选项
 * @returns 压缩结果（失败携带归类，不抛出网络异常）
 */
export async function executeResponsesCompaction(
  input: ResponsesCompactionRequestInput,
  options: ResponsesCompactionExecuteOptions = {},
): Promise<ResponsesCompactionResult> {
  const fetchImpl = options.fetchImpl ?? defaultFetchImpl;
  const body = buildResponsesCompactionBody(input);
  const maxAttempts = options.maxAttempts ?? 2;
  let lastFailure: CompactionFailureKind = 'network-error';
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) {
      return { ok: false, failure: 'network-error' };
    }
    // info 运行时不支持 timeout/any 时退化为仅外部信号（测试环境兼容）
    const timeout =
      typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(options.timeoutMs ?? 120_000)
        : undefined;
    const signal =
      options.signal && timeout
        ? AbortSignal.any([options.signal, timeout])
        : (options.signal ?? timeout);
    try {
      const response = await fetchImpl(buildResponsesUrl(input.baseUrl), {
        method: 'POST',
        headers: mergeCompactionHeaders(
          {
            'content-type': 'application/json',
            authorization: `Bearer ${input.apiKey}`,
          },
          input.headers,
        ),
        body: JSON.stringify(body),
        signal,
      });
      if (response.status < 200 || response.status >= 300) {
        lastFailure =
          response.status === 429
            ? 'rate-limited'
            : response.status >= 500
              ? 'server-error'
              : 'client-error';
        if (response.status < 500 && response.status !== 429) {
          return { ok: false, failure: lastFailure };
        }
        continue;
      }
      const text = await response.text();
      const parsed = text.includes('data:') ? readSseCompaction(text) : readJsonCompaction(safeJson(text));
      const validation = validateCompactionItems(parsed.items, input.keepRecentTokens, true);
      const item = validation.item;
      const summary = item?.summary;
      if (!validation.ok || !item || !summary) {
        lastFailure = 'invalid-response';
        continue;
      }
      return {
        ok: true,
        summary,
        ...(item.signature ? { signature: item.signature } : {}),
        ...(typeof item.keptTokens === 'number' ? { keptTokens: item.keptTokens } : {}),
        ...(parsed.usage ? { usage: parsed.usage } : {}),
      };
    } catch {
      lastFailure = 'network-error';
    }
  }
  return { ok: false, failure: lastFailure };
}

/** 安全 JSON 解析（失败返回 null） */
function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
