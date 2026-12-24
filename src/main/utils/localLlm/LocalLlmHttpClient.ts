/**
 * 本地 LLM 引擎 HTTP/JSON 客户端。
 *
 * 仅访问 127.0.0.1，鉴权头由契约纯函数生成；普通响应解析 LocalLlmResult 信封并调用共享校验函数，
 * 流式对话原样透传 SSE 字节并返回可消费流与取消方法。错误信息只包含稳定故障码与安全诊断细节，
 * 不包含令牌。
 */

import { fetch as undiciFetch } from 'undici';
import {
  LOCAL_LLM_AUTH_HEADER_NAME,
  LOCAL_LLM_ENDPOINTS,
  buildLocalLlmAuthorizationHeader,
  buildLocalLlmBaseUrl,
  buildLocalLlmUnloadEndpoint,
  createLocalLlmFault,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmChatCompletion,
  type LocalLlmChatRequest,
  type LocalLlmDiagnosticDetail,
  type LocalLlmEstimateResponse,
  type LocalLlmFault,
  type LocalLlmFaultCode,
  type LocalLlmHealthResponse,
  type LocalLlmInstancesResponse,
  type LocalLlmLoadRequest,
  type LocalLlmLoadResponse,
  type LocalLlmModelsResponse,
  type LocalLlmResult,
  type LocalLlmScanRequest,
  type LocalLlmUnloadRequest,
  type LocalLlmUnloadResponse,
} from '../../../shared/localLlm/contracts';
import {
  validateLocalLlmCapabilitiesResult,
  validateLocalLlmChatCompletionResult,
  validateLocalLlmChatRequest,
  validateLocalLlmErrorEnvelope,
  validateLocalLlmEstimateResult,
  validateLocalLlmHealthResult,
  validateLocalLlmInstancesResult,
  validateLocalLlmLoadRequest,
  validateLocalLlmLoadResult,
  validateLocalLlmModelsResult,
  validateLocalLlmScanRequest,
  validateLocalLlmScanResult,
  validateLocalLlmUnloadRequest,
  validateLocalLlmUnloadResult,
} from '../../../shared/localLlm/validation';

// 单次普通 HTTP 请求的默认超时（毫秒）
export const LOCAL_LLM_HTTP_DEFAULT_TIMEOUT_MS = 30000;

// 最小 fetch 类型，便于单测注入
export type LocalLlmFetch = (input: string, init?: RequestInit) => Promise<Response>;

// HTTP 客户端构造参数
export interface LocalLlmHttpClientOptions {
  // 引擎监听的回环端口
  port: number;
  // 引擎鉴权令牌，只用于请求头
  token: string;
  // 自定义 fetch 实现
  fetchImpl?: LocalLlmFetch;
  // 默认超时（毫秒）
  defaultTimeoutMs?: number;
}

// 单次请求的取消与超时选项
export interface LocalLlmRequestOptions {
  // 调用方取消信号
  signal?: AbortSignal;
  // 本次请求超时（毫秒）
  timeoutMs?: number;
}

// 模型重新扫描的调用参数
export interface LocalLlmScanCallOptions extends LocalLlmRequestOptions {
  // 扫描请求体
  request?: LocalLlmScanRequest;
}

// 卸载实例的调用参数
export interface LocalLlmUnloadCallOptions extends LocalLlmRequestOptions {
  // 要卸载的实例 ID
  instanceId: string;
  // 卸载请求体
  request?: LocalLlmUnloadRequest;
}

// 流式对话句柄：SSE 字节原样透传，调用方可读取或取消
export interface LocalLlmChatStreamHandle {
  // 原始 HTTP 响应，便于读取状态码与响应头
  readonly response: Response;
  // SSE 字节流
  readonly stream: ReadableStream<Uint8Array>;
  // 取消底层请求与连接
  cancel(reason?: string): Promise<void>;
}

// 主进程网关使用的连接信息，只允许在内存中传递
export interface LocalLlmGatewayConnectionInfo {
  // 引擎 HTTP 基址
  readonly baseUrl: string;
  // 本次启动的鉴权令牌
  readonly token: string;
}

