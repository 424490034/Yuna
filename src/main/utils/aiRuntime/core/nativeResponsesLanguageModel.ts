import type {
  JSONObject,
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
  SharedV3Headers,
} from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';
import { buildResponsesBody } from './nativeResponsesRequestBody';
import { parseResponsesSseStream } from './nativeResponsesSseParser';
import { aiLogger } from '../../logger';
import type { NativeModelTraceContext } from './nativeLanguageModel';
import { buildModelHttpError, fetchWithTransportRetry, resolveFetchFn } from './nativeLanguageModel';

export interface OpenAIResponsesLanguageModelConfig {
  // info 模型 ID
  modelId: string;
  // info OpenAI API Key
  apiKey: string;
  // info OpenAI API baseUrl
  baseUrl: string;
  // info 自定义请求头
  headers?: Record<string, string>;
  // info provider 标识
  provider: string;
  // info 可选 trace 上下文 — 启用时为每个 HTTP 请求生成 http.request span
  // info 仅在 trace 偏好启用（isTracePreferenceEnabled() === true）时生效
  // info 偏好关闭时回退到原生 fetch，零 trace 开销
  traceContext?: NativeModelTraceContext;
  // info Provider 级 HTTP(S) 代理（专项 F）：存在时请求走专用代理 session，空走默认 fetch 链
  proxyUrl?: string;
  // info 代理绕过规则（proxyUrl 存在时生效：命中规则的目标直连不走代理）
  proxyNoProxy?: string[];
}

interface ResponsesUsage {
  // info 输入 token 数
  input_tokens?: number;
  // info 输出 token 数
  output_tokens?: number;
  // info 总 token 数
  total_tokens?: number;
  // info 输出 token 细节
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
}

interface ResponsesOutputContentItem {
  // info content item 类型
  type?: string;
  // info 文本内容
  text?: string;
}

interface ResponsesOutputItem {
  // info output item 类型
  type?: string;
  // info output item ID
  id?: string;
  // info function call ID
  call_id?: string;
  // info function name
  name?: string;
  // info function arguments
  arguments?: string;
  // info message content
  content?: ResponsesOutputContentItem[];
}

interface ResponsesGenerateData {
  // info response ID
  id?: string;
  // info response model
  model?: string;
  // info response status
  status?: string;
  // info 顶层输出文本
  output_text?: string;
  // info response usage
  usage?: ResponsesUsage;
  // info response output 列表
  output?: ResponsesOutputItem[];
  // info response error
  error?: {
    message?: string;
    code?: string;
  };
}

