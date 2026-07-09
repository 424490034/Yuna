import type {
  LanguageModelV3CallOptions,
  LanguageModelV3Prompt,
} from '@ai-sdk/provider';
import { toOpenAiTools } from './nativeRequestBody';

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

// info 将 V3 prompt 转为 Responses API instructions 与 input
export function toResponsesInput(prompt: LanguageModelV3Prompt): {
  instructions?: string;
  input: Array<Record<string, unknown>>;
} {
  const instructions: string[] = [];
  const input: Array<Record<string, unknown>> = [];

  for (const message of prompt) {
    if (message.role === 'system') {
      if (message.content.trim()) {
        instructions.push(message.content);
      }
      continue;
    }

    if (message.role === 'user') {
      const text = readTextParts(message.content, 'text');
      if (text) {
        input.push({
          role: 'user',
          content: [{ type: 'input_text', text }],
        });
      }
      continue;
    }

    if (message.role === 'assistant') {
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
export function buildResponsesBody(
  modelId: string,
  options: LanguageModelV3CallOptions,
  stream: boolean,
): Record<string, unknown> {
  const { instructions, input } = toResponsesInput(options.prompt);
  const body: Record<string, unknown> = {
    model: modelId,
    input,
    stream,
  };

  if (instructions) {
    body.instructions = instructions;
  }

  const tools = toResponsesTools(options.tools);
  if (tools.length > 0) {
    body.tools = tools;
  }

  if (options.temperature !== undefined) {
    body.temperature = Math.min(options.temperature, 1);
  }

  if (options.topP !== undefined) {
    body.top_p = options.topP;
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