// 单次请求的内部控制信号
interface LocalLlmRequestControl {
  // 传给 fetch 的组合信号
  signal: AbortSignal;
  // 是否因超时被中止
  timedOut: () => boolean;
  // 是否由调用方取消
  callerAborted: () => boolean;
  // 主动中止请求
  abort: () => void;
  // 只清除超时计时器，保留调用方取消监听
  clearTimer: () => void;
  // 清除计时器与事件监听
  dispose: () => void;
}

// 内部 JSON 请求参数
interface LocalLlmJsonRequestInput<T> {
  // HTTP 方法
  method: 'GET' | 'POST';
  // 端点路径
  path: string;
  // JSON 请求体；未提供时不发送
  body?: unknown;
  // 取消与超时选项
  options: LocalLlmRequestOptions;
  // 响应信封校验函数
  validate: (payload: unknown) => LocalLlmResult<T>;
  // 调用方取消时使用的故障码
  abortCode?: LocalLlmFaultCode;
}

// 构造统一失败结果
function failure<T>(code: LocalLlmFaultCode, detail?: LocalLlmDiagnosticDetail): LocalLlmResult<T> {
  return { ok: false, fault: createLocalLlmFault({ code, detail: detail ?? null }) };
}

// 尝试解析 JSON，失败返回 null
function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

// 本地 LLM 引擎 HTTP 客户端
export class LocalLlmHttpClient {
  // 引擎 HTTP 基址
  readonly baseUrl: string;
  // 默认超时（毫秒）
  readonly defaultTimeoutMs: number;
  // 鉴权请求头值，禁止写入日志
  private readonly authorizationHeader: string;
  // 本次启动的鉴权令牌，只供主进程网关在内存中使用
  private readonly token: string;
  // fetch 实现
  private readonly fetchImpl: LocalLlmFetch;

  // 校验端口与令牌并保存请求依赖
  constructor(options: LocalLlmHttpClientOptions) {
    this.baseUrl = buildLocalLlmBaseUrl(options.port);
    this.authorizationHeader = buildLocalLlmAuthorizationHeader(options.token);
    this.token = options.token;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? LOCAL_LLM_HTTP_DEFAULT_TIMEOUT_MS;
    this.fetchImpl =
      options.fetchImpl ??
      ((input, init) => (undiciFetch as unknown as LocalLlmFetch)(input, init));
  }

  // 读取主进程网关所需的连接信息；禁止把结果写入配置、日志或渲染层
  getGatewayConnection(): LocalLlmGatewayConnectionInfo {
    return { baseUrl: this.baseUrl, token: this.token };
  }

  // 健康检查
  async health(options: LocalLlmRequestOptions = {}): Promise<LocalLlmResult<LocalLlmHealthResponse>> {
    return this.requestJson({
      method: 'GET',
      path: LOCAL_LLM_ENDPOINTS.health,
      options,
      validate: validateLocalLlmHealthResult,
    });
  }

  // 能力查询
  async capabilities(
    options: LocalLlmRequestOptions = {},
  ): Promise<LocalLlmResult<LocalLlmCapabilitiesResponse>> {
    return this.requestJson({
      method: 'GET',
      path: LOCAL_LLM_ENDPOINTS.capabilities,
      options,
      validate: validateLocalLlmCapabilitiesResult,
    });
  }

  // 模型列表查询
  async models(
    options: LocalLlmRequestOptions = {},
  ): Promise<LocalLlmResult<LocalLlmModelsResponse>> {
    return this.requestJson({
      method: 'GET',
      path: LOCAL_LLM_ENDPOINTS.models,
      options,
      validate: validateLocalLlmModelsResult,
    });
  }

  // 重新扫描模型目录
  async scan(input: LocalLlmScanCallOptions = {}): Promise<LocalLlmResult<LocalLlmModelsResponse>> {
    const validated = validateLocalLlmScanRequest(input.request ?? {});
    if (!validated.ok) {
      return validated;
    }
    return this.requestJson({
      method: 'POST',
      path: LOCAL_LLM_ENDPOINTS.modelsScan,
      body: validated.value,
      options: { signal: input.signal, timeoutMs: input.timeoutMs },
      validate: validateLocalLlmScanResult,
    });
  }

