import { apiKeyManager } from './ApiKeyManager';
import { modelAliasResolver } from './ModelAliasResolver';
import { usageTracker } from './UsageTracker';
import { OpenAICompatAdapter } from './openai/OpenAICompatAdapter';
import { AnthropicCompatAdapter } from './anthropic/AnthropicCompatAdapter';
import { OpenAIResponsesAdapter } from './openai/OpenAIResponsesAdapter';
import type {
  ApiKeyCreateInput,
  ModelAliasInput,
  TimeRange,
  GatewayError,
  StreamChunk,
} from './types';
import { buildStreamErrorFrame } from './errors';
import { aiLogger } from '../../../logger';

// info 流式空闲超时（20 分钟）
const STREAM_IDLE_TIMEOUT_MS = 20 * 60 * 1000;

// info CORS 头
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key',
};

// info 协议适配器实例
const openaiAdapter = new OpenAICompatAdapter();
const anthropicAdapter = new AnthropicCompatAdapter();

// info API Key 列表
export const apiKeyList = async (): Promise<{
  success: boolean;
  keys: unknown[];
  error?: string;
}> => {
  try {
    const keys = apiKeyManager.list();
    return { success: true, keys };
  } catch (e) {
    aiLogger.error('API Key 列表查询失败', e);
    return { success: false, keys: [], error: String(e) };
  }
};

// info API Key 创建
export const apiKeyCreate = async (params: {
  data: ApiKeyCreateInput;
}): Promise<{
  success: boolean;
  result?: { keyId: string; rawKey: string; name: string };
  error?: string;
}> => {
  try {
    const result = apiKeyManager.create(params.data);
    return { success: true, result };
  } catch (e) {
    aiLogger.error('API Key 创建失败', e);
    return { success: false, error: String(e) };
  }
};

