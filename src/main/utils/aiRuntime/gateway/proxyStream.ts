/**
 * Proxy Stream Service
 *
 * 将 API Gateway 请求通过系统轮次装配层路由到 AI 运行时。
 * 适配：不依赖旧域 Agent，直接复用 core 压缩/提示词组装/streamChat 管线。
 */

import { aiLogger } from '../../logger';
import { resolveRuntimeConfigForAccount } from '../core/resolveAIAssistantRuntimeConfig';
import { streamSystemTurn, type SystemTurnOptions } from './systemTurnCore';
import type { ModelMessage, ToolSet, ToolChoice, UIMessage, UIMessageChunk } from 'ai';
import { v4 as uuidv4 } from 'uuid';

import type {
  InputFormat,
  InputParamsMap,
  ISseFormatter,
  IStreamAdapter,
  OutputFormat,
} from './adapters';
import { MessageConverterFactory, StreamAdapterFactory } from './adapters';
import { buildStreamErrorFrame } from './errors';
import { resolveGatewayModelAddressCached } from './utils/modelAddressCache';
import {
  resolveProtocolAdapter,
  type GatewayProtocolAdapter,
} from '../../nodeServer/server/gateway/ProtocolAdapterRegistry';
// info P0-3: UIMessage → ModelMessage 正确结构转换（此前强转导致多轮历史被 sanitize 过滤）
import {
  uiMessagesToModelMessages,
  uiMessageToUserContent,
} from './utils/uiMessageConverter';
// info Gemini 原生回放轴：开启后保留 provider 元数据（思考签名 / 调用 id）供上游回放
import { shouldReplayGoogleNativeContent } from '../compat/googleRequestShapingCore';

// info gemini 哨兵后缀剥离（网关入口统一防线）
import { stripGeminiGatewayModelSuffix } from '../../../../shared/utils/apiGateway';
import { extractStepUsage, type AccumulatedUsage } from '../core/usageObserver';
import type { AIAssistantRuntimeConfig } from '../core/types';
import {
  LOCAL_LLM_PROVIDER_ID,
  parseLocalLlmModelAddress,
} from '../../../../shared/localLlm/contracts';
import { getActiveLocalLlmProviderAdapter } from '../../localLlm/LocalLlmProviderAdapterRegistry';
import {
  LocalLlmProviderError,
  createLocalLlmUnavailableError,
  type LocalLlmProviderConnection,
} from '../../localLlm/LocalLlmProviderAdapter';

const logger = aiLogger;

type StartupState = 'pending' | 'committed' | 'abandoned' | 'failed';

// info 上游首包响应超时（60s）：超时后拒绝 startup 并中止上游请求，避免 HTTP 响应头永不发出
const STARTUP_TIMEOUT_MS = 60_000;

// info P2-5: SSE 心跳间隔（15s）：commit 后定期发送注释帧（SSE 规范注释行，客户端自动忽略）
// info 防止中间代理（如 nginx 默认 60s 读超时）或客户端在长推理间隙无数据时误断连接
const SSE_HEARTBEAT_INTERVAL_MS = 15_000;

const STARTUP_COMMIT_CHUNK_TYPES: ReadonlySet<string> = new Set([
  'text-start',
  'text-delta',
  'text-end',
  'reasoning-start',
  'reasoning-delta',
  'reasoning-end',
  'tool-input-available',
  'finish',
]);

function isStartupCommitChunk(chunk: { type: string }): boolean {
  return STARTUP_COMMIT_CHUNK_TYPES.has(chunk.type);
}

// info C-P1-2: 从网关请求体提取 OpenAI 风格 tool_choice 参数（兼容对象/字符串两种形态）
function getToolChoiceParam(params: unknown): unknown {
  if (!params || typeof params !== 'object') return undefined;
  return (params as Record<string, unknown>)['tool_choice'];
}

// info C-P1-2: 将网关 tool_choice 映射为 AI SDK ToolChoice
// info OpenAI 形态：'auto' | 'none' | 'required' | { type: 'function', function: { name } }
// info AI SDK 形态：'auto' | 'none' | 'required' | { type: 'tool', toolName }
function mapGatewayToolChoice(
  toolChoice: unknown,
): ToolChoice<Record<string, unknown>> | undefined {
  if (toolChoice === 'auto' || toolChoice === 'none' || toolChoice === 'required') {
    return toolChoice;
  }
  if (toolChoice && typeof toolChoice === 'object') {
    const obj = toolChoice as Record<string, unknown>;
    if (obj.type === 'function' && obj.function && typeof obj.function === 'object') {
      const fn = obj.function as Record<string, unknown>;
      if (typeof fn.name === 'string' && fn.name.length > 0) {
        return { type: 'tool', toolName: fn.name };
      }
    }
  }
  return undefined;
}

