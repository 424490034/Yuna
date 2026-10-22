import type {
  LanguageModelV3CallOptions,
  LanguageModelV3DataContent,
  LanguageModelV3FunctionTool,
  LanguageModelV3Prompt,
} from '@ai-sdk/provider';
import type { ModelCapabilities } from './types';
// info 非视觉模型丢弃图片时统一追加省略占位，避免模型误以为用户没有发图
import { joinTextWithImagePlaceholder } from './visionGuardCore';

// info 将 assistant/tool 消息中的输出统一转为字符串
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

// info 将图片 part 的 data 转为 OpenAI image_url 可用的 URL
// info data 可能形态：纯 base64 字符串 / data URL / http(s) URL / URL 对象 / 二进制(Uint8Array|Buffer|ArrayBuffer)
export function toImageUrl(
  data: LanguageModelV3DataContent,
  mediaType: string,
): string {
  // info 字符串：data URL 或 http(s) URL 直接使用，否则视为纯 base64 拼装 data URL
  if (typeof data === 'string') {
    if (data.startsWith('data:') || /^https?:\/\//i.test(data)) {
      return data;
    }
    return `data:${mediaType};base64,${data}`;
  }
  // info URL 对象：直接 toString
  if (data instanceof URL) {
    return data.toString();
  }
  // info 二进制（Uint8Array / Buffer / ArrayBuffer）→ base64 编码后拼装 data URL
  return `data:${mediaType};base64,${Buffer.from(data).toString('base64')}`;
}

// info 将 V3 prompt 转为 OpenAI chat/completions 消息格式
// info capabilities.supportsVision 决定 user 消息是否内联 image_url：视觉模型内联，纯文本模型丢弃图片（仅保留文本）
export function toOpenAiMessages(
  prompt: LanguageModelV3Prompt,
  capabilities?: ModelCapabilities,
): Array<Record<string, unknown>> {
  const result: Array<Record<string, unknown>> = [];

  for (const message of prompt) {
    if (message.role === 'system') {
      result.push({
        role: 'system',
        content: message.content,
      });
      continue;
    }

    if (message.role === 'user') {
      // info 仅视觉模型才内联 image_url；纯文本模型（如 glm-5.1）发送 image_url 会触发 HTTP 400
      const supportsVision = capabilities?.supportsVision === true;
      const imageCount = message.content.filter(
        (part) => part.type === 'file' && part.mediaType.startsWith('image/'),
      ).length;
      const hasImage = supportsVision && imageCount > 0;

      if (!hasImage) {
        // info 纯文本（或非视觉模型）：保持字符串 content（图片 part 被丢弃，由文本中的附件路径供工具读取）
        const text = message.content
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join('\n');
        // info 非视觉模型确有图片被省略时追加占位，显式告知模型存在未发送的图片
        const content = joinTextWithImagePlaceholder(
          text,
          !supportsVision && imageCount > 0,
        );

        result.push({
          role: 'user',
          content,
        });
        continue;
      }

      // info 视觉模型：构造 OpenAI 多模态 content 数组（text + image_url）
      const content: Record<string, unknown>[] = [];
      for (const part of message.content) {
        if (part.type === 'text') {
          content.push({ type: 'text', text: part.text });
        } else if (
          part.type === 'file' &&
          part.mediaType.startsWith('image/')
        ) {
          content.push({
            type: 'image_url',
            image_url: { url: toImageUrl(part.data, part.mediaType) },
          });
        }
        // info 非图片 file part 暂不支持，跳过（避免发送未知结构导致接口报错）
      }

      result.push({
        role: 'user',
        content,
      });
      continue;
    }

    if (message.role === 'assistant') {
      const textContent = message.content
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n');

      const reasoningContent = message.content
        .filter((part) => part.type === 'reasoning')
        .map((part) => part.text)
        .join('\n');

      const toolCalls = message.content
        .filter((part) => part.type === 'tool-call')
        .map((part) => ({
          id: part.toolCallId,
          type: 'function',
          function: {
            name: part.toolName,
            arguments:
              typeof part.input === 'string'
                ? part.input
                : JSON.stringify(part.input ?? {}),
          },
        }));

      const assistantMessage: Record<string, unknown> = {
        role: 'assistant',
        content: textContent || '',
      };

      if (reasoningContent) {
        assistantMessage.reasoning_content = reasoningContent;
      }

      if (toolCalls.length > 0) {
        assistantMessage.tool_calls = toolCalls;
      }

      result.push(assistantMessage);
      continue;
    }

    if (message.role === 'tool') {
      for (const part of message.content) {
        if (part.type !== 'tool-result') {
          continue;
        }

        result.push({
          role: 'tool',
          tool_call_id: part.toolCallId,
          content: stringifyToolOutput(part.output),
        });
      }
    }
  }

  return result;
}