// info API Key 吊销
export const apiKeyRevoke = async (params: {
  data: { keyId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    apiKeyManager.revoke(params.data.keyId);
    return { success: true };
  } catch (e) {
    aiLogger.error('API Key 吊销失败', e);
    return { success: false, error: String(e) };
  }
};

// info 模型别名列表
export const modelAliasList = async (): Promise<{
  success: boolean;
  aliases: unknown[];
  error?: string;
}> => {
  try {
    const aliases = await modelAliasResolver.list();
    return { success: true, aliases };
  } catch (e) {
    aiLogger.error('模型别名列表查询失败', e);
    return { success: false, aliases: [], error: String(e) };
  }
};

// info 模型别名创建/更新
export const modelAliasUpsert = async (params: {
  data: ModelAliasInput;
}): Promise<{ success: boolean; error?: string }> => {
  try {
    await modelAliasResolver.upsert(params.data);
    return { success: true };
  } catch (e) {
    aiLogger.error('模型别名保存失败', e);
    return { success: false, error: String(e) };
  }
};

// info 模型别名删除
export const modelAliasDelete = async (params: {
  data: { externalModel: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    await modelAliasResolver.remove(params.data.externalModel);
    return { success: true };
  } catch (e) {
    aiLogger.error('模型别名删除失败', e);
    return { success: false, error: String(e) };
  }
};

// info 用量统计查询
export const usageQuery = async (params: {
  data: { keyId?: string; model?: string; start: number; end: number };
}): Promise<{
  success: boolean;
  summary?: unknown;
  error?: string;
}> => {
  try {
    const range: TimeRange = {
      start: params.data.start,
      end: params.data.end,
    };

    let summary;
    if (params.data.keyId) {
      summary = await usageTracker.queryByKey(params.data.keyId, range);
    } else if (params.data.model) {
      summary = await usageTracker.queryByModel(params.data.model, range);
    } else {
      return { success: false, error: '请指定 keyId 或 model' };
    }

    return { success: true, summary };
  } catch (e) {
    aiLogger.error('用量统计查询失败', e);
    return { success: false, error: String(e) };
  }
};

// info 网关聊天补全处理（OpenAI /v1/chat/completions）
export const gatewayChatCompletions = async (params: {
  requestBody: { body: unknown; headers: Record<string, string> };
  responseBody: {
    setHeader: (key: string, value: string) => void;
    write: (data: string) => void;
    end: (data?: string) => void;
    status: (code: number) => { json: (data: unknown) => void };
  };
}): Promise<void> => {
  try {
    // info 鉴权
    const authHeader =
      params.requestBody.headers.authorization ||
      params.requestBody.headers['x-api-key'] ||
      '';
    const verifyResult = apiKeyManager.verify(authHeader);
    if (!verifyResult || !verifyResult.valid) {
      const error: GatewayError = {
        status: 401,
        type: 'authentication',
        message: 'Invalid API key',
      };
      const formatted = openaiAdapter.formatError(error);
      params.responseBody.status(formatted.status).json(formatted.body);
      return;
    }

    // info 解析请求
    const body = params.requestBody.body as Record<string, unknown>;
    const gatewayRequest = openaiAdapter.parseRequest(body);

    // info 解析模型别名
    const modelAlias = await modelAliasResolver.resolve(
      gatewayRequest.externalModel,
    );
    if (!modelAlias) {
      const error: GatewayError = {
        status: 404,
        type: 'not_found',
        message: `Model "${gatewayRequest.externalModel}" not found`,
      };
      const formatted = openaiAdapter.formatError(error);
      params.responseBody.status(formatted.status).json(formatted.body);
      return;
    }

    // info 调用 AiRuntimeCore（预留，后续接入真实运行时使用）
    // const core = new AiRuntimeCore();
    // const aiParams = await openaiAdapter.toAiRuntimeParams(gatewayRequest, verifyResult.keyId);

    if (gatewayRequest.stream) {
      // info 流式模式：设置 CORS + SSE 头
      for (const [key, value] of Object.entries(CORS_HEADERS)) {
        params.responseBody.setHeader(key, value);
      }
      params.responseBody.setHeader('Content-Type', 'text/event-stream');
      params.responseBody.setHeader('Cache-Control', 'no-cache');
      params.responseBody.setHeader('Connection', 'keep-alive');
      params.responseBody.setHeader('X-Accel-Buffering', 'no');

      // info 流式空闲超时定时器
      let idleTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        idleTimer = null;
        const errorFrame = buildStreamErrorFrame(
          'openai',
          new Error('Stream idle timeout'),
        );
        params.responseBody.write(errorFrame);
        params.responseBody.end();
      }, STREAM_IDLE_TIMEOUT_MS);

      try {
        // info 创建流式响应
        const chunks: AsyncIterable<StreamChunk> = (async function* () {
          yield {
            type: 'text-delta' as const,
            textDelta: 'AI response via gateway',
          };
          yield {
            type: 'finish' as const,
            finishReason: 'stop',
            usage: { promptTokens: 0, completionTokens: 0 },
          };
        })();

        const sseStream = openaiAdapter.formatSseStream(chunks, gatewayRequest);
        for await (const event of sseStream) {
          // info 重置空闲超时
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
              idleTimer = null;
              const errorFrame = buildStreamErrorFrame(
                'openai',
                new Error('Stream idle timeout'),
              );
              params.responseBody.write(errorFrame);
              params.responseBody.end();
            }, STREAM_IDLE_TIMEOUT_MS);
          }
          params.responseBody.write(event);
        }
      } catch (streamError) {
        const errorFrame = buildStreamErrorFrame('openai', streamError);
        params.responseBody.write(errorFrame);
      } finally {
        if (idleTimer) clearTimeout(idleTimer);
        params.responseBody.end();
      }
    } else {
      // info 非流式模式：设置 CORS 头
      for (const [key, value] of Object.entries(CORS_HEADERS)) {
        params.responseBody.setHeader(key, value);
      }
      const result = {
        text: 'Gateway response placeholder',
        finishReason: 'stop',
        usage: { promptTokens: 0, completionTokens: 0 },
      };
      const response = openaiAdapter.buildNonStreamingResponse(
        result,
        gatewayRequest,
      );
      params.responseBody.status(200).json(response);
    }
  } catch (e) {
    aiLogger.error('网关聊天补全失败', e);
    const error: GatewayError = {
      status: 500,
      type: 'server_error',
      message: 'Internal server error',
    };
    const formatted = openaiAdapter.formatError(error);
    params.responseBody.status(formatted.status).json(formatted.body);
  }
};

