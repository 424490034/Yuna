import { v4 as uuidv4 } from 'uuid';
import type {
  ProtocolCompatAdapter,
  GatewayRequest,
  GatewayError,
  StreamChunk,
  AiRuntimeStreamParams,
  AiRuntimeStreamResult,
  OpenAIMessage,
  OpenAITool,
} from '../types';

// info OpenAI 协议适配器，处理 /v1/chat/completions 协议的转换
export class OpenAICompatAdapter implements ProtocolCompatAdapter {
  // info 协议类型
  public readonly protocol = 'openai' as const;

  // info 解析原始请求体为 GatewayRequest
  parseRequest(rawBody: unknown): GatewayRequest {
    const body = rawBody as {
      model: string;
      messages: OpenAIMessage[];
      tools?: OpenAITool[];
      stream?: boolean;
      temperature?: number;
      max_tokens?: number;
      top_p?: number;
      stop?: string | string[];
      user?: string;
    };

    // info 提取 system 消息
    const systemMsg = body.messages.find((m) => m.role === 'system');
    const system = systemMsg?.content as string | undefined;

    // info 过滤非 system 消息
    const messages = body.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    // info 转换工具
    const tools = body.tools?.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      inputSchema: t.function.parameters,
    }));

    // info 转换 stop 为数组
    const stop = typeof body.stop === 'string' ? [body.stop] : body.stop;

    return {
      protocol: 'openai',
      externalModel: body.model,
      messages: messages as Array<{ role: string; content: string | Array<{ type: string; [key: string]: unknown }> }>,
      tools,
      stream: body.stream ?? false,
      temperature: body.temperature,
      maxTokens: body.max_tokens,
      topP: body.top_p,
      system,
      stop,
      user: body.user,
      rawBody: body,
    };
  }

  // info 将 GatewayRequest 转为 AiRuntimeCore 入参
  async toAiRuntimeParams(req: GatewayRequest, apiKeyId: string): Promise<AiRuntimeStreamParams> {
    // info 构建系统提示
    const systemPrompt = req.system || 'You are a helpful assistant.';

    // info 提取最后一条用户消息
    const lastUserMsg = [...req.messages].reverse().find((m) => m.role === 'user');
    const userMessage = lastUserMsg?.content || '';

    // info 构建历史消息
    const contextMessages = req.messages.slice(0, -1).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    }));

    return {
      systemPrompt,
      userMessage,
      contextMessages: contextMessages.length > 0 ? contextMessages : undefined,
      tools: undefined,
      temperature: req.temperature,
      maxTokens: req.maxTokens,
      topP: req.topP,
      stop: req.stop,
      sessionId: `gateway-openai-${apiKeyId}`,
    };
  }

  // info 构建非流式响应
  buildNonStreamingResponse(result: AiRuntimeStreamResult, req: GatewayRequest): unknown {
    const id = `chatcmpl-${uuidv4().slice(0, 8)}`;

    return {
      id,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: req.externalModel,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: result.text,
          },
          finish_reason: result.finishReason || 'stop',
        },
      ],
      usage: {
        prompt_tokens: result.usage?.promptTokens || 0,
        completion_tokens: result.usage?.completionTokens || 0,
        total_tokens: (result.usage?.promptTokens || 0) + (result.usage?.completionTokens || 0),
      },
    };
  }

  // info 格式化 SSE 流
  async *formatSseStream(
    chunk$: AsyncIterable<StreamChunk>,
    req: GatewayRequest,
  ): AsyncIterable<string> {
    const id = `chatcmpl-${uuidv4().slice(0, 8)}`;
    const created = Math.floor(Date.now() / 1000);
    let isFirst = true;

    for await (const chunk of chunk$) {
      if (chunk.type === 'text-delta' && chunk.textDelta) {
        const delta = isFirst
          ? { role: 'assistant', content: chunk.textDelta }
          : { content: chunk.textDelta };

        const sseData = {
          id,
          object: 'chat.completion.chunk',
          created,
          model: req.externalModel,
          choices: [
            {
              index: 0,
              delta,
              finish_reason: null,
            },
          ],
        };

        yield `data: ${JSON.stringify(sseData)}\n\n`;
        isFirst = false;
      } else if (chunk.type === 'finish') {
        const sseData = {
          id,
          object: 'chat.completion.chunk',
          created,
          model: req.externalModel,
          choices: [
            {
              index: 0,
              delta: {},
              finish_reason: chunk.finishReason || 'stop',
            },
          ],
          usage: chunk.usage
            ? {
                prompt_tokens: chunk.usage.promptTokens,
                completion_tokens: chunk.usage.completionTokens,
                total_tokens: chunk.usage.promptTokens + chunk.usage.completionTokens,
              }
            : undefined,
        };

        yield `data: ${JSON.stringify(sseData)}\n\n`;
        yield 'data: [DONE]\n\n';
      } else if (chunk.type === 'error') {
        const sseData = {
          error: {
            message: chunk.error || 'Internal server error',
            type: 'api_error',
          },
        };
        yield `data: ${JSON.stringify(sseData)}\n\n`;
        yield 'data: [DONE]\n\n';
      }
    }
  }

  // info 格式化错误响应
  formatError(error: GatewayError): { status: number; body: unknown } {
    const typeMap: Record<string, string> = {
      invalid_request: 'invalid_request_error',
      authentication: 'authentication_error',
      rate_limit: 'rate_limit_error',
      not_found: 'invalid_request_error',
      server_error: 'api_error',
    };

    return {
      status: error.status,
      body: {
        error: {
          message: error.message,
          type: typeMap[error.type] || 'api_error',
          param: error.param || null,
          code: error.type,
        },
      },
    };
  }
}