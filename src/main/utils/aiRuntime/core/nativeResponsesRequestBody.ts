import type {
  LanguageModelV3CallOptions,
  LanguageModelV3Prompt,
} from '@ai-sdk/provider';
import { toOpenAiTools, toImageUrl, isReasoningModelFixedTemperature } from './nativeRequestBody';
// info 端点思考密文能力（include 枚举门控，未知端点不带）
import { resolveModelCapabilities } from './modelCapabilities';

// info 将工具返回输出转为 Responses API 可接收的字符串
function stringifyToolOutput(output: unknown): string {
  if (!output || typeof output !== 'object') {
    return String(output ?? '');
  }

  const record = output as {
    type?: string;
    value?: unknown;
    text?: string;
  };

  if (record.type === 'text' || record.type === 'error-text') {
    return String(record.value ?? '');
  }

  if (record.type === 'json' || record.type === 'error-json') {
    return JSON.stringify(record.value ?? null);
  }

  if (record.type === 'content' && Array.isArray(record.value)) {
    return record.value
      .map((item) => {
        if (!item || typeof item !== 'object') {
          return String(item ?? '');
        }
        const contentItem = item as { type?: string; text?: string };
        return contentItem.type === 'text'
          ? (contentItem.text ?? '')
          : JSON.stringify(item);
      })
      .join('\n');
  }

  if (typeof record.text === 'string') {
    return record.text;
  }

  return JSON.stringify(output);
}

// info 将未知工具输入转为 JSON 字符串
function stringifyToolInput(input: unknown): string {
  return typeof input === 'string' ? input : JSON.stringify(input ?? {});
}

// info 提取 message 中的纯文本内容
function readTextParts(
  content: Array<{ type: string; text?: string }>,
  partType: string,
): string {
  return content
    .filter((part) => part.type === partType && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('\n');
}

/**
 * 从 reasoning part 的签名槽解析 Responses 思考输入项：
 * 签名槽存的是思考项整项 JSON（含 id/encrypted_content，流式捕获时写入）；
 * 非 JSON（Anthropic 签名）或 type 非 reasoning 的一律跳过——不构造端点可能拒绝的残缺思考项。
 */
function parseReasoningInputItem(
  part: unknown,
): Record<string, unknown> | undefined {
  const options = (part as { providerOptions?: unknown }).providerOptions as
    | Record<string, Record<string, unknown>>
    | undefined;
  const signature = options?.anthropic?.signature;
  if (typeof signature !== 'string' || !signature) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(signature);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    const record = parsed as Record<string, unknown>;
    if (record.type !== 'reasoning') {
      return undefined;
    }
    return record;
  } catch {
    return undefined;
  }
}

// info 将 V3 prompt 转为 Responses API instructions 与 input
// info replayReasoningItems：端点声明支持 reasoning 输入项（requestsReasoningEncryptedContent）才回放，
// info 未声明端点不认识该输入形态，回放会被拒（等效按端点过滤思考历史）
export function toResponsesInput(
  prompt: LanguageModelV3Prompt,
  options?: { replayReasoningItems?: boolean },
): {
  instructions?: string;
  input: Array<Record<string, unknown>>;
} {
  const instructions: string[] = [];
  const input: Array<Record<string, unknown>> = [];
  const replayReasoningItems = options?.replayReasoningItems === true;

  for (const message of prompt) {
    if (message.role === 'system') {
      if (message.content.trim()) {
        instructions.push(message.content);
      }
      continue;
    }

    if (message.role === 'user') {
      // info 多模态支持：文本 → input_text，图片 file part → input_image
      // info 此前仅提取文本，图片被静默丢弃导致视觉请求失效
      const content: Array<Record<string, unknown>> = [];
      const text = readTextParts(message.content, 'text');
      if (text) {
        content.push({ type: 'input_text', text });
      }
      for (const part of message.content) {
        if (part.type === 'file' && part.mediaType.startsWith('image/')) {
          content.push({
            type: 'input_image',
            image_url: toImageUrl(part.data, part.mediaType),
          });
        }
      }
      if (content.length > 0) {
        input.push({ role: 'user', content });
      }
      continue;
    }

    if (message.role === 'assistant') {
      // info 思考项回放：整项 JSON 签名重建 reasoning 输入项，置于该响应消息之前；
      // info 端点未声明密文能力则整体不回放（防切换端点后被不认识的输入形态拒绝）
      if (replayReasoningItems) {
        for (const part of message.content) {
          if (part.type !== 'reasoning') {
            continue;
          }
          const reasoningItem = parseReasoningInputItem(part);
          if (reasoningItem) {
            input.push(reasoningItem);
          }
        }
      }

      const text = readTextParts(message.content, 'text');
      if (text) {
        input.push({
          role: 'assistant',
          content: [{ type: 'output_text', text }],
        });
      }

      for (const part of message.content) {
        if (part.type !== 'tool-call') {
          continue;
        }

        input.push({
          type: 'function_call',
          call_id: part.toolCallId,
          name: part.toolName,
          arguments: stringifyToolInput(part.input),
        });
      }
      continue;
    }

    if (message.role === 'tool') {
      for (const part of message.content) {
        if (part.type !== 'tool-result') {
          continue;
        }

        input.push({
          type: 'function_call_output',
          call_id: part.toolCallId,
          output: stringifyToolOutput(part.output),
        });
      }
    }
  }

  return {
    instructions: instructions.length > 0 ? instructions.join('\n\n') : undefined,
    input,
  };
}

