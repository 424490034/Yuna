import { v4 as uuidv4 } from 'uuid';
import type {
  IMessageConverter,
  IStreamAdapter,
  ISseFormatter,
  GatewayRequest,
  GatewayError,
  GatewayToolDefinition,
  StreamChunk,
  AiRuntimeStreamParams,
  AiRuntimeStreamResult,
} from '../types';

// info OpenAI Responses 请求体类型
interface OpenAIResponsesBody {
  model: string;
  input: string | Array<{ role: string; content: string | Array<{ type: string; text?: string }> }>;
  instructions?: string;
  tools?: unknown[];
  stream?: boolean;
  temperature?: number;
  max_output_tokens?: number;
  top_p?: number;
  previous_response_id?: string;
  truncation?: 'auto' | 'disabled';
  metadata?: Record<string, string>;
}

// info OpenAI Responses 响应类型
interface OpenAIResponsesResponse {
  id: string;
  object: 'response';
  created_at: number;
  status: 'completed' | 'failed' | 'in_progress' | 'incomplete';
  model: string;
  output: Array<{
    type: 'message';
    id: string;
    status: 'completed' | 'in_progress' | 'incomplete';
    role: 'assistant';
    content: Array<{
      type: 'output_text';
      text: string;
      annotations: unknown[];
    }>;
  }>;
  usage: {
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
  };
}

// info OpenAI Responses 流式事件类型
type ResponsesStreamEvent =
  | { type: 'response.created'; response: OpenAIResponsesResponse }
  | { type: 'response.in_progress'; response: OpenAIResponsesResponse }
  | { type: 'response.output_item.added'; output_index: number; item: unknown }
  | { type: 'response.content_part.added'; item_id: string; output_index: number; content_index: number; part: unknown }
  | { type: 'response.output_text.delta'; item_id: string; output_index: number; content_index: number; delta: string }
  | { type: 'response.output_text.done'; item_id: string; output_index: number; content_index: number; text: string }
  | { type: 'response.output_item.done'; output_index: number; item: unknown }
  | { type: 'response.completed'; response: OpenAIResponsesResponse }
  | { type: 'error'; code: string; message: string };

// info OpenAI Responses API 适配器
export class OpenAIResponsesAdapter implements IMessageConverter, IStreamAdapter, ISseFormatter {
  // info 协议类型
  public readonly protocol = 'openai-responses' as const;

  // info 解析原始请求体为 GatewayRequest
  parseRequest(rawBody: unknown): GatewayRequest {
    const body = rawBody as OpenAIResponsesBody;

    // info 转换 input 为消息列表
    const messages: Array<{ role: string; content: string | Array<{ type: string; [key: string]: unknown }> }> = [];

    if (typeof body.input === 'string') {
      messages.push({ role: 'user', content: body.input });
    } else if (Array.isArray(body.input)) {
      for (const item of body.input) {
        // info Responses 数组可混入 function_call/function_call_output 等非消息项，仅保留带 role 的消息
        if (!item || typeof item !== 'object' || typeof item.role !== 'string') {
          continue;
        }
        messages.push({
          role: item.role,
          content: item.content,
        });
      }
    }

    // info 提取 instructions 作为 system
    const system = body.instructions;

    // info 转换工具：Responses 工具为扁平结构（name/parameters 在顶层），
    // info 兼容 Chat Completions 的嵌套 function 结构，非法项跳过
    const tools: GatewayToolDefinition[] = [];
    for (const rawTool of body.tools ?? []) {
      if (!rawTool || typeof rawTool !== 'object') continue;
      const tool = rawTool as {
        type?: string;
        name?: string;
        description?: string;
        parameters?: Record<string, unknown>;
        function?: {
          name?: string;
          description?: string;
          parameters?: Record<string, unknown>;
        };
      };
      if (tool.type !== undefined && tool.type !== 'function') continue;
      const source = tool.function ?? tool;
      const name = typeof source.name === 'string' ? source.name : '';
      if (!name) continue;
      tools.push({
        name,
        description: source.description,
        inputSchema: source.parameters ?? { type: 'object' },
      });
    }

    return {
      protocol: 'openai',
      externalModel: body.model,
      messages: messages as Array<{ role: string; content: string | Array<{ type: string; [key: string]: unknown }> }>,
      tools,
      stream: body.stream ?? false,
      temperature: body.temperature,
      maxTokens: body.max_output_tokens,
      topP: body.top_p,
      system,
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
      maxTokens: req.maxTokens,
      topP: req.topP,
      stop: req.stop,
      sessionId: `gateway-responses-${apiKeyId}`,
    };
  }