// info 将 anyOf + const 形式转换为 enum
function convertAnyOfToEnum(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const anyOf = schema.anyOf as Array<Record<string, unknown>> | undefined;
  if (!anyOf || anyOf.length === 0) {
    return schema;
  }

  const allConst = anyOf.every(
    (item) => item && typeof item === 'object' && 'const' in item,
  );
  if (!allConst) {
    return schema;
  }

  const types = anyOf.map((item) => item.type).filter(Boolean);
  const allSameType =
    types.length === anyOf.length && types.every((item) => item === types[0]);

  if (!allSameType) {
    return schema;
  }

  const { anyOf: _removed, ...rest } = schema;
  return {
    ...rest,
    type: types[0] as string,
    enum: anyOf.map((item) => item.const),
  };
}

// info 递归清洗不兼容的 JSON Schema 字段
function sanitizeJsonSchema(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const converted = convertAnyOfToEnum(schema);
  const cleaned: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(converted)) {
    if (value === undefined || value === null) {
      continue;
    }

    if (
      key === '$schema' ||
      key === 'additionalProperties' ||
      key === 'patternProperties' ||
      key === 'strict'
    ) {
      continue;
    }

    if (Array.isArray(value)) {
      cleaned[key] = value.map((item) => {
        if (item && typeof item === 'object') {
          return sanitizeJsonSchema(item as Record<string, unknown>);
        }
        return item;
      });
      continue;
    }

    if (value && typeof value === 'object') {
      cleaned[key] = sanitizeJsonSchema(value as Record<string, unknown>);
      continue;
    }

    cleaned[key] = value;
  }

  if (Array.isArray(cleaned.required)) {
    cleaned.required = cleaned.required.filter(
      (item) =>
        item !== 'additionalProperties' &&
        item !== 'patternProperties' &&
        item !== 'strict',
    );
  }

  if (
    cleaned.type === 'number' &&
    (cleaned.minimum !== undefined || cleaned.maximum !== undefined)
  ) {
    delete cleaned.minimum;
    delete cleaned.maximum;
  }

  return cleaned;
}

// info 将 V3 function tools 转为干净的 OpenAI tools 格式
export function toOpenAiTools(
  tools: LanguageModelV3CallOptions['tools'],
): Array<Record<string, unknown>> {
  if (!tools || tools.length === 0) {
    return [];
  }

  return tools
    .filter(
      (tool): tool is LanguageModelV3FunctionTool => tool.type === 'function',
    )
    .map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description ?? '',
        parameters: sanitizeJsonSchema(
          JSON.parse(JSON.stringify(tool.inputSchema)) as Record<
            string,
            unknown
          >,
        ),
      },
    }));
}

// info 根据模型能力清洗不兼容的请求参数
// info 处理：temperature 不支持则移除、temperature 范围钳位、topP/topK 不支持则移除、tools 不支持则移除
// info o1/o3/o4/gpt-5 系推理模型名判定（温度恒为 1，不依赖能力表）
export function isReasoningModelFixedTemperature(modelId: string): boolean {
  // info 剥 vendor 前缀（openai/o3-mini 类自定义 id），采用 sanitizeBodyForModel 的归一方式
  const name = modelId.trim().split('/').pop() ?? modelId.trim();
  // info gpt-5-chat 系为非推理对话模型，接受自定义温度
  if (/^gpt-5-chat/i.test(name)) {
    return false;
  }
  return /^(o[134](-preview|-mini|-pro|-mini-high)?(-\d{4}-\d{2}-\d{2})?(?=$|[^.\d])|gpt-5($|[^.\d])|gpt-5\.\d)/i.test(
    name,
  );
}