  // 拉取实例列表，供快照使用
  async instances(
    options: LocalLlmRequestOptions = {},
  ): Promise<LocalLlmResult<LocalLlmInstancesResponse>> {
    return this.requestJson({
      method: 'GET',
      path: LOCAL_LLM_ENDPOINTS.instances,
      options,
      validate: validateLocalLlmInstancesResult,
    });
  }

  // 创建或复用模型实例
  async load(
    request: LocalLlmLoadRequest,
    options: LocalLlmRequestOptions = {},
  ): Promise<LocalLlmResult<LocalLlmLoadResponse>> {
    const validated = validateLocalLlmLoadRequest(request);
    if (!validated.ok) {
      return validated;
    }
    return this.requestJson({
      method: 'POST',
      path: LOCAL_LLM_ENDPOINTS.instancesLoad,
      body: validated.value,
      options,
      validate: validateLocalLlmLoadResult,
    });
  }

  // 按加载预设估算显存/内存占用，不创建实例
  async estimate(
    request: LocalLlmLoadRequest,
    options: LocalLlmRequestOptions = {},
  ): Promise<LocalLlmResult<LocalLlmEstimateResponse>> {
    const validated = validateLocalLlmLoadRequest(request);
    if (!validated.ok) {
      return validated;
    }
    return this.requestJson({
      method: 'POST',
      path: LOCAL_LLM_ENDPOINTS.modelsEstimate,
      body: validated.value,
      options,
      validate: validateLocalLlmEstimateResult,
    });
  }

  // 卸载指定实例
  async unload(input: LocalLlmUnloadCallOptions): Promise<LocalLlmResult<LocalLlmUnloadResponse>> {
    const validated = validateLocalLlmUnloadRequest(input.request ?? {});
    if (!validated.ok) {
      return validated;
    }
    let path: string;
    try {
      path = buildLocalLlmUnloadEndpoint(input.instanceId);
    } catch {
      return failure('engine_request_invalid', { reason: 'invalid_instance_id' });
    }
    return this.requestJson({
      method: 'POST',
      path,
      body: validated.value,
      options: { signal: input.signal, timeoutMs: input.timeoutMs },
      validate: validateLocalLlmUnloadResult,
    });
  }

  // 非流式对话补全
  async chatCompletions(
    request: LocalLlmChatRequest,
    options: LocalLlmRequestOptions = {},
  ): Promise<LocalLlmResult<LocalLlmChatCompletion>> {
    const validated = validateLocalLlmChatRequest(request);
    if (!validated.ok) {
      return validated;
    }
    return this.requestJson({
      method: 'POST',
      path: LOCAL_LLM_ENDPOINTS.chatCompletions,
      body: validated.value,
      options,
      validate: validateLocalLlmChatCompletionResult,
      abortCode: 'chat_cancelled',
    });
  }

