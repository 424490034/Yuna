// info 本地模型网关应用：按网关固定底层供应商 + 模型，仅暴露所选入站协议路径

import { bearer } from '@elysia/bearer';
import { cors } from '@elysia/cors';
import { node } from '@elysia/node';
import { Elysia } from 'elysia';

import type { LocalModelGatewayProtocol } from '../../../../../shared/ide/localModelGateway';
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
import { screenLanRequestSource } from './localGatewaySourceGuard';
import { estimateGeminiTokenCount, isSameSecret } from './localGatewayUtils';

// info 固定网关应用入参
export interface PinnedGatewayAppOptions {
  // info 底层供应商账户 id
  providerId: string;
  // info 底层模型 id
  modelId: string;
  // info 入站协议
  protocol: LocalModelGatewayProtocol;
  // info 本网关独立 API Key
  apiKey: string;
  // info 是否允许局域网访问
  lanEnabled: boolean;
}

// info 固定模型地址（providerId:modelId）
function buildPinnedModelAddress(options: PinnedGatewayAppOptions): string {
  return `${options.providerId}:${options.modelId}`;
}

// info 构建带鉴权的协议路由实例
function buildProtocolApi(options: PinnedGatewayAppOptions) {
  // info 固定模型地址（忽略客户端传入的 model 字段）
  const pinnedModelAddress = buildPinnedModelAddress(options);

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
            processMessage({
              params: body,
              modelString: pinnedModelAddress,
              inputFormat: 'anthropic',
              outputFormat: 'anthropic',
              signal: request.signal,
              // info 不透传客户端 provider-key 头，确保固定底层供应商
              headers: {},
            }),
          { body: MessagesBodySchema },
        )
        .post(
          '/v1/messages/count_tokens',
          ({ body, status }) => {
            // info 与全局网关一致：缺失 model 视为客户端参数错误
            if (!body.model) {
              return status(400, {
                type: 'error',
                error: {
                  type: 'invalid_request_error',
                  message: 'model parameter is required',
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
        .get('/v1/models', () => buildPinnedModelsResponse(options));
    case 'openai-responses':
      return guarded
        .post(
          '/v1/responses',
          ({ body, request }) =>
            processMessage({
              params: body,
              modelString: pinnedModelAddress,
              inputFormat: 'openai-responses',
              outputFormat: 'openai-responses',
              signal: request.signal,
              headers: {},
            }),
          { body: ResponsesBodySchema },
        )
        .get('/v1/models', () => buildPinnedModelsResponse(options));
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
            // info countTokens 仅做本地估算
            if (spec.method === 'countTokens') {
              return { totalTokens: estimateGeminiTokenCount(body) };
            }
            return processMessage({
              params: body,
              modelString: pinnedModelAddress,
              streaming: spec.streaming,
              inputFormat: 'gemini',
              outputFormat: 'gemini',
              signal: request.signal,
              headers: {},
            });
          },
          { body: GeminiGenerateContentBodySchema },
        )
        .get('/v1beta/models', () => ({
          models: [
            {
              name: `models/${options.modelId}`,
              displayName: options.modelId,
            },
          ],
        }));
    case 'openai-chat':
    default:
      return guarded
        .post(
          '/v1/chat/completions',
          ({ body, request }) =>
            processMessage({
              params: body,
              modelString: pinnedModelAddress,
              inputFormat: 'openai',
              outputFormat: 'openai',
              signal: request.signal,
              headers: {},
            }),
          { body: ChatCompletionBodySchema },
        )
        .get('/v1/models', () => buildPinnedModelsResponse(options));
  }
}

// info 固定模型的 OpenAI 模型列表响应
function buildPinnedModelsResponse(options: PinnedGatewayAppOptions) {
  return {
    object: 'list',
    data: [
      {
        id: options.modelId,
        object: 'model',
        created: Math.floor(Date.now() / 1000),
        owned_by: options.providerId,
      },
    ],
  };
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
    }))
    .use(buildProtocolApi(options));
}

// info 固定网关应用类型
export type PinnedGatewayApp = ReturnType<typeof buildPinnedGatewayApp>;
