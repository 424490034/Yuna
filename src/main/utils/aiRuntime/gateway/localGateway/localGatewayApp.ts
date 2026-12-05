// info 本地模型网关应用：按供应商优先级路由多个模型，并支持连续错误降级

import { bearer } from '@elysia/bearer';
import { cors } from '@elysia/cors';
import { node } from '@elysia/node';
import { Elysia } from 'elysia';

import {
  collectLocalModelGatewayModelIds,
  isLocalModelGatewayFailoverStatus,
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
import { recordLocalGatewayUsage } from './localGatewayUsage';
import { screenLanRequestSource } from './localGatewaySourceGuard';
import { estimateGeminiTokenCount, isSameSecret } from './localGatewayUtils';
import type { AccumulatedUsage } from '../../core/usageObserver';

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
function buildModelsResponse(
  protocol: LocalModelGatewayProtocol,
  modelIds: string[],
) {
  if (protocol === 'gemini') {
    return {
      models: modelIds.map((modelId) => ({
        name: `models/${modelId}`,
        displayName: modelId,
      })),
    };
  }
  return {
    object: 'list',
    data: modelIds.map((modelId) => ({
      id: modelId,
      object: 'model',
      created: Math.floor(Date.now() / 1000),
      owned_by: 'yuna',
    })),
  };
}

// info 提取请求体模型名
function readBodyModel(body: unknown): string {
  const model = (body as { model?: unknown } | undefined)?.model;
  return typeof model === 'string' ? model.trim() : '';
}

// info 执行带降级的模型请求
async function handleRoutedRequest(
  options: PinnedGatewayAppOptions,
  modelId: string,
  invoke: (providerId: string, modelId: string) => Promise<Response>,
): Promise<Response> {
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
  return outcome.response;
}

// info 构建带鉴权的协议路由实例
function buildProtocolApi(options: PinnedGatewayAppOptions) {
  // info 网关允许的模型名（去重）
  const modelIds = collectLocalModelGatewayModelIds(options.providers);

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
          ({ body, request }) =>
            handleRoutedRequest(options, readBodyModel(body), (providerId, modelId) =>
              processMessage({
                params: body,
                modelString: buildModelAddress(providerId, modelId),
                inputFormat: 'anthropic',
                outputFormat: 'anthropic',
                signal: request.signal,
                onUsage: buildUsageRecorder(options, providerId, modelId),
                headers: {},
              }),
            ),
          { body: MessagesBodySchema },
        )
        .post(
          '/v1/messages/count_tokens',
          ({ body, status }) => {
            const modelId = readBodyModel(body);
            if (!modelId || !modelIds.includes(modelId)) {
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
        .get('/v1/models', () => buildModelsResponse(options.protocol, modelIds));
    case 'openai-responses':
      return guarded
        .post(
          '/v1/responses',
          ({ body, request }) =>
            handleRoutedRequest(options, readBodyModel(body), (providerId, modelId) =>
              processMessage({
                params: body,
                modelString: buildModelAddress(providerId, modelId),
                inputFormat: 'openai-responses',
                outputFormat: 'openai-responses',
                signal: request.signal,
                onUsage: buildUsageRecorder(options, providerId, modelId),
                headers: {},
              }),
            ),
          { body: ResponsesBodySchema },
        )
        .get('/v1/models', () => buildModelsResponse(options.protocol, modelIds));
    case 'gemini':
      return guarded
        .post(
          '/v1beta/models/*',
          ({ params, body, request, status }) => {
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
              if (!modelIds.includes(spec.model)) {
                return buildRouteErrorResponse(
                  options.protocol,
                  400,
                  `Model "${spec.model}" is not allowed by this gateway`,
                );
              }
              return { totalTokens: estimateGeminiTokenCount(body) };
            }
            return handleRoutedRequest(options, spec.model, (providerId, modelId) =>
              processMessage({
                params: body,
                modelString: buildModelAddress(providerId, modelId),
                streaming: spec.streaming,
                inputFormat: 'gemini',
                outputFormat: 'gemini',
                signal: request.signal,
                onUsage: buildUsageRecorder(options, providerId, modelId),
                headers: {},
              }),
            );
          },
          { body: GeminiGenerateContentBodySchema },
        )
        .get('/v1beta/models', () => buildModelsResponse(options.protocol, modelIds));
    case 'openai-chat':
    default:
      return guarded
        .post(
          '/v1/chat/completions',
          ({ body, request }) =>
            handleRoutedRequest(options, readBodyModel(body), (providerId, modelId) =>
              processMessage({
                params: body,
                modelString: buildModelAddress(providerId, modelId),
                inputFormat: 'openai',
                outputFormat: 'openai',
                signal: request.signal,
                onUsage: buildUsageRecorder(options, providerId, modelId),
                headers: {},
              }),
            ),
          { body: ChatCompletionBodySchema },
        )
        .get('/v1/models', () => buildModelsResponse(options.protocol, modelIds));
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
      models: collectLocalModelGatewayModelIds(options.providers),
    }))
    .use(buildProtocolApi(options));
}

// info 固定网关应用类型
export type PinnedGatewayApp = ReturnType<typeof buildPinnedGatewayApp>;