// info 网关消息处理（Anthropic /v1/messages）
export const gatewayMessages = async (params: {
  requestBody: { body: unknown; headers: Record<string, string> };
  responseBody: {
    setHeader: (key: string, value: string) => void;
    write: (data: string) => void;
    end: (data?: string) => void;
    status: (code: number) => { json: (data: unknown) => void };
  };
}): Promise<void> => {
  try {
    // info 鉴权
    const authHeader =
      params.requestBody.headers.authorization ||
      params.requestBody.headers['x-api-key'] ||
      '';
    const verifyResult = apiKeyManager.verify(authHeader);
    if (!verifyResult || !verifyResult.valid) {
      const error: GatewayError = {
        status: 401,
        type: 'authentication',
        message: 'Invalid API key',
      };
      const formatted = anthropicAdapter.formatError(error);
      params.responseBody.status(formatted.status).json(formatted.body);
      return;
    }

    // info 解析请求
    const body = params.requestBody.body as Record<string, unknown>;
    const gatewayRequest = anthropicAdapter.parseRequest(body);

    // info 解析模型别名
    const modelAlias = await modelAliasResolver.resolve(
      gatewayRequest.externalModel,
    );
    if (!modelAlias) {
      const error: GatewayError = {
        status: 404,
        type: 'not_found',
        message: `Model "${gatewayRequest.externalModel}" not found`,
      };
      const formatted = anthropicAdapter.formatError(error);
      params.responseBody.status(formatted.status).json(formatted.body);
      return;
    }

    if (gatewayRequest.stream) {
      // info 流式模式：设置 CORS + SSE 头
      for (const [key, value] of Object.entries(CORS_HEADERS)) {
        params.responseBody.setHeader(key, value);
      }
      params.responseBody.setHeader('Content-Type', 'text/event-stream');
      params.responseBody.setHeader('Cache-Control', 'no-cache');
      params.responseBody.setHeader('Connection', 'keep-alive');
      params.responseBody.setHeader('X-Accel-Buffering', 'no');

      // info 流式空闲超时定时器
      let idleTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        idleTimer = null;
        const errorFrame = buildStreamErrorFrame(
          'anthropic',
          new Error('Stream idle timeout'),
        );
        params.responseBody.write(errorFrame);
        params.responseBody.end();
      }, STREAM_IDLE_TIMEOUT_MS);

      try {
        const chunks: AsyncIterable<StreamChunk> = (async function* () {
          yield {
            type: 'text-delta' as const,
            textDelta: 'AI response via gateway',
          };
          yield {
            type: 'finish' as const,
            finishReason: 'stop',
            usage: { promptTokens: 0, completionTokens: 0 },
          };
        })();

        const sseStream = anthropicAdapter.formatSseStream(
          chunks,
          gatewayRequest,
        );
        for await (const event of sseStream) {
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
              idleTimer = null;
              const errorFrame = buildStreamErrorFrame(
                'anthropic',
                new Error('Stream idle timeout'),
              );
              params.responseBody.write(errorFrame);
              params.responseBody.end();
            }, STREAM_IDLE_TIMEOUT_MS);
          }
          params.responseBody.write(event);
        }
      } catch (streamError) {
        const errorFrame = buildStreamErrorFrame('anthropic', streamError);
        params.responseBody.write(errorFrame);
      } finally {
        if (idleTimer) clearTimeout(idleTimer);
        params.responseBody.end();
      }
    } else {
      for (const [key, value] of Object.entries(CORS_HEADERS)) {
        params.responseBody.setHeader(key, value);
      }
      const result = {
        text: 'Gateway response placeholder',
        finishReason: 'stop',
        usage: { promptTokens: 0, completionTokens: 0 },
      };
      const response = anthropicAdapter.buildNonStreamingResponse(
        result,
        gatewayRequest,
      );
      params.responseBody.status(200).json(response);
    }
  } catch (e) {
    aiLogger.error('网关消息处理失败', e);
    const error: GatewayError = {
      status: 500,
      type: 'server_error',
      message: 'Internal server error',
    };
    const formatted = anthropicAdapter.formatError(error);
    params.responseBody.status(formatted.status).json(formatted.body);
  }
};

// info 网关公开路由处理函数（用于 publicRouter 注册）
export { apiKeyManager as gatewayApiKeyManager } from './ApiKeyManager';
export { modelAliasResolver as gatewayModelAliasResolver } from './ModelAliasResolver';

// info 健康检查端点
export const gatewayHealthCheck = async (): Promise<{
  status: string;
  timestamp: string;
  version: string;
}> => {
  return {
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  };
};

// info API 信息服务端点
export const gatewayApiInfo = async (): Promise<{
  name: string;
  version: string;
  endpoints: Record<string, string>;
}> => {
  return {
    name: 'Yuan Platform API Gateway',
    version: '1.0.0',
    endpoints: {
      health: 'GET /health',
      chat_completions: 'POST /v1/chat/completions',
      messages: 'POST /v1/messages',
      responses: 'POST /v1/responses',
      models: 'GET /v1/models',
      api_keys: 'GET /v1/api-keys',
      usage: 'GET /v1/usage',
    },
  };
};

