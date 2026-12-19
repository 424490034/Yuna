/**
 * Claude 族官方 token 计数端点接入
 *
 * 官方端点按需调用（预算临界 / 发送前预检 / 抽样校验），
 * 调用前剔除端点不支持的块，并具备限流与超时保护；
 * 任何失败都降级到本地近似层，不阻断会话链路。
 */
import {
  TokenDegradeReason,
  type TokenCountContext,
  type TokenCountOutcome,
  type TokenCounterBackend,
} from './tokenizerTypes';
import { countApproxTokensDetailed } from './localApproximationCore';
import {
  buildCountTokensRequest,
  createAbortableDelay,
  createRateLimiter,
  defaultFetchImpl,
  executeCountTokensRequest,
  type AnthropicCountContentBlock,
  type AnthropicCountMessage,
  type AnthropicFetchImpl,
  type CountTokensExecution,
  type CountTokensFailureKind,
} from './anthropicCountTokensRequest';

/** 服务端工具块的类型前缀 */
const SERVER_TOOL_TYPE_PREFIXES: readonly string[] = [
  'web_search',
  'web_fetch',
  'code_execution',
  'tool_search',
];

/** 429 退避重试配置 */
export interface CountTokensRetry429Options {
  /** 最大重试次数（不含首次请求） */
  maxRetries?: number;
  /** 退避基数（毫秒；第 n 次重试等待 基数 × 2^(n-1)） */
  baseDelayMs?: number;
}

/** 429 退避重试默认值（基数 500ms、上限 3 次） */
const DEFAULT_RETRY_429: Required<CountTokensRetry429Options> = {
  maxRetries: 3,
  baseDelayMs: 500,
};

/** 官方端点后端构造参数 */
export interface AnthropicCountTokensBackendOptions {
  /** 端点根地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 默认模型标识（上下文未给出时使用） */
  modelId?: string;
  /** 两次调用的最小间隔（毫秒） */
  minIntervalMs?: number;
  /** 单次请求超时（毫秒） */
  timeoutMs?: number;
  /** 请求实现（可注入替身，不触网） */
  fetchImpl?: AnthropicFetchImpl;
  /** 系统提示（与常规轮同口径） */
  system?: string;
  /** 工具定义（与常规轮同口径） */
  tools?: readonly unknown[];
  /** 429 退避重试配置（缺省用默认值） */
  retry429?: CountTokensRetry429Options;
}

/** 单次调用附加选项 */
export interface CountMessagesCallOptions {
  /** 外部中止信号（中止后停止重试并降级） */
  signal?: AbortSignal;
}

/** 官方端点后端（异步计数，含降级结论） */
export interface AnthropicCountTokensBackend extends Omit<TokenCounterBackend, 'count'> {
  /** 统计消息 token 数（失败自动降级到本地近似层） */
  countMessages(
    messages: readonly AnthropicCountMessage[],
    context: TokenCountContext,
    callOptions?: CountMessagesCallOptions,
  ): Promise<TokenCountOutcome>;
}

/** 取消息中的内容块（非数组形态时返回空数组） */
function toContentBlocks(content: AnthropicCountMessage['content']): readonly AnthropicCountContentBlock[] {
  if (typeof content === 'string') {
    return [];
  }
  const blocks: unknown = content;
  if (!Array.isArray(blocks)) {
    return [];
  }
  return blocks as readonly AnthropicCountContentBlock[];
}

/** 判定内容块是否不被官方计数端点支持 */
function isUnsupportedCountBlock(block: AnthropicCountContentBlock): boolean {
  const type = typeof block.type === 'string' ? block.type : '';
  if (!type) {
    return false;
  }
  if (type.includes('server_tool')) {
    return true;
  }
  if (type.includes('mcp')) {
    return true;
  }
  if (SERVER_TOOL_TYPE_PREFIXES.some((prefix) => type.startsWith(prefix))) {
    return true;
  }
  if ((type === 'image' || type === 'document') && block.source?.type === 'url') {
    return true;
  }
  return false;
}

/**
 * 剔除官方计数端点不支持的块
 *
 * 服务端工具块、MCP 连接器块、url 源的图片与文档块会被剔除；
 * 内容被剔空的消息整条剔除。
 */
export function filterCountableMessages(
  messages: readonly AnthropicCountMessage[],
): AnthropicCountMessage[] {
  const filtered: AnthropicCountMessage[] = [];
  for (const message of messages) {
    if (typeof message.content === 'string') {
      filtered.push(message);
      continue;
    }
    const kept = toContentBlocks(message.content).filter((block) => !isUnsupportedCountBlock(block));
    if (kept.length === 0) {
      continue;
    }
    filtered.push({ ...message, content: kept });
  }
  return filtered;
}

/** 安全序列化（异常时返回空串） */
function safeStringify(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined || value === null) {
    return '';
  }
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/**
 * 提取可计数的文本片段
 *
 * 供降级路径做本地近似计数：只取文本块与工具内容，二进制块不参与。
 */