function sanitizeBodyWithCapabilities(
  body: Record<string, unknown>,
  capabilities?: ModelCapabilities,
): void {
  if (!capabilities) {
    // info 无能力信息时使用保守默认值
    if (body.temperature !== undefined) {
      body.temperature = Math.min(body.temperature as number, 1);
    }
    return;
  }

  // info temperature 处理：undefined range 表示模型不支持 temperature
  if (body.temperature !== undefined) {
    if (!capabilities.temperatureRange) {
      delete body.temperature;
    } else {
      const [min, max] = capabilities.temperatureRange;
      body.temperature = Math.min(
        Math.max(body.temperature as number, min),
        max,
      );
    }
  }

  // info topP 处理：模型不支持则移除
  if (body.top_p !== undefined && capabilities.supportsTopP === false) {
    delete body.top_p;
  }

  // info topK 处理：模型不支持则移除
  if (body.top_k !== undefined && capabilities.supportsTopK === false) {
    delete body.top_k;
  }

  // info tools 处理：模型不支持 function calling 则移除
  if (body.tools !== undefined && capabilities.supportsTools === false) {
    delete body.tools;
  }
}

// info 构建干净的 chat/completions 请求体，仅保留白名单字段
export function buildChatCompletionsBody(
  modelId: string,
  options: LanguageModelV3CallOptions,
  stream: boolean,
  capabilities?: ModelCapabilities,
  streamIncludeUsage = true,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: modelId,
    messages: toOpenAiMessages(options.prompt, capabilities),
    stream,
  };

  // info 流式请求显式声明回传 usage：缺省时官方 API 流式 usage 恒为空，用量统计静默失明
  // info 身份预设 opencode 可关闭（Zen PAYG 端点等场景），关闭时整个 stream_options 不发送
  if (stream && streamIncludeUsage) {
    body.stream_options = { include_usage: true };
  }

  const tools = toOpenAiTools(options.tools);
  if (tools.length > 0) {
    body.tools = tools;
  }

  // info P2 修复：传递 tool_choice 参数（ 有 tools 时默认 required）
  // info AI SDK 的 ToolChoice 类型向下兼容 OpenAI
  if (tools.length > 0) {
    if (options.toolChoice) {
      if (typeof options.toolChoice === 'string') {
        body.tool_choice = options.toolChoice;
      } else if (typeof options.toolChoice === 'object') {
        const tc = options.toolChoice as Record<string, unknown>;
        if (tc.type === 'tool' && tc.toolName) {
          body.tool_choice = {
            type: 'function',
            function: { name: tc.toolName },
          };
        } else if (tc.type === 'function' && tc.functionName) {
          body.tool_choice = {
            type: 'function',
            function: { name: tc.functionName },
          };
        }
      }
    }
    // info 此前默认 required 会强制模型每轮必须调用工具，导致无需工具的场景也被迫选工具
    if (!body.tool_choice) {
      body.tool_choice = 'auto';
    }
  }

  if (options.temperature !== undefined) {
    // info o 系/GPT-5 推理模型仅支持默认温度 1（thinkingLevel 强制规则），
    // info 经兼容网关下发其他温度值会 400（Unsupported value: temperature），不依赖能力表登记
    if (isReasoningModelFixedTemperature(modelId)) {
      body.temperature = 1;
    } else {
      body.temperature = options.temperature;
    }
  }

  if (options.topP !== undefined) {
    body.top_p = options.topP;
  }

  if (options.maxOutputTokens !== undefined) {
    // info o 系/GPT-5 推理模型官方 API 仅接受 max_completion_tokens，max_tokens 会被 400 拒绝
    if (isReasoningModelFixedTemperature(modelId)) {
      body.max_completion_tokens = options.maxOutputTokens;
    } else {
      body.max_tokens = options.maxOutputTokens;
    }
  }

  if (options.stopSequences && options.stopSequences.length > 0) {
    body.stop = options.stopSequences;
  }

  // info 根据模型能力清洗不兼容参数（温度范围钳位、移除不支持的 topP/topK/tools）
  sanitizeBodyWithCapabilities(body, capabilities);

  return body;
}
