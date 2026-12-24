// info 本地模型网关应用：按供应商优先级路由多个模型，并支持连续错误降级

import { bearer } from '@elysia/bearer';
import { cors } from '@elysia/cors';
import { node } from '@elysia/node';
import { Elysia } from 'elysia';

import {
  collectLocalModelGatewayModelIds,
  isLocalModelGatewayFailoverStatus,
  normalizeLocalModelGatewayRequestedModel,
  parseLocalGatewayModelAddress,
  resolveLocalGatewayProviderBinding,
  type LocalModelGatewayProtocol,
  type LocalModelGatewayProviderBinding,
} from '../../../../../shared/ide/localModelGateway';
import { formatGatewayModelId } from '../../../../../shared/utils/apiGateway';
import { buildAuthErrorResponse, gatewayErrorHandler } from '../errors';
import { screenRequestSource } from '../middleware/sourceGuard';
import { processMessage } from '../proxyStream';
import { buildGeminiRequestSpec } from '../routes/geminiSpec';
import { estimateTokenCount } from '../routes/messages';
import {
  ChatCompletionBodySchema,
  CountTokensBodySchema,
  GeminiGenerateContentBodySchema,
  MessagesBodySchema,
  ResponsesBodySchema,
} from '../routes/schemas';
import type { LocalGatewayFailoverState } from './localGatewayFailover';
import { routeWithFailover } from './localGatewayRouter';
import { buildGatewayIdentityHeaders } from './identityRecipes';
import { recordLocalGatewayUsage } from './localGatewayUsage';
import { recordLocalGatewayRequest } from './localGatewayRequestLog';
import { resolveOpencodeSessionIdentity, type OpencodeProtocol } from './opencodeSessionIdentity';
import { screenLanRequestSource } from './localGatewaySourceGuard';
import { estimateGeminiTokenCount, isSameSecret } from './localGatewayUtils';
import type { AccumulatedUsage } from '../../core/usageObserver';
import {
  LOCAL_LLM_PROVIDER_ID,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  parseLocalLlmModelAddress,
  resolveLocalLlmReadinessTimeoutMs,
} from '../../../../../shared/localLlm/contracts';
import { getActiveLocalLlmProviderAdapter } from '../../../localLlm/LocalLlmProviderAdapterRegistry';
import { convertGatewayRequestDocuments } from './gatewayRequestDocuments';
import {
  buildChatCompletionRequestsFromCompletion,
  convertChatCompletionStreamToTextCompletion,
  convertChatCompletionToTextCompletion,
} from './localGatewayCompletions';

// info 上游调用身份上下文（会话/请求 id 由 OpenCode 解析器统一产出）
interface UpstreamInvokeIdentity {
  // info 已解析会话 id（每会话稳定）
  sessionId?: string | null;
  // info 会话是否由客户端显式提供（false = 内容哈希/兜底派生）
  hadClientSession?: boolean;
  // info 每请求唯一请求 id（msg_<seq>）
  requestId?: string | null;
}

// info 构造上游身份上下文：会话/请求 id 按入站头与体统一解析
function buildUpstreamIdentity(
  protocol: OpencodeProtocol,
  headers: Record<string, string | string[] | undefined>,
  body: unknown,
): UpstreamInvokeIdentity {
  const identity = resolveOpencodeSessionIdentity({ headers, body, protocol });
  return {
    sessionId: identity.sessionId,
    hadClientSession: identity.hadClientSession,
    requestId: identity.requestId,
  };
}

// info 固定网关应用入参
export interface PinnedGatewayAppOptions {
  // info 网关 id
  gatewayId: string;
  // info 网关展示名
  gatewayName: string;
  // info 供应商绑定列表
  providers: LocalModelGatewayProviderBinding[];
  // info 入站协议
  protocol: LocalModelGatewayProtocol;
  // info 本网关独立 API Key
  apiKey: string;
  // info 是否允许局域网访问
  lanEnabled: boolean;
  // info 降级状态机
  failoverState: LocalGatewayFailoverState;
}