/** 所有支持的输入参数联合类型。 */
type InputParams = InputParamsMap[InputFormat];

/**
 * 消息请求配置。
 */
export interface MessageConfig {
  modelId?: string;
  params: unknown;
  modelString?: string;
  streaming?: boolean;
  inputFormat?: InputFormat;
  outputFormat?: OutputFormat;
  signal?: AbortSignal;
  onError?: (error: unknown) => void;
  onComplete?: () => void;
  // info 上游用量回调（成功轮次完成时触发；本地模型网关用于落账）
  onUsage?: (usage: AccumulatedUsage) => void;
  // info HTTP 请求头（用于从自定义 header 提取 providerKey 等信息）
  headers?: Record<string, string | string[] | undefined>;
  // info 上游身份头（本地模型网关按模型绑定的提供商标识注入：UA/x-opencode-session 等）
  // info 合并序：identityHeaders 先展开，客户端显式 headers 同名后置覆盖
  identityHeaders?: Record<string, string>;
  // info 上游首包超时覆盖（毫秒）；本地 LLM 冷启动与长推理使用
  startupTimeoutMs?: number;
}

/**
 * 从任意错误提取 HTTP 状态码（上游优先，缺省按网关客户端错误 400）。
 */
function resolveErrorStatus(error: unknown): number {
  const status =
    typeof (error as { status?: unknown })?.status === 'number'
      ? (error as { status: number }).status
      : typeof (error as { statusCode?: unknown })?.statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : undefined;
  return status !== undefined && status >= 400 ? status : 400;
}

// info 网络类错误码（连接失败/超时，供网关降级识别）
const NETWORK_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'ABORT_ERR',
]);

// info 判断错误是否属于网络连接类（无法获得上游 HTTP 状态）
function isNetworkLikeError(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 2) return false;
  const source = error as {
    code?: unknown;
    name?: unknown;
    message?: unknown;
    cause?: unknown;
    errors?: unknown;
  };
  const code = source.code;
  if (typeof code === 'string' && NETWORK_ERROR_CODES.has(code)) return true;
  if (source.name === 'AbortError' || source.name === 'TimeoutError') return true;
  if (
    typeof source.message === 'string' &&
    // info Electron net.fetch 错误形态为 net::ERR_*（如 net::ERR_CONNECTION_REFUSED），
    // info 与 Node 的 ECONNREFUSED 形态并存；漏识别会导致网络故障不计入降级、锚点不迁移
    /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|CONNECTION_REFUSED|CONNECTION_RESET|CONNECTION_CLOSED|CONNECTION_ABORTED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|TIMED_OUT|socket hang up|fetch failed|timed out|timeout/i.test(
      source.message,
    )
  ) {
    return true;
  }
  if (source.cause && isNetworkLikeError(source.cause, depth + 1)) return true;
  if (
    Array.isArray(source.errors) &&
    source.errors.some((item) => isNetworkLikeError(item, depth + 1))
  ) {
    return true;
  }
  return false;
}

/**
 * 将 HTTP 状态码映射为协议适配器的错误分类。
 */
function toGatewayErrorType(
  status: number,
): 'invalid_request' | 'authentication' | 'rate_limit' | 'not_found' | 'server_error' {
  if (status === 401 || status === 403) return 'authentication';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server_error';
  return 'invalid_request';
}

/**
 * 按输出协议构造错误响应（复用协议适配器的 formatError）。
 * 未识别协议时返回 null，由调用方沿用既有错误处理。
 */
export function buildProtocolErrorResponse(
  outputFormat: OutputFormat,
  error: unknown,
): Response | null {
  const adapter: GatewayProtocolAdapter | undefined =
    resolveProtocolAdapter(outputFormat);
  if (!adapter) {
    return null;
  }

  const status = resolveErrorStatus(error);
  const message =
    error instanceof Error && error.message
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Internal server error';
  const formatted = adapter.formatError({
    status,
    type: toGatewayErrorType(status),
    message,
  });

  // info 网络类错误额外打标，便于本地模型网关做供应商降级
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const networkError =
    (error as { upstreamNetworkError?: boolean })?.upstreamNetworkError === true ||
    isNetworkLikeError(error);
  if (networkError) {
    headers['x-yuna-upstream-error'] = 'network';
  }

  return new Response(JSON.stringify(formatted.body), {
    status: formatted.status,
    headers,
  });
}

