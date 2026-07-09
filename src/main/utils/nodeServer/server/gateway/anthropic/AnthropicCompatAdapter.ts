import { v4 as uuidv4 } from 'uuid';
import type {
  ProtocolCompatAdapter,
  GatewayRequest,
  GatewayError,
  StreamChunk,
  AiRuntimeStreamParams,
  AiRuntimeStreamResult,
  AnthropicContentBlock,
} from '../types';

// info Anthropic 请求体类型
interface AnthropicRequestBody {
  model: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string | AnthropicContentBlock[] }>;
  system?: string;
  max_tokens: number;
  stream?: boolean;
  temperature?: number;
  top_p?: number;
  stop_sequences?: string[];
  metadata?: { user_id?: string };
}

// info Anthropic 协议适配器，处理 /v1/messages 协议的转换
export class AnthropicCompatAdapter implements ProtocolCompatAdapter {
  // info 协议类型
  public readonly protocol = 'anthropic' as const;

  // info 解析原始请求体为 GatewayRequest
  parseRequest(rawBody: unknown): GatewayRequest {
    const body = rawBody as AnthropicRequestBody;

    // info 转换 content blocks
    const messages = body.messages.map((m) => {
      if (typeof m.content === 'string') {
        return { role: m.role, content: m.content };
      }
      return {
        role: m.role,
        content: m.content.map((block) => {
          if (block.type === 'text') {
            return { type: 'text', text: block.text || '' };
          }
          if (block.type === 'image' && block.source) {
            return {
              type: 'image',
              image: `data:${block.source.media_type};base64,${block.source.data}`,
            };
          }
          return { type: 'text', text: '' };
        }),
      };
    });

    return {
      protocol: 'anthropic',
      externalModel: body.model,
      messages: messages as Array<{ role: string; content: string | Array<{ type: string; [key: string]: unknown }> }>,
      stream: body.stream ?? false,
      temperature: body.temperature,
      maxTokens: body.max_tokens,
      topP: body.top_p,
      system: body.system,
      stop: body.stop_sequences,
      user: body.metadata?.user_id,
      rawBody: body,
    };
  }

  // info 将 GatewayRequest 转为 AiRuntimeCore 入参
  async toAiRuntimeParams(req: GatewayRequest, apiKeyId: string): Promise<AiRuntimeStreamParams> {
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
      maxTokens: req.maxTokens || 1024,
      topP: req.topP,
      stop: req.stop,
      sessionId: `gateway-anthropic-${apiKeyId}`,
    };
  }

  // info 构建非流式响应
  buildNonStreamingResponse(result: AiRuntimeStreamResult, req: GatewayRequest): unknown {
    const id = `msg_${uuidv4().replace(/-/g, '').slice(0, 24)}`;

    return {
      id,
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'text',
          text: result.text,
        },
      ],
      model: req.externalModel,
      stop_reason: result.finishReason === 'stop' ? 'end_turn' : 'max_tokens',
      stop_sequence: null,
      usage: {
        input_tokens: result.usage?.promptTokens || 0,
        output_tokens: result.usage?.completionTokens || 0,
      },
    };
  }

  // info 格式化 SSE 流
  async *formatSseStream(
    chunk$: AsyncIterable<StreamChunk>,
    req: GatewayRequest,
  ): AsyncIterable<string> {
    const messageId = `msg_${uuidv4().replace(/-/g, '').slice(0, 24)}`;
    const contentIndex = 0;

    // info 发送 message_start
    yield `event: message_start\ndata: ${JSON.stringify({
      type: 'message_start',
      message: {
        id: messageId,
        type: 'message',
        role: 'assistant',
        content: [],
        model: req.externalModel,
      },
    })}\n\n`;

    // info 发送 content_block_start
    yield `event: content_block_start\ndata: ${JSON.stringify({
      type: 'content_block_start',
      index: contentIndex,
      content_block: {
        type: 'text',
        text: '',
      },
    })}\n\n`;

    for await (const chunk of chunk$) {
      if (chunk.type === 'text-delta' && chunk.textDelta) {
        yield `event: content_block_delta\ndata: ${JSON.stringify({
          type: 'content_block_delta',
          index: contentIndex,
          delta: {
            type: 'text_delta',
            text: chunk.textDelta,
          },
        })}\n\n`;
      } else if (chunk.type === 'finish') {
        // info 发送 content_block_stop
        yield `event: content_block_stop\ndata: ${JSON.stringify({
          type: 'content_block_stop',
          index: contentIndex,
        })}\n\n`;

        // info 发送 message_delta
        yield `event: message_delta\ndata: ${JSON.stringify({
          type: 'message_delta',
          delta: {
            stop_reason: 'end_turn',
            stop_sequence: null,
          },
          usage: chunk.usage
            ? {
                input_tokens: chunk.usage.promptTokens,
                output_tokens: chunk.usage.completionTokens,
              }
            : undefined,
        })}\n\n`;

        // info 发送 message_stop
        yield `event: message_stop\ndata: ${JSON.stringify({
          type: 'message_stop',
        })}\n\n`;
      } else if (chunk.type === 'error') {
        yield `event: error\ndata: ${JSON.stringify({
          type: 'error',
          error: {
            type: 'api_error',
            message: chunk.error || 'Internal server error',
          },
        })}\n\n`;
      }
    }
  }

  // info 格式化错误响应
  formatError(error: GatewayError): { status: number; body: unknown } {
    const typeMap: Record<string, string> = {
      invalid_request: 'invalid_request_error',
      authentication: 'authentication_error',
      rate_limit: 'rate_limit_error',
      not_found: 'not_found_error',
      server_error: 'api_error',
    };

    return {
      status: error.status,
      body: {
        type: 'error',
        error: {
          type: typeMap[error.type] || 'api_error',
          message: error.message,
        },
      },
    };
  }
}