// info 将 V3 function tools 转为 Responses API function tools
export function toResponsesTools(
  tools: LanguageModelV3CallOptions['tools'],
): Array<Record<string, unknown>> {
  if (!tools || tools.length === 0) {
    return [];
  }

  const openAiTools = toOpenAiTools(tools).filter((tool) => tool.type === 'function');
  return openAiTools.map((tool) => {
    const fn = tool.function as {
      name?: string;
      description?: string;
      parameters?: unknown;
    };

    return {
      type: 'function',
      name: fn.name ?? '',
      description: fn.description ?? '',
      parameters: fn.parameters ?? {},
      strict: true,
    };
  });
}

// info 将 V3 tool choice 转为 Responses tool_choice
function toResponsesToolChoice(
  toolChoice: LanguageModelV3CallOptions['toolChoice'],
): string | Record<string, unknown> | undefined {
  if (!toolChoice) {
    return undefined;
  }

  if (toolChoice.type === 'tool') {
    return {
      type: 'function',
      name: toolChoice.toolName,
    };
  }

  return toolChoice.type;
}

// info 将 V3 response format 转为 Responses text format
function toResponsesTextFormat(
  responseFormat: LanguageModelV3CallOptions['responseFormat'],
): Record<string, unknown> | undefined {
  if (!responseFormat || responseFormat.type === 'text') {
    return undefined;
  }

  if (responseFormat.schema) {
    return {
      format: {
        type: 'json_schema',
        name: responseFormat.name ?? 'response',
        description: responseFormat.description,
        schema: responseFormat.schema,
      },
    };
  }

  return {
    format: {
      type: 'json_object',
    },
  };
}

// info 构建 OpenAI Responses API 请求体
// info vendorId 用于端点能力判定（思考密文 include 门控，缺省按无 vendor 处理）
export function buildResponsesBody(
  modelId: string,
  options: LanguageModelV3CallOptions,
  stream: boolean,
  vendorId?: string,
): Record<string, unknown> {
  // info 端点思考密文能力（include 门控 + 请求侧思考项回放门控，同一个「端点认识 reasoning 项」声明）
  const capabilities = resolveModelCapabilities(modelId, vendorId ?? '');
  const { instructions, input } = toResponsesInput(options.prompt, {
    replayReasoningItems: capabilities.requestsReasoningEncryptedContent === true,
  });
  const body: Record<string, unknown> = {
    model: modelId,
    input,
    stream,
    // info 关闭服务端留存（codexOAuthAdapter store:false）：官方 Responses API
    // info store 默认 true 会在服务端保留输入输出副本
    store: false,
  };

  // info 端点声明支持思考密文时携带 include：流式捕获密文 → 落库签名槽 → 后续轮次重建思考项回放
  if (capabilities.requestsReasoningEncryptedContent === true) {
    body.include = ['reasoning.encrypted_content'];
  }

  if (instructions) {
    body.instructions = instructions;
  }

  const tools = toResponsesTools(options.tools);
  if (tools.length > 0) {
    body.tools = tools;
  }

  if (options.temperature !== undefined) {
    // info o 系/GPT-5 推理模型在 Responses API 上不接受 temperature 参数（强制 1 也拒绝，须整体移除）；
    // info 非 0-2 钳位保持既有语义（此前 Math.min(…, 1) 限制上限导致高温度请求被静默改写）
    if (!isReasoningModelFixedTemperature(modelId)) {
      body.temperature = options.temperature;
    }
  }

  if (options.topP !== undefined) {
    body.top_p = options.topP;
  }

  // info 推理力度透传（Responses API: reasoning.effort），来源与 chat/completions 一致：
  // info providerOptions.openai.reasoningEffort
  const providerOptions = options.providerOptions as
    | Record<string, Record<string, unknown>>
    | undefined;
  const reasoningEffort = providerOptions?.openai?.reasoningEffort;
  if (typeof reasoningEffort === 'string' && reasoningEffort) {
    body.reasoning = { effort: reasoningEffort };
  }

  if (options.maxOutputTokens !== undefined) {
    body.max_output_tokens = options.maxOutputTokens;
  }

  if (options.stopSequences && options.stopSequences.length > 0) {
    body.stop = options.stopSequences;
  }

  const toolChoice = toResponsesToolChoice(options.toolChoice);
  if (toolChoice) {
    body.tool_choice = toolChoice;
  }

  const textFormat = toResponsesTextFormat(options.responseFormat);
  if (textFormat) {
    body.text = textFormat;
  }

  return body;
}