  // info 构建非流式响应
  buildNonStreamingResponse(result: AiRuntimeStreamResult, req: GatewayRequest): unknown {
    const responseId = `resp_${uuidv4().replace(/-/g, '').slice(0, 24)}`;
    const msgId = `msg_${uuidv4().replace(/-/g, '').slice(0, 24)}`;

    const response: OpenAIResponsesResponse = {
      id: responseId,
      object: 'response',
      created_at: Math.floor(Date.now() / 1000),
      status: 'completed',
      model: req.externalModel,
      output: [
        {
          type: 'message',
          id: msgId,
          status: 'completed',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: result.text,
              annotations: [],
            },
          ],
        },
      ],
      usage: {
        input_tokens: result.usage?.promptTokens || 0,
        output_tokens: result.usage?.completionTokens || 0,
        total_tokens: (result.usage?.promptTokens || 0) + (result.usage?.completionTokens || 0),
      },
    };

    return response;
  }

  // info 格式化 SSE 流
  async *formatSseStream(
    chunk$: AsyncIterable<StreamChunk>,
    req: GatewayRequest,
  ): AsyncIterable<string> {
    const responseId = `resp_${uuidv4().replace(/-/g, '').slice(0, 24)}`;
    const msgId = `msg_${uuidv4().replace(/-/g, '').slice(0, 24)}`;
    const created = Math.floor(Date.now() / 1000);

    // info 发送 response.created
    const createdEvent: ResponsesStreamEvent = {
      type: 'response.created',
      response: {
        id: responseId,
        object: 'response',
        created_at: created,
        status: 'in_progress',
        model: req.externalModel,
        output: [],
        usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      },
    };
    yield `event: ${createdEvent.type}\ndata: ${JSON.stringify(createdEvent)}\n\n`;

    // info 发送 response.output_item.added
    const itemAddedEvent: ResponsesStreamEvent = {
      type: 'response.output_item.added',
      output_index: 0,
      item: { type: 'message', id: msgId, status: 'in_progress', role: 'assistant', content: [] },
    };
    yield `event: ${itemAddedEvent.type}\ndata: ${JSON.stringify(itemAddedEvent)}\n\n`;

    // info 发送 response.content_part.added
    const contentAddedEvent: ResponsesStreamEvent = {
      type: 'response.content_part.added',
      item_id: msgId,
      output_index: 0,
      content_index: 0,
      part: { type: 'output_text', text: '', annotations: [] },
    };
    yield `event: ${contentAddedEvent.type}\ndata: ${JSON.stringify(contentAddedEvent)}\n\n`;

    for await (const chunk of chunk$) {
      if (chunk.type === 'text-delta' && chunk.textDelta) {
        const deltaEvent: ResponsesStreamEvent = {
          type: 'response.output_text.delta',
          item_id: msgId,
          output_index: 0,
          content_index: 0,
          delta: chunk.textDelta,
        };
        yield `event: ${deltaEvent.type}\ndata: ${JSON.stringify(deltaEvent)}\n\n`;
      } else if (chunk.type === 'finish') {
        // info 发送 response.output_text.done
        const textDoneEvent: ResponsesStreamEvent = {
          type: 'response.output_text.done',
          item_id: msgId,
          output_index: 0,
          content_index: 0,
          text: '',
        };
        yield `event: ${textDoneEvent.type}\ndata: ${JSON.stringify(textDoneEvent)}\n\n`;

        // info 发送 response.output_item.done
        const itemDoneEvent: ResponsesStreamEvent = {
          type: 'response.output_item.done',
          output_index: 0,
          item: { type: 'message', id: msgId, status: 'completed', role: 'assistant', content: [] },
        };
        yield `event: ${itemDoneEvent.type}\ndata: ${JSON.stringify(itemDoneEvent)}\n\n`;

        // info 发送 response.completed
        const completedEvent: ResponsesStreamEvent = {
          type: 'response.completed',
          response: {
            id: responseId,
            object: 'response',
            created_at: created,
            status: 'completed',
            model: req.externalModel,
            output: [],
            usage: chunk.usage
              ? {
                  input_tokens: chunk.usage.promptTokens,
                  output_tokens: chunk.usage.completionTokens,
                  total_tokens: chunk.usage.promptTokens + chunk.usage.completionTokens,
                }
              : { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
          },
        };
        yield `event: ${completedEvent.type}\ndata: ${JSON.stringify(completedEvent)}\n\n`;
      } else if (chunk.type === 'error') {
        const errorEvent: ResponsesStreamEvent = {
          type: 'error',
          code: 'server_error',
          message: chunk.error || 'Internal server error',
        };
        yield `event: ${errorEvent.type}\ndata: ${JSON.stringify(errorEvent)}\n\n`;
      }
    }
  }

  // info 格式化错误响应
  formatError(error: GatewayError): { status: number; body: unknown } {
    return {
      status: error.status,
      body: {
        type: 'error',
        error: {
          type: error.type,
          message: error.message,
        },
      },
    };
  }
}