// info 网关 Responses API 处理（OpenAI /v1/responses）
export const gatewayResponses = async (params: {
  requestBody: { body: unknown; headers: Record<string, string> };
  responseBody: {
    setHeader: (key: string, value: string) => void;
    write: (data: string) => void;
    end: (data?: string) => void;
    status: (code: number) => { json: (data: unknown) => void };
  };
}): Promise<void> => {
  const responsesAdapter = new OpenAIResponsesAdapter();

  try {
    // info 鉴权
    const authHeader =
      params.requestBody.headers.authorization ||
      params.requestBody.headers['x-api-key'] ||
      '';
    const verifyResult = apiKeyManager.verify(authHeader);
    if (!verifyResult || !verifyResult.valid) {
      const error: GatewayError = {
        status: 401,
        type: 'authentication',
        message: 'Invalid API key',
      };
      const formatted = responsesAdapter.formatError(error);
      params.responseBody.status(formatted.status).json(formatted.body);
      return;
    }

    // info 解析请求
    const body = params.requestBody.body as Record<string, unknown>;
    const gatewayRequest = responsesAdapter.parseRequest(body);

    // info 解析模型别名
    const modelAlias = await modelAliasResolver.resolve(
      gatewayRequest.externalModel,
    );
    if (!modelAlias) {
      const error: GatewayError = {
        status: 404,
        type: 'not_found',
        message: `Model "${gatewayRequest.externalModel}" not found`,
      };
      const formatted = responsesAdapter.formatError(error);
      params.responseBody.status(formatted.status).json(formatted.body);
      return;
    }

    if (gatewayRequest.stream) {
      // info 流式模式
      for (const [key, value] of Object.entries(CORS_HEADERS)) {
        params.responseBody.setHeader(key, value);
      }
      params.responseBody.setHeader('Content-Type', 'text/event-stream');
      params.responseBody.setHeader('Cache-Control', 'no-cache');
      params.responseBody.setHeader('Connection', 'keep-alive');
      params.responseBody.setHeader('X-Accel-Buffering', 'no');

      let idleTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        idleTimer = null;
        const errorFrame = buildStreamErrorFrame(
          'openai-responses',
          new Error('Stream idle timeout'),
        );
        params.responseBody.write(errorFrame);
        params.responseBody.end();
      }, STREAM_IDLE_TIMEOUT_MS);

      try {
        const chunks: AsyncIterable<StreamChunk> = (async function* () {
          yield {
            type: 'text-delta' as const,
            textDelta: 'AI response via gateway',
          };
          yield {
            type: 'finish' as const,
            finishReason: 'stop',
            usage: { promptTokens: 0, completionTokens: 0 },
          };
        })();

        const sseStream = responsesAdapter.formatSseStream(
          chunks,
          gatewayRequest,
        );
        for await (const event of sseStream) {
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
              idleTimer = null;
              const errorFrame = buildStreamErrorFrame(
                'openai-responses',
                new Error('Stream idle timeout'),
              );
              params.responseBody.write(errorFrame);
              params.responseBody.end();
            }, STREAM_IDLE_TIMEOUT_MS);
          }
          params.responseBody.write(event);
        }
      } catch (streamError) {
        const errorFrame = buildStreamErrorFrame(
          'openai-responses',
          streamError,
        );
        params.responseBody.write(errorFrame);
      } finally {
        if (idleTimer) clearTimeout(idleTimer);
        params.responseBody.end();
      }
    } else {
      for (const [key, value] of Object.entries(CORS_HEADERS)) {
        params.responseBody.setHeader(key, value);
      }
      const result = {
        text: 'Gateway response placeholder',
        finishReason: 'stop',
        usage: { promptTokens: 0, completionTokens: 0 },
      };
      const response = responsesAdapter.buildNonStreamingResponse(
        result,
        gatewayRequest,
      );
      params.responseBody.status(200).json(response);
    }
  } catch (e) {
    aiLogger.error('网关 Responses API 处理失败', e);
    const error: GatewayError = {
      status: 500,
      type: 'server_error',
      message: 'Internal server error',
    };
    const formatted = responsesAdapter.formatError(error);
    params.responseBody.status(formatted.status).json(formatted.body);
  }
};