export function extractCountableTexts(messages: readonly AnthropicCountMessage[]): string[] {
  const texts: string[] = [];
  for (const message of messages) {
    if (typeof message.content === 'string') {
      texts.push(message.content);
      continue;
    }
    for (const block of toContentBlocks(message.content)) {
      if (block.type === 'text' && typeof block.text === 'string') {
        texts.push(block.text);
        continue;
      }
      if (block.type === 'tool_use') {
        texts.push(safeStringify(block.input));
        continue;
      }
      if (block.type === 'tool_result') {
        texts.push(safeStringify(block.content));
        continue;
      }
    }
  }
  return texts;
}

/**
 * 降级到本地近似层
 *
 * 降级不抛异常：任何失败都给出可用的估算值与降级原因。
 */
function degradeToApproximation(
  messages: readonly AnthropicCountMessage[],
  reason: string,
): TokenCountOutcome {
  const approximation = countApproxTokensDetailed(extractCountableTexts(messages));
  return {
    tokens: approximation.tokens,
    level: 'local-approx',
    exact: false,
    source: 'bpe-lite',
    degradeReason: reason,
  };
}

/** 记录失败分类（只输出分类与重试次数，不输出凭据与请求体） */
function logCountTokensFailure(kind: CountTokensFailureKind, retryCount: number): void {
  const retryNote = retryCount > 0 ? `（429 退避重试 ${retryCount} 次后仍失败）` : '';
  console.debug(`[tokenizer] 官方 count_tokens 调用失败：${kind}${retryNote}`);
}

/**
 * 创建官方计数端点后端
 *
 * 限流闸在实例内共享；429 时在限流闸外层做指数退避重试（可被中止信号打断），
 * 重试耗尽才降级；超时与其他失败统一降级到本地近似层。
 */
export function createAnthropicCountTokensBackend(
  options: AnthropicCountTokensBackendOptions,
): AnthropicCountTokensBackend {
  const baseUrl = options.baseUrl ?? '';
  const apiKey = options.apiKey ?? '';
  const defaultModelId = options.modelId ?? '';
  const minIntervalMs = options.minIntervalMs ?? 1000;
  const timeoutMs = options.timeoutMs ?? 5000;
  const fetchImpl = options.fetchImpl ?? defaultFetchImpl;
  const retry429 = { ...DEFAULT_RETRY_429, ...options.retry429 };
  const acquireSlot = createRateLimiter(minIntervalMs);

  const backend: AnthropicCountTokensBackend = {
    id: 'anthropic-count-tokens',
    families: ['anthropic'],
    level: 'official-api',
    isAvailable(): boolean {
      return baseUrl.trim().length > 0 && apiKey.trim().length > 0;
    },
    async countMessages(messages, context, callOptions) {
      const signal = callOptions?.signal;
      if (!backend.isAvailable(context)) {
        return degradeToApproximation(messages, TokenDegradeReason.BackendUnavailable);
      }
      if (signal?.aborted) {
        return degradeToApproximation(messages, TokenDegradeReason.OfficialApiError);
      }
      const countable = filterCountableMessages(messages);
      if (countable.length === 0) {
        return degradeToApproximation(messages, TokenDegradeReason.OfficialApiError);
      }
      /** 单次尝试：固定间隔限流闸 + 请求执行（退避重试在其外层） */
      const attemptOnce = async (): Promise<CountTokensExecution> => {
        await acquireSlot();
        const request = buildCountTokensRequest({
          baseUrl,
          apiKey,
          model: context.modelId || defaultModelId,
          messages: countable,
          ...(options.system ? { system: options.system } : {}),
          ...(options.tools && options.tools.length > 0 ? { tools: options.tools } : {}),
        });
        return executeCountTokensRequest({
          request,
          fetchImpl,
          timeoutMs,
          ...(signal ? { signal } : {}),
        });
      };
      let execution = await attemptOnce();
      let retryCount = 0;
      while (execution.kind === 'rate-limited' && retryCount < retry429.maxRetries) {
        // info 指数退避（基数 × 2^(n-1)），等待期间或等待后被中止即停止重试
        const completed = await createAbortableDelay(
          retry429.baseDelayMs * 2 ** retryCount,
          signal,
        );
        if (!completed) {
          break;
        }
        retryCount += 1;
        execution = await attemptOnce();
      }
      if (execution.success) {
        return { tokens: execution.tokens, level: 'official-api', exact: true, source: 'anthropic-count-tokens' };
      }
      logCountTokensFailure(execution.kind, retryCount);
      const reason =
        execution.kind === 'timeout'
          ? TokenDegradeReason.OfficialApiTimeout
          : TokenDegradeReason.OfficialApiError;
      return degradeToApproximation(countable, reason);
    },
  };
  return backend;
}

export { buildCountTokensUrl } from './anthropicCountTokensRequest';
export type {
  AnthropicCountContentBlock,
  AnthropicCountMessage,
  AnthropicCountSource,
  AnthropicFetchImpl,
  AnthropicFetchInit,
  AnthropicFetchResponse,
  CountTokensFailureKind,
} from './anthropicCountTokensRequest';