// info 将异步迭代器转为 ReadableStream
function asyncIterableToStream(
  iterable: AsyncIterable<LanguageModelV3StreamPart>,
): ReadableStream<LanguageModelV3StreamPart> {
  const iterator = iterable[Symbol.asyncIterator]();

  return new ReadableStream<LanguageModelV3StreamPart>({
    async pull(controller) {
      try {
        const { done, value } = await iterator.next();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

// info 根据 Responses 状态映射 finish reason
function mapFinishReason(status: string | undefined): LanguageModelV3FinishReason {
  switch (status) {
    case 'completed':
      return { unified: 'stop', raw: status };
    case 'incomplete':
      return { unified: 'length', raw: status };
    case 'failed':
      return { unified: 'error', raw: status };
    default:
      return { unified: 'other', raw: status };
  }
}

// info 将 Responses usage 转为 AI SDK V3 usage
function buildUsage(usage?: ResponsesUsage): LanguageModelV3Usage {
  return {
    inputTokens: {
      total: usage?.input_tokens,
      noCache: usage?.input_tokens,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: usage?.output_tokens,
      text: usage?.output_tokens,
      reasoning: usage?.output_tokens_details?.reasoning_tokens,
    },
    raw: usage as unknown as JSONObject,
  };
}

function buildRequestHeaders(
  config: OpenAIResponsesLanguageModelConfig,
  isStream: boolean,
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: isStream ? 'text/event-stream' : 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
    ...config.headers,
  };
}

// info 从 Responses message content 中提取文本
function readOutputText(item: ResponsesOutputItem): string {
  if (!Array.isArray(item.content)) {
    return '';
  }

  return item.content
    .filter((content) => content.type === 'output_text' && content.text)
    .map((content) => content.text ?? '')
    .join('\n');
}

// info 将 Responses 非流响应转为 AI SDK V3 结果
function parseNonStreamingResponse(data: ResponsesGenerateData): {
  content: Array<LanguageModelV3Content>;
  finishReason: LanguageModelV3FinishReason;
  usage: LanguageModelV3Usage;
} {
  const content: Array<LanguageModelV3Content> = [];

  if (data.output_text) {
    content.push({
      type: 'text',
      text: data.output_text,
    });
  }

  for (const item of data.output ?? []) {
    if (item.type === 'message') {
      const text = readOutputText(item);
      if (text && text !== data.output_text) {
        content.push({
          type: 'text',
          text,
        });
      }
      continue;
    }

    if (item.type === 'function_call') {
      const toolCallId = String(item.call_id ?? item.id ?? '');
      content.push({
        type: 'tool-call',
        toolCallId,
        toolName: String(item.name ?? ''),
        input: item.arguments ?? '{}',
      });
    }
  }

  return {
    content,
    finishReason: mapFinishReason(data.status),
    usage: buildUsage(data.usage),
  };
}

// info 创建 OpenAI Responses API LanguageModelV3
export function createOpenAIResponsesLanguageModel(
  config: OpenAIResponsesLanguageModelConfig,
): LanguageModelV3 {
  const cleanBaseUrl = config.baseUrl.replace(/\/+$/, '');
  const responsesUrl = `${cleanBaseUrl}/responses`;

  // info 解析 fetch 实现 — 当 traceContext 存在时包装为 traced fetch
  // info 偏好关闭时回退到原生 fetch，避免任何 trace 开销
  // info 偏好启用且 traceContext 存在时，每个 HTTP 请求生成 http.request span
  const fetchFn: FetchFunction = resolveFetchFn(
    config.traceContext,
    config.proxyUrl,
    config.proxyNoProxy,
  );

  return {
    specificationVersion: 'v3',
    provider: config.provider,
    modelId: config.modelId,
    supportedUrls: {},

    async doGenerate(options: LanguageModelV3CallOptions) {
      const body = buildResponsesBody(config.modelId, options, false, config.provider);

      aiLogger.info(
        `[ResponsesModel/${config.provider}] doGenerate url=${responsesUrl}, bodyKeys=[${Object.keys(body).join(', ')}]`,
      );

      // info 建连阶段带传输重试（429/5xx/网络异常指数退避；流开始后不重试）
      const response = await fetchWithTransportRetry(
        `ResponsesModel/${config.provider}`,
        responsesUrl,
        {
          method: 'POST',
          headers: buildRequestHeaders(config, false),
          body: JSON.stringify(body),
          signal: options.abortSignal,
        },
        fetchFn,
      );

      const responseHeaders: SharedV3Headers = Object.fromEntries(
        response.headers.entries(),
      );

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        aiLogger.error(
          `[ResponsesModel/${config.provider}] doGenerate failed: status=${response.status}, body=${errorBody.substring(0, 500)}`,
        );
        // info P0-A: 抛错让外层 retryAsync + Key 轮转接管
        // info 此前吞错返回空结果，导致 429/5xx/401 重试完全失效且失败 Key 被误标健康
        throw buildModelHttpError('ResponsesModel', config, 'doGenerate', response, errorBody);
      }

      const data = (await response.json()) as ResponsesGenerateData;
      const parsed = parseNonStreamingResponse(data);

      return {
        ...parsed,
        warnings: [],
        request: { body },
        response: {
          id: data.id,
          modelId: data.model,
          headers: responseHeaders,
          body: data,
        },
      };
    },

    async doStream(options: LanguageModelV3CallOptions) {
      const body = buildResponsesBody(config.modelId, options, true, config.provider);

      aiLogger.info(
        `[ResponsesModel/${config.provider}] doStream url=${responsesUrl}, bodyKeys=[${Object.keys(body).join(', ')}]`,
      );

      if (Array.isArray(body.tools) && body.tools.length > 0) {
        aiLogger.info(
          `[ResponsesModel/${config.provider}] tools=${JSON.stringify(body.tools)}`,
        );
      }

      // info 建连阶段带传输重试（429/5xx/网络异常指数退避；流开始后不重试）
      const response = await fetchWithTransportRetry(
        `ResponsesModel/${config.provider}`,
        responsesUrl,
        {
          method: 'POST',
          headers: buildRequestHeaders(config, true),
          body: JSON.stringify(body),
          signal: options.abortSignal,
        },
        fetchFn,
      );

      const responseHeaders: SharedV3Headers = Object.fromEntries(
        response.headers.entries(),
      );

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        aiLogger.error(
          `[ResponsesModel/${config.provider}] doStream failed: status=${response.status}, body=${errorBody.substring(0, 500)}`,
        );
        // info P0-A: 抛错让外层 retryAsync + Key 轮转接管
        // info 此前直接解析错误响应（SSE 空流），错误被静默吞掉导致流式重试完全失效
        throw buildModelHttpError('ResponsesModel', config, 'doStream', response, errorBody);
      }

      return {
        stream: asyncIterableToStream(parseResponsesSseStream(response)),
        request: { body },
        response: {
          headers: responseHeaders,
        },
      };
    },
  };
}