// info 模型地址（providerId:modelId）
function buildModelAddress(providerId: string, modelId: string): string {
  return formatGatewayModelId(providerId, modelId);
}

// info 构造成功用量落账回调
function buildUsageRecorder(
  options: PinnedGatewayAppOptions,
  providerId: string,
  modelId: string,
) {
  return (usage: AccumulatedUsage): void => {
    recordLocalGatewayUsage({
      gatewayId: options.gatewayId,
      gatewayName: options.gatewayName,
      providerId,
      modelId,
      usage,
    });
    recordLocalGatewayRequest({
      gatewayId: options.gatewayId,
      gatewayName: options.gatewayName,
      providerId,
      modelId,
      usage,
    });
  };
}

// info 判断响应是否计入连续错误（429/5xx/网络错误）
function isFailoverResponse(response: Response): boolean {
  return (
    isLocalModelGatewayFailoverStatus(response.status) ||
    response.headers.get('x-yuna-upstream-error') === 'network'
  );
}

// info 按协议构造路由错误响应
function buildRouteErrorResponse(
  protocol: LocalModelGatewayProtocol,
  status: number,
  message: string,
): Response {
  const serverError = status >= 500;
  // info 按协议组装错误信封
  const body =
    protocol === 'gemini'
      ? {
          error: {
            code: status,
            message,
            status: serverError ? 'UNAVAILABLE' : 'INVALID_ARGUMENT',
          },
        }
      : protocol === 'anthropic-messages'
        ? {
            type: 'error',
            error: {
              type: serverError ? 'api_error' : 'invalid_request_error',
              message,
            },
          }
        : {
            error: {
              message,
              type: serverError ? 'server_error' : 'invalid_request_error',
              code: serverError ? 'gateway_unavailable' : 'model_not_found',
            },
          };
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// info 构造模型列表响应
// info id 为裸模型名（客户端原样回传走裸名路由：按供应商优先级 + 锚定粘性 + 降级；
// info 显式构造 providerId:modelId 地址仍可锁定单一供应商）。
// info 多供应商声明同名模型时去重（同一裸名无论哪个供应商服务，回传行为一致）；
// info owned_by 标记首个声明该模型的供应商 id 供排障。
function buildModelsResponse(
  protocol: LocalModelGatewayProtocol,
  providers: readonly LocalModelGatewayProviderBinding[],
) {
  // info 条目按（供应商声明顺序 × 模型声明顺序）展开，裸名去重
  const entries = new Map<string, { modelLabel: string; owner: string }>();
  for (const provider of providers) {
    for (const model of provider.models) {
      if (!entries.has(model.modelId)) {
        entries.set(model.modelId, { modelLabel: model.modelLabel, owner: provider.providerId });
      }
    }
  }
  // info 向模型列表补充本地 LLM 动态目录；地址使用显式 local-llm:<modelId>，不暴露临时端点与令牌
  const localAdapter = getActiveLocalLlmProviderAdapter();
  for (const model of localAdapter?.getModelCatalog() ?? []) {
    const address = `${LOCAL_LLM_PROVIDER_ID}:${model.id}`;
    if (!entries.has(address)) {
      entries.set(address, { modelLabel: model.displayName, owner: LOCAL_LLM_PROVIDER_ID });
    }
  }
  if (protocol === 'gemini') {
    return {
      models: [...entries.entries()].map(([modelId, entry]) => ({
        name: `models/${modelId}`,
        displayName: entry.modelLabel,
      })),
    };
  }
  return {
    object: 'list',
    data: [...entries.entries()].map(([modelId, entry]) => ({
      id: modelId,
      object: 'model',
      created: Math.floor(Date.now() / 1000),
      owned_by: entry.owner,
      display_name: entry.modelLabel,
    })),
  };
}

// info 提取请求体模型名
function readBodyModel(body: unknown): string {
  const model = (body as { model?: unknown } | undefined)?.model;
  return typeof model === 'string' ? model.trim() : '';
}

// info 本地校验请求模型是否被网关允许（地址形态 providerId:modelId 校验组合存在，裸名校验模型名）
function isModelAllowedByGateway(
  providers: readonly LocalModelGatewayProviderBinding[],
  requestedModel: string,
): boolean {
  const normalized = normalizeLocalModelGatewayRequestedModel(requestedModel);
  const address = parseLocalGatewayModelAddress(normalized);
  if (!address) {
    return collectLocalModelGatewayModelIds(providers).includes(normalized);
  }
  return resolveLocalGatewayProviderBinding(
    providers,
    address.modelId,
    address.providerId,
  ) !== null;
}

// info 路由附加信息挂载键（invoke 在 Response 上标记实际服务的供应商，供 served-by 响应头透出）
const SERVED_BY_KEY = Symbol('yunaLocalGatewayServedBy');

// info 执行带降级的模型请求
async function handleRoutedRequest(
  options: PinnedGatewayAppOptions,
  modelId: string,
  invoke: (providerId: string, modelId: string) => Promise<Response>,
): Promise<Response> {
  // info 显式本地分支：local-llm:<modelId> 直接进入本地适配器，不参与云端供应商候选与密钥解析
  const localModelId = parseLocalLlmModelAddress(
    normalizeLocalModelGatewayRequestedModel(modelId),
  );
  if (localModelId !== null) {
    const localAdapter = getActiveLocalLlmProviderAdapter();
    if (!localAdapter || !localAdapter.hasModel(localModelId)) {
      return buildRouteErrorResponse(options.protocol, 503, LOCAL_LLM_UNAVAILABLE_MESSAGE);
    }
    const localResponse = await invoke(LOCAL_LLM_PROVIDER_ID, localModelId);
    // 本地引擎故障对客户端只暴露统一增值功能提示，不转发底层 fault / 原始错误文本
    if (!localResponse.ok) {
      try {
        await localResponse.body?.cancel();
      } catch {
        // 取消失败不影响错误响应替换
      }
      return buildRouteErrorResponse(
        options.protocol,
        localResponse.status,
        LOCAL_LLM_UNAVAILABLE_MESSAGE,
      );
    }
    try {
      (localResponse as unknown as Record<symbol, unknown>)[SERVED_BY_KEY] = LOCAL_LLM_PROVIDER_ID;
    } catch {
      // info 冻结响应对象时跳过标记
    }
    return localResponse;
  }
  const outcome = await routeWithFailover(modelId, {
    providers: options.providers,
    failoverState: options.failoverState,
    invoke,
    isFailoverResponse,
  });
  if (outcome.kind === 'model_not_allowed') {
    return buildRouteErrorResponse(
      options.protocol,
      400,
      `Model "${modelId}" is not allowed by this gateway`,
    );
  }
  if (outcome.kind === 'unavailable') {
    return buildRouteErrorResponse(
      options.protocol,
      503,
      'All providers for the requested model are temporarily disabled',
    );
  }
  // info 透出实际服务的供应商（排查裸名锚定/降级路由；锚点状态另见设置面板网关详情）
  const servedBy = (outcome.response as unknown as Record<symbol, unknown>)[
    SERVED_BY_KEY
  ];
  if (typeof servedBy === 'string') {
    try {
      outcome.response.headers.append('x-yuna-gateway-served-by', servedBy);
    } catch {
      // info 响应头不可变（少数实现冻结）时静默跳过，不影响转发
    }
  }
  return outcome.response;
}

// info 按绑定身份构造上游调用入参（协议差异由各路由回调给定，身份头统一收口）
// info identity：已解析的会话/请求身份上下文
function buildUpstreamInvoke(
  options: PinnedGatewayAppOptions,
  spec: {
    inputFormat: 'anthropic' | 'openai' | 'openai-responses' | 'gemini';
    outputFormat: 'anthropic' | 'openai' | 'openai-responses' | 'gemini';
    streaming?: boolean;
    body: unknown;
    signal: AbortSignal;
  },
  identity: UpstreamInvokeIdentity,
) {
  return async (providerId: string, modelId: string): Promise<Response> => {
    // info 按（供应商 + 模型）查绑定行（未绑定模型无条目 → default）
    const binding = options.providers
      .find((provider) => provider.providerId === providerId)
      ?.models.find((model) => model.modelId === modelId);
    const identityHeaders = buildGatewayIdentityHeaders(
      binding?.providerIdentity,
      {
        sessionId: identity.sessionId,
        hadClientSession: identity.hadClientSession,
        requestId: identity.requestId,
        // info 会话头默认填充开关（仅 opencode-go 消费；缺省 true）
        fillSessionHeader: binding?.identityFillSession !== false,
      },
    );
    const documents = await convertGatewayRequestDocuments(spec.body, spec.signal);
    if (!documents.ok) {
      return buildRouteErrorResponse(options.protocol, 400, documents.message);
    }
    spec.body = documents.body;
    const response = await processMessage({
      params: spec.body,
      modelString: buildModelAddress(providerId, modelId),
      ...(spec.streaming !== undefined ? { streaming: spec.streaming } : {}),
      inputFormat: spec.inputFormat,
      outputFormat: spec.outputFormat,
      signal: spec.signal,
      onUsage: buildUsageRecorder(options, providerId, modelId),
      headers: {},
      identityHeaders,
      // info 本地 LLM 使用更长的首包超时阈值，避免冷启动与长推理被普通上游超时提前失败
      ...(providerId === LOCAL_LLM_PROVIDER_ID
        ? { startupTimeoutMs: resolveLocalLlmReadinessTimeoutMs() + 60_000 }
        : {}),
    });
    // info 标记实际服务的供应商（handleRoutedRequest 据此追加 served-by 响应头）
    try {
      (response as unknown as Record<symbol, unknown>)[SERVED_BY_KEY] = providerId;
    } catch {
      // info 冻结对象静默跳过
    }
    return response;
  };
}

// info 构建带鉴权的协议路由实例
function buildProtocolApi(options: PinnedGatewayAppOptions) {
  // info 统一鉴权守卫：三方言凭据均接受
  const guarded = new Elysia().use(bearer()).guard({
    as: 'scoped',
    beforeHandle: ({ bearer: bearerToken, headers, set, request }) => {
      // info Gemini 客户端使用 ?key= 传参
      const googleApiKey =
        headers['x-goog-api-key'] ??
        new URL(request.url).searchParams.get('key') ??
        undefined;
      // info 三方言凭据优先级：x-api-key > Bearer > x-goog-api-key
      const token =
        headers['x-api-key']?.trim() ||
        bearerToken?.trim() ||
        googleApiKey?.trim();
      if (!token) {
        set.status = 401;
        return buildAuthErrorResponse(
          request,
          401,
          'Unauthorized: missing credentials',
        );
      }
      if (!isSameSecret(token, options.apiKey)) {
        set.status = 403;
        return buildAuthErrorResponse(request, 403, 'Forbidden');
      }
      return undefined;
    },
  });

  switch (options.protocol) {
    case 'anthropic-messages':
      return guarded
        .post(
          '/v1/messages',
          ({ body, request, headers }) =>
            handleRoutedRequest(
              options,
              readBodyModel(body),
              buildUpstreamInvoke(
                options,
                {
                  inputFormat: 'anthropic',
                  outputFormat: 'anthropic',
                  body,
                  signal: request.signal,
                },
                buildUpstreamIdentity('anthropic', headers, body),
              ),
            ),
          { body: MessagesBodySchema },
        )
        .post(
          '/v1/messages/count_tokens',
          ({ body, status }) => {
            const modelId = readBodyModel(body);
            if (!modelId || !isModelAllowedByGateway(options.providers, modelId)) {
              return status(400, {
                type: 'error',
                error: {
                  type: 'invalid_request_error',
                  message: 'model parameter is required and must be allowed',
                },
              });
            }
            return {
              input_tokens: estimateTokenCount({
                messages: body.messages,
                system: body.system,
              }),
            };
          },
          { body: CountTokensBodySchema },
        )
        .get('/v1/models', () =>
          buildModelsResponse(options.protocol, options.providers),
        );
    case 'openai-responses':
      return guarded
        .post(
          '/v1/responses',
          ({ body, request, headers }) =>
            handleRoutedRequest(
              options,
              readBodyModel(body),
              buildUpstreamInvoke(
                options,
                {
                  inputFormat: 'openai-responses',
                  outputFormat: 'openai-responses',
                  body,
                  signal: request.signal,
                },
                buildUpstreamIdentity('openai-responses', headers, body),
              ),
            ),
          { body: ResponsesBodySchema },
        )
        .get('/v1/models', () =>
          buildModelsResponse(options.protocol, options.providers),
        );
    case 'gemini':
      return guarded
        .post(
          '/v1beta/models/*',
          ({ params, body, request, status, headers }) => {
            // info 复用 Gemini 路径解析：校验方法并判定流式
            const spec = buildGeminiRequestSpec(params['*']);
            if (!spec) {
              return status(400, {
                error: {
                  code: 400,
                  message:
                    'Invalid model path. Expected "models/{model}:{method}".',
                  status: 'INVALID_ARGUMENT',
                },
              });
            }
            // info countTokens 仅做本地估算（仍需校验模型允许）
            if (spec.method === 'countTokens') {
              if (!isModelAllowedByGateway(options.providers, spec.model)) {
                return buildRouteErrorResponse(
                  options.protocol,
                  400,
                  `Model "${spec.model}" is not allowed by this gateway`,
                );
              }
              return { totalTokens: estimateGeminiTokenCount(body) };
            }
            return handleRoutedRequest(
              options,
              spec.model,
              buildUpstreamInvoke(
                options,
                {
                  inputFormat: 'gemini',
                  outputFormat: 'gemini',
                  streaming: spec.streaming,
                  body,
                  signal: request.signal,
                },
                buildUpstreamIdentity('gemini', headers, body),
              ),
            );
          },
          { body: GeminiGenerateContentBodySchema },
        )
        .get('/v1beta/models', () =>
          buildModelsResponse(options.protocol, options.providers),
        );
    case 'openai-chat':
    default:
      return guarded
        .post(
          '/v1/chat/completions',
          ({ body, request, headers }) =>
            handleRoutedRequest(
              options,
              readBodyModel(body),
              buildUpstreamInvoke(
                options,
                {
                  inputFormat: 'openai',
                  outputFormat: 'openai',
                  body,
                  signal: request.signal,
                },
                buildUpstreamIdentity('openai', headers, body),
              ),
            ),
          { body: ChatCompletionBodySchema },
        )
        .post('/v1/completions', async ({ body, request, headers }) => {
          const built = buildChatCompletionRequestsFromCompletion(body);
          if (!built.ok) {
            return buildRouteErrorResponse(options.protocol, 400, built.message);
          }
          const invokeCompletion = (chatBody: Record<string, unknown>): Promise<Response> =>
            handleRoutedRequest(
              options,
              readBodyModel(chatBody),
              buildUpstreamInvoke(
                options,
                {
                  inputFormat: 'openai',
                  outputFormat: 'openai',
                  body: chatBody,
                  signal: request.signal,
                },
                buildUpstreamIdentity('openai', headers, chatBody),
              ),
            );
          const requestedModel = readBodyModel(built.chatBodies[0]);
          const response = await invokeCompletion(built.chatBodies[0]);
          if (!response.ok) {
            return response;
          }
          if (built.stream && response.body) {
            return new Response(
              convertChatCompletionStreamToTextCompletion(response.body, requestedModel),
              {
                status: 200,
                headers: {
                  'content-type': 'text/event-stream',
                  'cache-control': 'no-cache',
                },
              },
            );
          }
          if (built.stream) {
            return buildRouteErrorResponse(
              options.protocol,
              502,
              'empty upstream completion stream',
            );
          }
          const mergedChoices: unknown[] = [];
          let first: Record<string, unknown> | null = null;
          let current = response;
          for (let index = 0; index < built.chatBodies.length; index += 1) {
            if (index > 0) {
              current = await invokeCompletion(built.chatBodies[index]);
            }
            if (!current.ok) {
              return current;
            }
            let payload: unknown;
            try {
              payload = await current.json();
            } catch {
              return buildRouteErrorResponse(
                options.protocol,
                502,
                'invalid upstream completion response',
              );
            }
            const out = convertChatCompletionToTextCompletion(payload, requestedModel);
            if (!out) {
              return buildRouteErrorResponse(
                options.protocol,
                502,
                'invalid upstream completion response',
              );
            }
            if (first === null) {
              first = out;
            }
            const choices = Array.isArray(out.choices) ? out.choices : [];
            for (const choice of choices) {
              if (typeof choice === 'object' && choice !== null) {
                const record = choice as Record<string, unknown>;
                mergedChoices.push({
                  ...record,
                  ...(built.echo
                    ? { text: `${built.prompts[index] ?? ''}${String(record.text ?? '')}` }
                    : {}),
                  index: mergedChoices.length,
                });
              }
            }
          }
          if (!first) {
            return buildRouteErrorResponse(
              options.protocol,
              502,
              'empty upstream completion response',
            );
          }
          return Response.json(
            built.chatBodies.length === 1 && !built.echo
              ? first
              : { ...first, choices: mergedChoices },
            { status: 200 },
          );
        })
        .post('/v1/embeddings', async ({ body, request }) => {
          const record =
            typeof body === 'object' && body !== null
              ? (body as Record<string, unknown>)
              : null;
          const input = record?.input;
          const texts =
            typeof input === 'string'
              ? [input]
              : Array.isArray(input) && input.every((item) => typeof item === 'string')
                ? (input as string[])
                : null;
          if (texts === null) {
            return buildRouteErrorResponse(
              options.protocol,
              400,
              'input must be a string or an array of strings',
            );
          }
          const model =
            typeof record?.model === 'string' && record.model.length > 0
              ? record.model
              : 'local-embedding';
          try {
            const { embedTexts } = await import('../../inference/localEmbeddingProvider');
            const vectors = await embedTexts(texts, request.signal);
            return Response.json({
              object: 'list',
              data: vectors.map((embedding, index) => ({
                object: 'embedding',
                index,
                embedding,
              })),
              model,
              usage: { prompt_tokens: 0, total_tokens: 0 },
            });
          } catch {
            return buildRouteErrorResponse(
              options.protocol,
              503,
              'Embedding service unavailable',
            );
          }
        })
        .get('/v1/models', () =>
          buildModelsResponse(options.protocol, options.providers),
        );
  }
}

// info 构建固定网关 Elysia 应用
export function buildPinnedGatewayApp(options: PinnedGatewayAppOptions) {
  return new Elysia({ adapter: node() })
    .use(
      cors({
        origin: true,
        allowedHeaders: true,
        methods: ['GET', 'POST', 'OPTIONS'],
      }),
    )
    .onRequest(({ request, set }) => {
      // info 局域网开关决定来源守卫口径
      const rejection = options.lanEnabled
        ? screenLanRequestSource(request)
        : screenRequestSource(request);
      if (rejection) {
        set.status = 403;
        return {
          error: {
            message: rejection,
            type: 'invalid_request_error',
            code: 'forbidden',
          },
        };
      }
      return undefined;
    })
    .onError(gatewayErrorHandler)
    .get('/health', () => ({
      status: 'ok',
      timestamp: new Date().toISOString(),
    }))
    .get('/', () => ({
      name: 'Yuna Local Model Gateway',
      protocol: options.protocol,
      // info 裸模型名列表（与 /v1/models 口径一致；显式 providerId:modelId 地址仍可锁定路由）
      models: [
        ...new Set(options.providers.flatMap((provider) =>
          provider.models.map((model) => model.modelId),
        )),
        ...(getActiveLocalLlmProviderAdapter()?.getModelCatalog() ?? []).map(
          (model) => `${LOCAL_LLM_PROVIDER_ID}:${model.id}`,
        ),
      ],
    }))
    .use(buildProtocolApi(options));
}

// info 固定网关应用类型
export type PinnedGatewayApp = ReturnType<typeof buildPinnedGatewayApp>;