  // 流式对话补全：校验通过后返回透传 SSE 的流句柄
  async chatCompletionsStream(
    request: LocalLlmChatRequest,
    options: LocalLlmRequestOptions = {},
  ): Promise<LocalLlmResult<LocalLlmChatStreamHandle>> {
    const validated = validateLocalLlmChatRequest({ ...request, stream: true });
    if (!validated.ok) {
      return validated;
    }
    const control = this.createRequestControl(options);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${LOCAL_LLM_ENDPOINTS.chatCompletions}`, {
        method: 'POST',
        headers: this.buildHeaders(true, 'text/event-stream'),
        body: JSON.stringify(validated.value),
        signal: control.signal,
      });
      control.clearTimer();
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (!response.ok) {
        const text = await response.text();
        control.dispose();
        return { ok: false, fault: this.parseFailureFault(response.status, text) };
      }
      if (contentType.includes('application/json')) {
        const text = await response.text();
        control.dispose();
        const payload = tryParseJson(text);
        if (payload !== null) {
          const envelope = validateLocalLlmErrorEnvelope(payload);
          if (envelope.ok) {
            return { ok: false, fault: envelope.value };
          }
        }
        return failure('engine_protocol_error', { reason: 'non_sse_response' });
      }
      const body = response.body;
      if (body === null) {
        control.dispose();
        return failure('engine_protocol_error', { reason: 'empty_stream' });
      }
      const reader = body.getReader();
      const stream = new ReadableStream<Uint8Array>({
        pull: async (streamController) => {
          try {
            const chunk = await reader.read();
            if (chunk.done) {
              control.dispose();
              streamController.close();
              return;
            }
            streamController.enqueue(chunk.value);
          } catch (error) {
            control.dispose();
            streamController.error(
              error instanceof Error ? error : new Error('local llm stream failed'),
            );
          }
        },
        cancel: async (reason) => {
          control.dispose();
          control.abort();
          await reader.cancel(reason).catch(() => undefined);
        },
      });
      let cancelled = false;
      const handle: LocalLlmChatStreamHandle = {
        response,
        stream,
        cancel: async (reason?: string) => {
          if (cancelled) {
            return;
          }
          cancelled = true;
          control.dispose();
          control.abort();
          await reader.cancel(reason).catch(() => undefined);
        },
      };
      return { ok: true, value: handle };
    } catch {
      control.dispose();
      return { ok: false, fault: this.faultForRequestError(control, 'chat_cancelled') };
    }
  }

  // 发送普通 JSON 请求并按统一信封解析
  private async requestJson<T>(
    input: LocalLlmJsonRequestInput<T>,
  ): Promise<LocalLlmResult<T>> {
    const control = this.createRequestControl(input.options);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${input.path}`, {
        method: input.method,
        headers: this.buildHeaders(input.body !== undefined, 'application/json'),
        body: input.body === undefined ? undefined : JSON.stringify(input.body),
        signal: control.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        return { ok: false, fault: this.parseFailureFault(response.status, text) };
      }
      const payload = tryParseJson(text);
      if (payload === null) {
        return failure('engine_protocol_error', { reason: 'invalid_json' });
      }
      return input.validate(payload);
    } catch {
      return { ok: false, fault: this.faultForRequestError(control, input.abortCode) };
    } finally {
      control.dispose();
    }
  }

  // 组装请求头；鉴权头只在内存中使用
  private buildHeaders(hasBody: boolean, accept: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: accept,
      [LOCAL_LLM_AUTH_HEADER_NAME]: this.authorizationHeader,
    };
    if (hasBody) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  }

  // 把非 2xx 响应转换为稳定故障：优先采用合法错误信封
  private parseFailureFault(status: number, text: string): LocalLlmFault {
    const payload = tryParseJson(text);
    if (payload !== null) {
      const envelope = validateLocalLlmErrorEnvelope(payload);
      if (envelope.ok) {
        return envelope.value;
      }
    }
    if (status === 401 || status === 403) {
      return createLocalLlmFault({ code: 'engine_auth_failed', detail: { status } });
    }
    return createLocalLlmFault({ code: 'engine_request_failed', detail: { status } });
  }

  // 把 fetch 异常归类为超时、调用方取消或网络错误
  private faultForRequestError(
    control: LocalLlmRequestControl,
    abortCode: LocalLlmFaultCode | undefined,
  ): LocalLlmFault {
    if (control.timedOut()) {
      return createLocalLlmFault({ code: 'engine_timeout', detail: { reason: 'response_timeout' } });
    }
    if (control.callerAborted()) {
      return createLocalLlmFault({
        code: abortCode ?? 'engine_unavailable',
        detail: { reason: 'aborted' },
      });
    }
    return createLocalLlmFault({ code: 'engine_request_failed', detail: { reason: 'network_error' } });
  }

  // 创建组合超时与外部取消的请求控制
  private createRequestControl(options: LocalLlmRequestOptions): LocalLlmRequestControl {
    const controller = new AbortController();
    let timedOut = false;
    const external = options.signal;
    const onExternalAbort = (): void => {
      controller.abort();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, options.timeoutMs ?? this.defaultTimeoutMs);
    if (external) {
      if (external.aborted) {
        controller.abort();
      } else {
        external.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    return {
      signal: controller.signal,
      timedOut: () => timedOut,
      callerAborted: () => external?.aborted === true,
      abort: () => controller.abort(),
      clearTimer: () => clearTimeout(timer),
      dispose: () => {
        clearTimeout(timer);
        external?.removeEventListener('abort', onExternalAbort);
      },
    };
  }
}
