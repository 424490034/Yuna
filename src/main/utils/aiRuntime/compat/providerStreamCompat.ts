import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import type {
  ProviderCompatHooks,
  ProviderResolveThinkingProfileContext,
  ProviderToolCallArgumentsEncoding,
  ProviderWrapRequestBodyContext,
  ProviderWrapResponseStreamContext,
} from './providerCompatTypes';

// info 支持 request/stream 兼容处理的 provider family
export type ProviderStreamCompatFamily = 'deepseek' | 'gemini' | 'openai' | 'zai';

// info tool 输入开始事件类型
type ToolInputStartPart = Extract<
  LanguageModelV3StreamPart,
  { type: 'tool-input-start' }
>;

// info tool 调用完成事件类型
type ToolCallPart = Extract<
  LanguageModelV3StreamPart,
  { type: 'tool-call' }
>;

// info 判断 thinking 是否显式关闭
function isDisabledThinkingProfile(profile: string | undefined): boolean {
  const normalized = profile?.trim().toLowerCase();
  return normalized === 'off' || normalized === 'none' || normalized === 'disabled';
}

// info 判断 ZAI 请求是否要求保留历史 thinking
function shouldPreserveZaiThinking(body: Record<string, unknown>): boolean {
  return body.preserveThinking === true || body.preserve_thinking === true;
}

// info 从文本中提取第一个 JSON 对象或数组片段
function extractJsonCandidate(value: string): string | undefined {
  const objectStart = value.indexOf('{');
  const arrayStart = value.indexOf('[');
  const starts = [objectStart, arrayStart].filter((index) => index >= 0);
  if (starts.length === 0) {
    return undefined;
  }

  const start = Math.min(...starts);
  const open = value[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < value.length; index += 1) {
    const char = value[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === '\\') {
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (inString) {
      continue;
    }

    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return value.slice(start, index + 1);
      }
    }
  }

  return undefined;
}

// info 判断文本是否为可解析 JSON
function canParseJson(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

// info 将 provider tool-call 参数修复为 AI SDK 需要的 JSON 字符串
function normalizeToolCallInput(
  input: string,
  encoding: ProviderToolCallArgumentsEncoding,
): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return '{}';
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (encoding === 'json-string' && typeof parsed === 'string') {
      const inner = parsed.trim();
      return canParseJson(inner) ? inner : JSON.stringify({ input: parsed });
    }

    return JSON.stringify(parsed);
  } catch {
    const candidate = extractJsonCandidate(trimmed);
    if (candidate && canParseJson(candidate)) {
      return candidate;
    }

    return '{}';
  }
}

// info 清理 provider 可能返回的 tool 名称空白
function normalizeToolName(toolName: string): string {
  return toolName.trim();
}

// info 包装 tool-input-start 事件中的工具名
function normalizeToolInputStartPart(part: ToolInputStartPart): ToolInputStartPart {
  return {
    ...part,
    toolName: normalizeToolName(part.toolName),
  };
}

// info 包装最终 tool-call 事件中的工具名和参数
function normalizeToolCallPart(
  part: ToolCallPart,
  encoding: ProviderToolCallArgumentsEncoding,
): ToolCallPart {
  return {
    ...part,
    toolName: normalizeToolName(part.toolName),
    input: normalizeToolCallInput(part.input, encoding),
  };
}

// info 基础 stream wrapper，修复 provider 返回的 tool-call 名称和参数
export async function* wrapToolCallRepairStream(
  ctx: ProviderWrapResponseStreamContext,
  encoding?: ProviderToolCallArgumentsEncoding,
): AsyncIterable<LanguageModelV3StreamPart> {
  for await (const part of ctx.stream) {
    if (part.type === 'tool-input-start') {
      yield normalizeToolInputStartPart(part);
      continue;
    }

    if (part.type === 'tool-call') {
      yield normalizeToolCallPart(part, encoding);
      continue;
    }

    yield part;
  }
}

/** GLM-5.2/5.3 的 Z.AI 方言是否支持 reasoning_effort 档位（决定是否保留该字段） */
function supportsZaiReasoningEffort(modelId: string): boolean {
  return /glm-5\.[23]/i.test(modelId.trim());
}

// info ZAI thinking 采用 thinking payload 表达；GLM-5.2/5.3 支持 reasoning_effort 档位
export function wrapZaiRequestBody(
  ctx: ProviderWrapRequestBodyContext,
): Record<string, unknown> {
  const next = { ...ctx.body };

  // info 显式关闭或未提供档位：Z.AI 端点默认开启思考，必须显式 disabled 才能真关；
  // info 否则会出现「用户选 off 但模型仍思考到 max_tokens」的数分钟卡顿
  const effort = typeof ctx.reasoningEffort === 'string' ? ctx.reasoningEffort.trim() : '';
  const isGlm = /glm/i.test(ctx.compatContext.modelId);
  const preserve = shouldPreserveZaiThinking(next);
  if (isDisabledThinkingProfile(ctx.reasoningEffort) || (!effort && isGlm && !preserve)) {
    delete next.reasoning_effort;
    next.thinking = { type: 'disabled' };
    return next;
  }

  // info GLM-5.2/5.3 在 Z.AI 方言下接受 reasoning_effort：开启思考时同时发送
  // info `thinking.enabled` 与档位，按档位约束思考长度
  const keepEffort = effort.length > 0 && supportsZaiReasoningEffort(ctx.compatContext.modelId);
  if (keepEffort) {
    if (next.reasoning_effort === undefined) {
      next.reasoning_effort = effort;
    }
    if (!preserve) {
      next.thinking = { type: 'enabled' };
    }
  } else {
    delete next.reasoning_effort;
  }

  if (preserve) {
    next.thinking = { type: 'enabled', clear_thinking: false };
  }

  // info 注意：buildChatCompletionsBody 已将 tool_choice（来自 AI SDK 的 streamParams.toolChoice）
  // 序列化后写入请求体。parallel_tool_calls 暂不支持（openai-completions 协议通常忽略此字段）。

  return next;
}

// info ZAI thinking profile 统一归一化为 enabled/off 语义
export function resolveZaiThinkingProfile(
  ctx: ProviderResolveThinkingProfileContext,
): string | undefined {
  if (isDisabledThinkingProfile(ctx.reasoningEffort)) {
    return 'off';
  }

  return ctx.reasoningEffort;
}

// info 构建指定 family 的 request/stream 兼容 hooks
export function buildProviderStreamCompatFamilyHooks(
  family: ProviderStreamCompatFamily,
): Pick<
  ProviderCompatHooks,
  | 'wrapRequestBody'
  | 'wrapResponseStream'
  | 'resolveThinkingProfile'
  | 'resolveToolCallArgumentsEncoding'
> {
  if (family === 'zai') {
    return {
      wrapRequestBody: wrapZaiRequestBody,
      wrapResponseStream: (ctx) => wrapToolCallRepairStream(ctx, 'json-string'),
      resolveThinkingProfile: resolveZaiThinkingProfile,
      resolveToolCallArgumentsEncoding: () => 'json-string',
    };
  }

  return {
    wrapResponseStream: (ctx) => wrapToolCallRepairStream(ctx),
  };
}