/**
 * 处理网关消息请求（对外入口）。
 * 统一把处理期错误转换为协议一致的错误响应。
 */
export async function processMessage(config: MessageConfig): Promise<Response> {
  try {
    return await handleMessage(config);
  } catch (error) {
    const response = buildProtocolErrorResponse(
      config.outputFormat ?? 'anthropic',
      error,
    );
    if (response) {
      return response;
    }
    throw error;
  }
}

/**
 * 处理网关消息请求（内部实现）。
 * 返回 Web Response（SSE 流或 JSON）。
 */
async function handleMessage(config: MessageConfig): Promise<Response> {
  const {
    inputFormat = 'anthropic',
    outputFormat = 'anthropic',
    onError,
    onComplete,
    onUsage,
    signal,
  } = config;
  // 上游首包超时：本地 LLM 分支可传入更长阈值，避免冷启动或长推理被普通超时提前中止
  const effectiveStartupTimeoutMs =
    typeof config.startupTimeoutMs === 'number' && Number.isFinite(config.startupTimeoutMs)
      ? Math.max(STARTUP_TIMEOUT_MS, Math.trunc(config.startupTimeoutMs))
      : STARTUP_TIMEOUT_MS;
  const params = config.params as InputParams;

  const asClientError = (error: unknown): Error & { status: number } => {
    const err = (
      error instanceof Error ? error : new Error(String(error))
    ) as Error & { status: number; upstreamNetworkError?: boolean };
    // info P0-3 错误 5xx 化：上游已带状态码（>=400）时保留，网关自身错误默认 400
    // info 此前固定 400，上游 5xx（配额/服务不可用）被错误归类为客户端参数错误
    const upstreamStatus =
      typeof (error as { status?: unknown })?.status === 'number'
        ? (error as { status: number }).status
        : typeof (error as { statusCode?: unknown })?.statusCode === 'number'
          ? (error as { statusCode: number }).statusCode
          : undefined;
    err.status =
      upstreamStatus !== undefined && upstreamStatus >= 400
        ? upstreamStatus
        : 400;
    // info 无上游状态且属于网络类错误时打标，供降级判断
    err.upstreamNetworkError =
      upstreamStatus === undefined && isNetworkLikeError(error);
    return err;
  };

  // info 按请求协议选择适配器并解析原始请求体（协议适配器选择入口）
  const requestAdapter = resolveProtocolAdapter(inputFormat);
  const parsedGatewayRequest = requestAdapter?.parseRequest(params);

  // 1. 解析模型地址
  // info gemini 入口统一剥离哨兵后缀：无论路由或兼容模式进入，解析侧只见真实地址
  const rawModelString =
    config.modelString ??
    parsedGatewayRequest?.externalModel ??
    ('model' in params ? (params as { model?: string }).model : undefined);
  const modelString =
    typeof rawModelString === 'string'
      ? stripGeminiGatewayModelSuffix(rawModelString)
      : undefined;
  if (!modelString || typeof modelString !== 'string') {
    throw asClientError(new Error('Request is missing a "model" field'));
  }

  // info 优先从自定义 header 读取 providerKey（SDK 通过 ANTHROPIC_CUSTOM_HEADERS 注入）
  // info fallback 到 body.model 解析（兼容旧格式 providerId:modelId）
  const headerProviderKey =
    (config.headers?.['x-yuna-provider-key'] as string | undefined) ??
    (config.headers?.['X-Yuna-Provider-Key'] as string | undefined) ??
    (config.headers?.['x-yuan-provider-key'] as string | undefined) ??
    (config.headers?.['X-Yuan-Provider-Key'] as string | undefined);

  const isStreaming =
    config.streaming ??
    parsedGatewayRequest?.stream ??
    ('stream' in params && (params as { stream?: boolean }).stream === true);

  // info 显式本地分支：仅 strict local-llm: 前缀或 local-llm 请求头进入，跳过云端账户与密钥解析
  const localModelId =
    parseLocalLlmModelAddress(modelString) ??
    (headerProviderKey === LOCAL_LLM_PROVIDER_ID ? modelString : null);
  // 解析后的供应商标识
  let providerId: string;
  // 解析后的模型 ID
  let modelId: string;
  // 本次请求的运行时配置
  let providerRuntimeConfig: AIAssistantRuntimeConfig;
  if (localModelId !== null) {
    const adapter = getActiveLocalLlmProviderAdapter();
    if (!adapter) {
      throw asClientError(
        createLocalLlmUnavailableError('engine_unavailable', { reason: 'adapter_missing' }),
      );
    }
    // 共享冷启动等待，按模型 singleflight；仅等待自身取消或超时
    let connection: LocalLlmProviderConnection;
    try {
      connection = await adapter.ensureModelReady({ modelId: localModelId, signal });
    } catch (error) {
      throw asClientError(
        error instanceof LocalLlmProviderError
          ? error
          : createLocalLlmUnavailableError('engine_unavailable', {
              reason: 'readiness_failed',
            }),
      );
    }
    providerId = LOCAL_LLM_PROVIDER_ID;
    modelId = localModelId;
    const localCapabilities = connection.capabilities;
    // 本地模型的运行时配置只在内存中使用，端点与令牌不落盘、不发渲染层
    providerRuntimeConfig = {
      providerKey: LOCAL_LLM_PROVIDER_ID,
      accountId: LOCAL_LLM_PROVIDER_ID,
      vendorId: LOCAL_LLM_PROVIDER_ID,
      modelId,
      modelRef: `${LOCAL_LLM_PROVIDER_ID}/${modelId}`,
      baseUrl: connection.baseUrl,
      apiKey: connection.token,
      apiProtocol: 'openai-completions',
      headers: {},
      capabilities: {
        contextWindow: connection.contextLength ?? 8192,
        supportsTools: localCapabilities?.toolCalling === true,
        supportsReasoning: localCapabilities?.reasoning === true,
        supportsVision: localCapabilities?.vision === true,
      },
    };
  } else {
    let resolvedAddress:
      | Awaited<ReturnType<typeof resolveGatewayModelAddressCached>>
      | undefined;
    try {
      if (headerProviderKey) {
        // info header 模式：providerKey 来自 header，modelId 来自 body.model（纯模型名）
        resolvedAddress = {
          providerId: headerProviderKey,
          apiModelId: modelString,
          uniqueModelId: `${headerProviderKey}/${modelString}`,
          provider: { id: headerProviderKey },
        };
      } else {
        // info 兼容模式：从 body.model 解析 providerId:modelId（并校验 provider 真实存在）
        // info 走共享缓存：同一模型地址在 TTL 内复用，避免重复扫描账户与密钥
        resolvedAddress = await resolveGatewayModelAddressCached(modelString);
      }
    } catch (error) {
      throw asClientError(error);
    }

    if (!resolvedAddress) {
      throw asClientError(new Error('Failed to resolve gateway model address'));
    }

    providerId = resolvedAddress.providerId;
    modelId = resolvedAddress.apiModelId;

    // info 根据 providerKey 解析真实 provider 配置（apiKey、baseUrl 等）
    // info resolveRuntimeConfigForAccount 期望格式为 "providerKey/modelId"（如 custom-custom8a/glm-5.2）
    // info 避免使用全局默认 runtime，确保使用正确的凭据调用上游 API
    const accountRef = `${providerId}/${modelId}`;
    const resolvedRuntimeConfig = await resolveRuntimeConfigForAccount(accountRef);
    if (!resolvedRuntimeConfig) {
      throw asClientError(
        new Error(
          `Provider "${providerId}" (model="${modelId}") 未找到或未配置有效的 API Key`,
        ),
      );
    }
    providerRuntimeConfig = resolvedRuntimeConfig;
  }

  logger.info(
    `[GatewayProxy] 开始处理 ${isStreaming ? '流式' : '非流式'} 请求: providerId=${providerId}, modelId=${modelId}`,
  );

  // 2. 构建消息转换器和适配器
  // info 目标模型声明的思考签名回放能力位（缺省保持原样回放）
  const converter = MessageConverterFactory.create(inputFormat, {
    capabilities: providerRuntimeConfig.capabilities,
  });
  const messages = converter.toUIMessages(params);

  // 3. 提取系统提示词和用户消息
  const systemMsg = messages.find((m) => m.role === 'system');
  const systemPrompt = systemMsg ? extractTextFromParts(systemMsg) : '';
  const nonSystemMessages = messages.filter((m) => m.role !== 'system');

  // info P0-3 多轮对话修复：最后一条 user 消息作为 userMessage，
  // info 其余消息（含历史 user/assistant 消息）作为 contextMessages 完整透传
  // info 此前仅保留 role!=='user' 且强转 ModelMessage，导致历史 user 消息和全部消息内容丢失
  const lastUserIndex = nonSystemMessages.reduce(
    (acc, m, i) => (m.role === 'user' ? i : acc),
    -1,
  );
  const lastUserMsg =
    lastUserIndex >= 0 ? nonSystemMessages[lastUserIndex] : undefined;
  // info P0-3 多模态透传：保留用户消息的图片/文件 part（此前 extractTextFromParts 仅取文本）
  const userMessage = lastUserMsg
    ? uiMessageToUserContent(lastUserMsg)
    : 'Continue';
  // info P0-3 历史消息正确转换为 ModelMessage（此前 as unknown 强转导致 sanitize 全部过滤）
  const contextMessages: ModelMessage[] =
    lastUserIndex > 0
      ? uiMessagesToModelMessages(nonSystemMessages.slice(0, lastUserIndex), {
          preserveProviderOptions: shouldReplayGoogleNativeContent(
            providerRuntimeConfig.capabilities,
          ),
        })
      : [];

  // info P0-3 工具透传：converter 把客户端 tools 转为 AI SDK ToolSet（无 execute 的 client tools）
  // info 模型产出 tool-call 后由 fullStream 的 tool-call part 转发回客户端
  const clientToolSet: ToolSet | undefined = converter.toAiSdkTools?.(params);

  // info P0-2 生成参数透传：temperature/topP/maxTokens/stopSequences
  const streamOptions = converter.extractStreamOptions(params);
  // info P0-2 provider-specific options（reasoning_effort/thinking 等按目标 provider 映射）
  const providerOptions = converter.extractProviderOptions(
    { id: providerId },
    params,
  );

  // 4. 组装请求级运行时配置（按请求指定账户，跳过全局配置解析）
  const runtimeConfig = {
    ...providerRuntimeConfig,
    providerKey: providerId,
    modelId,
    accountId: providerRuntimeConfig.accountId,
    modelRef: `${providerId}/${modelId}`,
    baseUrl: providerRuntimeConfig.baseUrl,
    apiKey: providerRuntimeConfig.apiKey,
    apiProtocol: providerRuntimeConfig.apiProtocol,
    vendorId: providerRuntimeConfig.vendorId,
    // info 上游身份头（本地模型网关身份配方注入）：身份头在前，账户显式 headers 后置覆盖
    headers: { ...(config.identityHeaders ?? {}), ...(providerRuntimeConfig.headers ?? {}) },
  };

  // info 仅透传客户端工具，内置工具由系统轮次装配层在核心适配器代理中合并
  // info 避免提前按默认作用域构建内置工具集，覆盖核心的附件/绘画门控与延迟曝光决策
  const toolSet: ToolSet = clientToolSet ?? {};

  // info P0-2 组装透传给系统轮次的生成参数
  const chatOptions: SystemTurnOptions = {
    temperature: streamOptions.temperature,
    topP: streamOptions.topP,
    maxTokens: streamOptions.maxOutputTokens,
    stopSequences: streamOptions.stopSequences,
    providerOptions: providerOptions ?? undefined,
    // info C-P1-2: 解析客户端 tool_choice 并映射为 AI SDK toolChoice
    // info 此前被静默丢弃，客户端无法控制模型是否/强制调用工具
    toolChoice: mapGatewayToolChoice(getToolChoiceParam(params)),
  };

  // 5. 适配器和格式化器
  const adapter: IStreamAdapter = StreamAdapterFactory.createAdapter(
    outputFormat,
    {
      model: `${providerId}:${modelId}`,
      // info 目标模型声明的思考签名回放能力位（缺省保持原样回放）
      capabilities: providerRuntimeConfig.capabilities,
    },
  );
  const formatter: ISseFormatter =
    StreamAdapterFactory.getFormatter(outputFormat);

  // 设置输入 token 数（简化处理）
  adapter.setInputTokens(0);

  if (isStreaming) {
    // 流式响应
    const encoder = new TextEncoder();
    let startupState: StartupState = 'pending';
    let resolveStartup!: () => void;
    let rejectStartup!: (error: unknown) => void;
    const startup = new Promise<void>((resolve, reject) => {
      resolveStartup = resolve;
      rejectStartup = reject;
    });
    const bufferedFrames: Uint8Array[] = [];
    // 创建独立的 AbortController 用于流取消
    const abortController = new AbortController();
    const streamSignal = abortController.signal;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        // info P2-3: 标记流是否因 error part 提前终止（终止后不再输出完成帧）
        let streamFailed = false;
        // info 上游首包超时定时器（startup 承诺不悬挂）
        let startupTimeout: ReturnType<typeof setTimeout> | null = null;
        // info P2-5: SSE 心跳定时器（commit 后启动，防止长推理间隙被中间代理断连）
        let heartbeat: ReturnType<typeof setInterval> | null = null;

        // info P2-5: commit 后定期发送 SSE 注释帧，客户端与中间代理均忽略注释行
        const startHeartbeat = () => {
          if (heartbeat) return;
          heartbeat = setInterval(() => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(': keep-alive\n\n'));
            } catch {
              // 流已取消或关闭，忽略
            }
          }, SSE_HEARTBEAT_INTERVAL_MS);
        };

        const commit = () => {
          if (startupState !== 'pending') return;
          startupState = 'committed';
          for (const frame of bufferedFrames) {
            try {
              controller.enqueue(frame);
            } catch {
              // info 流已取消或关闭，停止输出缓冲帧
              bufferedFrames.length = 0;
              break;
            }
          }
          bufferedFrames.length = 0;
          if (startupTimeout) clearTimeout(startupTimeout);
          // info P2-5: 响应头已发出，启动心跳保活
          startHeartbeat();
          resolveStartup();
        };
        const fail = (error: unknown) => {
          if (startupState !== 'pending') return;
          startupState = 'failed';
          bufferedFrames.length = 0;
          if (startupTimeout) clearTimeout(startupTimeout);
          rejectStartup(error);
        };
        const abandon = () => {
          if (startupState !== 'pending') return;
          startupState = 'abandoned';
          bufferedFrames.length = 0;
          if (startupTimeout) clearTimeout(startupTimeout);
          resolveStartup();
        };
        const safeClose = () => {
          if (closed) return;
          closed = true;
          // info P2-5: 流关闭时停止心跳定时器
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
          signal?.removeEventListener('abort', onAbort);
          try {
            controller.close();
          } catch {
            // already closed
          }
        };
        const complete = () => {
          commit();
          safeClose();
          logger.info(
            `[GatewayProxy] 消息完成: providerId=${providerId}, modelId=${modelId}`,
          );
          onComplete?.();
        };
        const write = (data: string) => {
          if (closed) return;
          const frame = encoder.encode(data);
          if (startupState === 'pending') bufferedFrames.push(frame);
          else if (startupState === 'committed') {
            try {
              controller.enqueue(frame);
            } catch {
              // info P2-4: 流已被取消或关闭，忽略后续写入（避免 TypeError）
            }
          }
        };

        const onAbort = () => {
          abandon();
          safeClose();
        };

        if (signal) {
          if (signal.aborted) onAbort();
          else signal.addEventListener('abort', onAbort, { once: true });
        }

        // info P1-11: 上游首包超时保护，超时后中止上游请求并拒绝 startup
        startupTimeout = setTimeout(() => {
          if (startupState === 'pending') {
            logger.warn(
            `[GatewayProxy] 上游首包响应超时（${effectiveStartupTimeoutMs}ms），中止流`,
            );
            abortController.abort();
            fail(
              new Error(
                `Gateway upstream timeout: no response within ${effectiveStartupTimeoutMs / 1000}s`,
              ),
            );
          }
        }, effectiveStartupTimeoutMs);

        try {
          // 调用系统轮次装配层，使用组合信号（HTTP 请求信号 + 流取消信号）
          const combinedSignal =
            signal && streamSignal
              ? AbortSignal.any([signal, streamSignal])
              : (signal ?? streamSignal);
          const { streamResult } = await streamSystemTurn({
            systemPrompt,
            userMessage,
            tools: toolSet,
            signal: combinedSignal,
            contextMessages,
            runtimeConfig,
            rawTools: [],
            options: chatOptions,
          });

          // 从 fullStream 读取并转换为 UIMessageChunk 格式
          let textId = `text-${uuidv4().slice(0, 8)}`;
          let hasTextContent = false;

          for await (const part of streamResult.fullStream) {
            if (part.type === 'text-delta') {
              // info text-delta 紧跟 text-start 后到达，直接发送 delta（start 已在 text-start 分支发送）
              // info 兼容 AI SDK 不发 text-start 直接发 text-delta 的场景
              if (!hasTextContent) {
                hasTextContent = true;
                // text-start
                const startChunk = { type: 'text-start' as const, id: textId };
                if (isStartupCommitChunk(startChunk)) commit();
                const events = adapter.transformChunk(
                  startChunk as UIMessageChunk,
                );
                for (const event of events) {
                  write(formatter.formatEvent(event));
                }
              }
              const deltaChunk = {
                type: 'text-delta' as const,
                id: textId,
                delta: part.text,
              };
              if (isStartupCommitChunk(deltaChunk)) commit();
              const events = adapter.transformChunk(
                deltaChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'text-start') {
              // info text-start 到达时直接发送 start chunk，避免 text-delta 重复补发
              textId = part.id;
              hasTextContent = true;
              const startChunk = { type: 'text-start' as const, id: textId };
              if (isStartupCommitChunk(startChunk)) commit();
              const startEvents = adapter.transformChunk(
                startChunk as UIMessageChunk,
              );
              for (const event of startEvents) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'text-end') {
              if (hasTextContent) {
                const endChunk = { type: 'text-end' as const, id: textId };
                if (isStartupCommitChunk(endChunk)) commit();
                const events = adapter.transformChunk(
                  endChunk as UIMessageChunk,
                );
                for (const event of events) {
                  write(formatter.formatEvent(event));
                }
              }
              // 准备下一个文本块
              textId = `text-${uuidv4().slice(0, 8)}`;
              hasTextContent = false;
            } else if (part.type === 'reasoning-delta') {
              const rId = part.id || `reasoning-${uuidv4().slice(0, 8)}`;
              const reasoningChunk = {
                type: 'reasoning-delta' as const,
                id: rId,
                delta: part.text,
              };
              if (isStartupCommitChunk(reasoningChunk)) commit();
              const events = adapter.transformChunk(
                reasoningChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'reasoning-start') {
              const rId = part.id || `reasoning-${uuidv4().slice(0, 8)}`;
              const reasoningStartChunk = {
                type: 'reasoning-start' as const,
                id: rId,
              };
              if (isStartupCommitChunk(reasoningStartChunk)) commit();
              const events = adapter.transformChunk(
                reasoningStartChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'reasoning-end') {
              const rId = part.id || `reasoning-${uuidv4().slice(0, 8)}`;
              const reasoningEndChunk = {
                type: 'reasoning-end' as const,
                id: rId,
              };
              if (isStartupCommitChunk(reasoningEndChunk)) commit();
              const events = adapter.transformChunk(
                reasoningEndChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'tool-call') {
              const toolCallChunk = {
                type: 'tool-input-available' as const,
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                input: part.input,
                // info C-P1-1: 透传 providerMetadata — Gemini 3 思考签名依赖
                // info tool-call 的 providerMetadata.google.thoughtSignature 回传下一轮
                providerMetadata: part.providerMetadata,
              };
              if (isStartupCommitChunk(toolCallChunk)) commit();
              const events = adapter.transformChunk(
                toolCallChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'finish') {
              const finishChunk = {
                type: 'finish' as const,
                finishReason: part.finishReason,
              };
              if (isStartupCommitChunk(finishChunk)) commit();
              const events = adapter.transformChunk(
                finishChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
              // info P2-1: 将 AI SDK finish part 携带的 usage 以 message-metadata 写入适配器
              // info 适配器仅在 finalize 前更新 state 才会输出非 0 用量，故须在完成帧前处理
              // info AI SDK v6 LanguageModelUsage 字段为 inputTokens/outputTokens，映射为 legacy promptTokens/completionTokens
              if (part.totalUsage) {
                const metadataChunk = {
                  type: 'message-metadata' as const,
                  id: textId,
                  messageMetadata: {
                    promptTokens: part.totalUsage.inputTokens,
                    completionTokens: part.totalUsage.outputTokens,
                    ...(part.totalUsage.totalTokens !== undefined
                      ? { totalTokens: part.totalUsage.totalTokens }
                      : {}),
                  },
                } as unknown as UIMessageChunk;
                adapter.transformChunk(metadataChunk);
                // info 成功轮次用量回调（本地模型网关落账）
                const accumulatedUsage = extractStepUsage({ usage: part.totalUsage });
                if (accumulatedUsage) onUsage?.(accumulatedUsage);
              }
            } else if (part.type === 'error') {
              onError?.(part.error);
              // info 尚未提交响应头时直接失败，让网关感知上游错误并触发降级
              if (startupState === 'pending') {
                streamFailed = true;
                fail(part.error);
                break;
              }
              const errorFrame = buildStreamErrorFrame(
                outputFormat,
                part.error,
              );
              write(errorFrame);
              // info P2-3: 错误帧写出后立即终止流，不再输出完成帧（message_delta/message_stop/[DONE]）
              streamFailed = true;
              break;
            }
          }

          if (streamFailed) {
            // info 确保 startup 承诺完成（error part 前可能尚未 commit，避免响应头悬挂）
            abandon();
            safeClose();
          } else {
            // 发送完成事件
            const finalEvents = adapter.finalizeEvents();
            for (const event of finalEvents) {
              write(formatter.formatEvent(event));
            }
            write(formatter.formatDone());

            complete();
          }
        } catch (error) {
          if (startupState === 'pending') {
            fail(error);
          }
          onError?.(error);
          const errorFrame = buildStreamErrorFrame(outputFormat, error);
          write(errorFrame);
          safeClose();
        }
      },
      cancel() {
        abortController.abort();
      },
    });

    const response = new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
    await startup;
    return response;
  }

  // 非流式响应
  try {
    const { streamResult, collectResult } = await streamSystemTurn({
      systemPrompt,
      userMessage,
      tools: toolSet,
      signal,
      contextMessages,
      runtimeConfig,
      rawTools: [],
      options: chatOptions,
    });

    // 消费流：将 fullStream 事件喂给适配器
    for await (const part of streamResult.fullStream) {
      if (part.type === 'text-delta') {
        adapter.transformChunk({
          type: 'text-delta',
          id: 'text',
          delta: part.text,
        } as UIMessageChunk);
      } else if (part.type === 'reasoning-start') {
        // info P2-2: 非流式路径补充 reasoning part 处理（参考流式路径）
        adapter.transformChunk({
          type: 'reasoning-start',
          id: part.id,
        } as unknown as UIMessageChunk);
      } else if (part.type === 'reasoning-delta') {
        adapter.transformChunk({
          type: 'reasoning-delta',
          id: part.id,
          delta: part.text,
        } as unknown as UIMessageChunk);
      } else if (part.type === 'reasoning-end') {
        adapter.transformChunk({
          type: 'reasoning-end',
          id: part.id,
        } as unknown as UIMessageChunk);
      } else if (part.type === 'tool-call') {
        adapter.transformChunk({
          type: 'tool-input-available',
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: part.input,
          // info C-P1-1: 透传 providerMetadata（非流式路径同流式路径保持一致）
          providerMetadata: part.providerMetadata,
        } as UIMessageChunk);
      } else if (part.type === 'finish') {
        adapter.transformChunk({
          type: 'finish',
          finishReason: part.finishReason,
        } as UIMessageChunk);
        // info P2-1: 非流式路径写入 usage，避免响应中用量恒 0（v6 usage 字段映射为 legacy 命名）
        if (part.totalUsage) {
          adapter.transformChunk({
            type: 'message-metadata',
            id: 'text',
            messageMetadata: {
              promptTokens: part.totalUsage.inputTokens,
              completionTokens: part.totalUsage.outputTokens,
              ...(part.totalUsage.totalTokens !== undefined
                ? { totalTokens: part.totalUsage.totalTokens }
                : {}),
            },
          } as unknown as UIMessageChunk);
          // info 成功轮次用量回调（本地模型网关落账）
          const accumulatedUsage = extractStepUsage({ usage: part.totalUsage });
          if (accumulatedUsage) onUsage?.(accumulatedUsage);
        }
      } else if (part.type === 'error') {
        onError?.(part.error);
        throw part.error;
      }
    }

    // 等待完整结果
    await collectResult();

    // 刷新适配器
    adapter.finalizeEvents();

    logger.info(
      `[GatewayProxy] 非流式消息完成: providerId=${providerId}, modelId=${modelId}`,
    );
    onComplete?.();

    return new Response(JSON.stringify(adapter.buildNonStreamingResponse()), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error(
      `[GatewayProxy] 消息处理错误: ${error instanceof Error ? error.message : String(error)}`,
    );
    onError?.(error);
    throw error;
  }
}

/**
 * 从 UIMessage 中提取文本内容。
 */
function extractTextFromParts(msg: UIMessage): string {
  if (!msg.parts) return '';
  return msg.parts
    .filter((p) => p.type === 'text')
    .map((p) => (p as { text: string }).text)
    .join('\n');
}
