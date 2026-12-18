import type {
  LanguageModelV3CallOptions,
  LanguageModelV3DataContent,
  LanguageModelV3FunctionTool,
  LanguageModelV3Prompt,
} from '@ai-sdk/provider';
import type { ModelCapabilities } from './types';
// info 非视觉模型丢弃图片时统一追加省略占位，避免模型误以为用户没有发图
import { joinTextWithImagePlaceholder } from './visionGuardCore';
// info 字段兼容轴：端点级采样参数门控 + 输出上限预算 + 工具 strict / system 合并 / tool_choice 门控
import {
  applyToolStrictMode,
  mergeSystemMessages,
  resolveOutputTokenBudget,
  resolveToolChoiceDecision,
  resolveToolSchemaFlavor,
  resolveToolStrictMode,
  shouldMergeSystemMessages,
  shouldOmitSamplingParams,
  type ToolSchemaFlavor,
} from '../compat/requestCompatPolicyCore';
// info 历史工具调用规范化（跨供应商重放 400 防护）
import { sanitizeToolCallHistory } from './toolCallHistoryCore';
// info 出站凭证脱敏（config 开关，copy-on-write）
import { redactTextPartsInPrompt } from './credentialRedactionCore';
// info 原生工具能力剥离（能力位驱动，三条请求构建路径共用）
import { shouldStripNativeTools, stripNativeToolsFromBody } from './toolCapabilityStrip';
// info in-band 历史编码（方言声明路径：历史 tool_calls 以文本回放）
import {
  encodeHistoryToolCalls,
  encodeHistoryToolResults,
} from './dialect/historyEncoder';
import { isValidToolName } from './dialect/encoder';
import type { DialectId, DialectToolCall } from './dialect/types';
import {
  projectToolResultOutput,
  type ToolResultImageAttachment,
} from './toolResultContentCore';
import { aiLogger } from '../../logger';

/** user 消息内容块（V3 契约为数组；异常形态由 normalizeMessageContent 归一化） */
type UserContentPart = Extract<LanguageModelV3Prompt[number], { role: 'user' }>['content'][number];

/** assistant 消息内容块（同上归一化口径） */
type AssistantContentPart = Extract<LanguageModelV3Prompt[number], { role: 'assistant' }>['content'][number];

/**
 * 归一化消息内容为 part 数组：
 * 规范路径 content 本就为数组（零开销直返）；上游中间件/历史回放偶发写入字符串
 * 或未知对象时兜底转文本 part，避免 `.filter` 直接抛 TypeError 打崩整轮请求。
 * @param content 原始内容
 * @param role 消息角色（诊断定位）
 * @param messageIndex 消息序号（诊断定位）
 * @returns part 数组
 */
function normalizeMessageContent<T>(
  content: unknown,
  role: 'user' | 'assistant',
  messageIndex: number,
): T[] {
  if (Array.isArray(content)) {
    return content as T[];
  }
  const text =
    typeof content === 'string'
      ? content
      : (() => {
          try {
            return JSON.stringify(content ?? '');
          } catch {
            return String(content ?? '');
          }
        })();
  aiLogger.warn(
    `[nativeRequestBody] ${role} 消息 content 非数组已归一化: index=${messageIndex} type=${typeof content} preview=${text.slice(0, 160)}`,
  );
  return text ? ([{ type: 'text', text }] as T[]) : [];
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

// info 判定某条历史 assistant 消息是否必须回传 reasoning_content 键
// info 背景：思考模式下 provider 校验「键必须存在」，缺失即 400；空串即可通过该 schema 校验
// info 判定依据完全来自能力位：是否要求（requires*）决定补不补，补齐文本取自 syntheticReasoningContentFallback（缺省空串）
export function needsReasoningContent(
  capabilities: ModelCapabilities | undefined,
  hasTools: boolean,
  hasToolCalls: boolean,
): boolean {
  if (!capabilities) {
    return false;
  }
  if (capabilities.requiresReasoningContentForAllAssistantTurns === true && hasTools) {
    return true;
  }
  return capabilities.requiresReasoningContentForToolCalls === true && hasToolCalls;
}

// info 该 provider 是否在请求体回放 reasoning 字段（仅能力位声明的 provider 才写真实思考正文；
// info 未声明的 OpenAI 兼容端点可能拒绝未知消息字段，此前该写入为死路径，能力位启用后必须同样受控；
// info requires* 为硬性校验要求；replayReasoningContentWhenAvailable 为软性回放（只写真实思考，不合成占位）
function requiresReasoningContentReplay(
  capabilities: ModelCapabilities | undefined,
): boolean {
  if (!capabilities) {
    return false;
  }
  return (
    capabilities.requiresReasoningContentForToolCalls === true ||
    capabilities.requiresReasoningContentForAllAssistantTurns === true ||
    capabilities.replayReasoningContentWhenAvailable === true
  );
}

/** 判断签名槽是否为 Responses 思考项整项 JSON（该形态不可透传给 LiteLLM 类端点） */
function isResponsesReasoningSlotJson(signature: string): boolean {
  if (!signature.startsWith('{')) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(signature);
    return (
      !!parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed as { type?: unknown }).type === 'reasoning'
    );
  } catch {
    return false;
  }
}

/**
 * 组装 LiteLLM thinking_blocks（真实 Anthropic 签名块 + 脱敏块透传）：
 * 仅签发模型与当前模型一致时透传（跨模型签名/密文回传会失配被拒）；
 * Responses 签名槽、无签发戳旧数据一律跳过（防引入新的失配面）
 */
function buildLiteLLMThinkingBlocks(
  content: LanguageModelV3Prompt[number]['content'],
  modelId?: string,
): Array<Record<string, unknown>> | undefined {
  if (!modelId || !Array.isArray(content)) {
    return undefined;
  }
  const blocks: Array<Record<string, unknown>> = [];
  for (const part of content) {
    if (part.type !== 'reasoning') {
      continue;
    }
    const options = (part as { providerOptions?: unknown }).providerOptions as
      | { anthropic?: Record<string, unknown>; yuna?: { issuingModel?: unknown } }
      | undefined;
    const anthropic = options?.anthropic;
    if (!anthropic) {
      continue;
    }
    // info 签发戳必须与当前模型一致（无戳旧数据同样跳过，待新落库数据自然覆盖）
    if (options?.yuna?.issuingModel !== modelId) {
      continue;
    }
    const redactedData = anthropic.redactedData;
    if (typeof redactedData === 'string' && redactedData) {
      blocks.push({ type: 'redacted_thinking', data: redactedData });
      continue;
    }
    const signature = anthropic.signature;
    if (
      typeof signature === 'string' &&
      signature &&
      !isResponsesReasoningSlotJson(signature)
    ) {
      blocks.push({ type: 'thinking', thinking: part.text, signature });
    }
  }
  return blocks.length > 0 ? blocks : undefined;
}

// info 将 V3 prompt 转为 OpenAI chat/completions 消息格式
// info capabilities.supportsVision 决定 user 消息是否内联 image_url：视觉模型内联，纯文本模型丢弃图片（仅保留文本）
// info hasTools 表示本次请求是否带 tools：部分 provider（DeepSeek V4）只在带 tools 时强校验历史思考回传
// info modelId 用于 LiteLLM thinking_blocks 的签发比对（跨模型签名不透传）
// info historyDialect 声明 in-band 历史编码方言：历史 tool_calls 以方言文本回放，tool 消息转为 user
export function toOpenAiMessages(
  prompt: LanguageModelV3Prompt,
  options: {
    /** 端点能力位 */
    capabilities?: ModelCapabilities;
    /** 本次请求是否携带 tools */
    hasTools?: boolean;
    /** 当前模型 id（签发比对用） */
    modelId?: string;
    /** in-band 历史编码方言（缺省保持原生 tool_calls 直发） */
    historyDialect?: DialectId;
  } = {},
): Array<Record<string, unknown>> {
  const { capabilities, hasTools = false, modelId, historyDialect } = options;
  // info 视觉能力：content 输出内的图片按该位决定提升到多模态通道或保留占位文本
  const supportsVision = capabilities?.supportsVision === true;
  // info 工具结果图片提升挂起队列：同一组连续 tool 消息结束后统一补一条用户图片消息
  const hoistedToolImages: ToolResultImageAttachment[] = [];
  /** 把挂起的工具结果图片落成紧随工具结果组的用户多模态消息 */
  const flushHoistedToolImages = (): void => {
    if (hoistedToolImages.length === 0) {
      return;
    }
    result.push({
      role: 'user',
      content: hoistedToolImages.splice(0).map((image) => ({
        type: 'image_url',
        image_url: { url: image.url },
      })),
    });
  };
  // info 字段兼容轴视角：supportsDeveloperRole 声明端点接受 developer 角色发送 system 提示
  const axesCaps = capabilities as
    | (ModelCapabilities & {
        maxTokensField?: 'max_tokens' | 'max_completion_tokens';
        supportsDeveloperRole?: boolean;
        supportsUsageInStreaming?: boolean;
      })
    | undefined;
  // info 仅推理模型 + 端点声明支持时才改写角色（developer 角色为推理模型协议特性）
  const systemRole =
    axesCaps?.supportsDeveloperRole === true &&
    typeof modelId === 'string' &&
    isReasoningModelFixedTemperature(modelId)
      ? 'developer'
      : 'system';
  const result: Array<Record<string, unknown>> = [];

  for (let messageIndex = 0; messageIndex < prompt.length; messageIndex += 1) {
    const message = prompt[messageIndex]!;
    // info 非 tool 消息到达前先落定挂起的工具图片，保证工具结果组连续且配对合法
    if (message.role !== 'tool') {
      flushHoistedToolImages();
    }
    if (message.role === 'system') {
      result.push({
        role: systemRole,
        content: message.content,
      });
      continue;
    }

    if (message.role === 'user') {
      // info 仅视觉模型才内联 image_url；纯文本模型（如 glm-5.1）发送 image_url 会触发 HTTP 400
      const userParts = normalizeMessageContent<UserContentPart>(message.content, 'user', messageIndex);
      const imageCount = userParts.filter(
        (part) => part.type === 'file' && part.mediaType.startsWith('image/'),
      ).length;
      const hasImage = supportsVision && imageCount > 0;

      if (!hasImage) {
        // info 纯文本（或非视觉模型）：保持字符串 content（图片 part 被丢弃，由文本中的附件路径供工具读取）
        const text = userParts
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
      for (const part of userParts) {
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
      const assistantParts = normalizeMessageContent<AssistantContentPart>(
        message.content,
        'assistant',
        messageIndex,
      );
      const textContent = assistantParts
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n');

      const reasoningContent = assistantParts
        .filter((part) => part.type === 'reasoning')
        .map((part) => part.text)
        .join('\n');

      const toolCalls = assistantParts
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

      // info 出口思考字段名（能力位方言，默认 reasoning_content；个别端点声明其它字段名）
      const reasoningField = capabilities?.reasoningContentField ?? 'reasoning_content';

      if (reasoningContent && capabilities?.requiresThinkingAsText === true) {
        // info 历史思考按文本形态回传（该系端点不收思考字段）：定界包裹后并入正文，不写思考字段
        const demoted = `<thinking>\n${reasoningContent}\n</thinking>`;
        assistantMessage.content = textContent ? `${demoted}\n\n${textContent}` : demoted;
      } else if (reasoningContent && requiresReasoningContentReplay(capabilities)) {
        // info 回放真实思考正文：仅能力位声明回放的 provider 才写入（其余端点不写，维持改动前行为）
        assistantMessage[reasoningField] = reasoningContent;
      } else if (needsReasoningContent(capabilities, hasTools, toolCalls.length > 0)) {
        // info 历史轮次缺失思考正文（旧版本未落库）时补声明文本：provider 只校验键是否存在
        assistantMessage[reasoningField] =
          capabilities?.syntheticReasoningContentFallback ?? '';
      }

      // info LiteLLM 类端点的历史思考透传字段（仅签发比对通过的真实签名块/脱敏块）
      const thinkingBlocks = buildLiteLLMThinkingBlocks(message.content, modelId);
      if (thinkingBlocks) {
        assistantMessage.thinking_blocks = thinkingBlocks;
      }

      if (historyDialect && toolCalls.length > 0) {
        // info in-band 方言路径：历史调用编码为方言文本并入正文，模型看到与实时流一致的标记
        const dialectCalls: DialectToolCall[] = toolCalls
          .filter((call) => isValidToolName(call.function.name))
          .map((call) => ({
            name: call.function.name,
            args: call.function.arguments,
            valid: true,
          }));
        const encoded = encodeHistoryToolCalls(dialectCalls, historyDialect);
        if (encoded) {
          assistantMessage.content = assistantMessage.content
            ? `${String(assistantMessage.content).trimEnd()}\n${encoded}`
            : encoded;
        }
        result.push(assistantMessage);
        continue;
      }

      if (toolCalls.length > 0) {
        assistantMessage.tool_calls = toolCalls;
      }

      result.push(assistantMessage);
      continue;
    }

    if (message.role === 'tool') {
      if (historyDialect) {
        // info in-band 方言路径：连续 tool 消息合并为一条 user 消息，按方言结果形状渲染
        const entries: Array<{ name: string; text: string; index: number }> = [];
        let cursor = messageIndex;
        while (cursor < prompt.length) {
          // info 按角色收窄后访问 content（宽联合直访会引入 string 分量）
          const current = prompt[cursor]!;
          if (current.role !== 'tool') {
            break;
          }
          for (const part of current.content) {
            if (part.type !== 'tool-result') {
              continue;
            }
            entries.push({
              name: part.toolName,
              text: projectToolResultOutput(part.output, {
                supportsVision: false,
                hoistImages: false,
              }).text,
              index: entries.length,
            });
          }
          cursor += 1;
        }
        messageIndex = cursor - 1;
        result.push({
          role: 'user',
          content: encodeHistoryToolResults(entries, historyDialect),
        });
        continue;
      }
      for (const part of message.content) {
        if (part.type !== 'tool-result') {
          continue;
        }
        const projection = projectToolResultOutput(part.output, {
          supportsVision,
          hoistImages: true,
        });
        if (projection.images.length > 0) {
          hoistedToolImages.push(...projection.images);
        }
        result.push({
          role: 'tool',
          tool_call_id: part.toolCallId,
          content: projection.text,
        });
      }
    }
  }
  // info 末尾工具结果组的图片同样需要在请求收尾前补一条用户图片消息
  flushHoistedToolImages();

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

/** MFJS 子集不接受的校验/装饰关键字（default 作为元数据保留） */
const MOONSHOT_UNSUPPORTED_KEYS = new Set([
  'format',
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
  'examples',
  'title',
  '$comment',
  'if',
  'then',
  'else',
  'not',
  'unevaluatedProperties',
  'unevaluatedItems',
  'patternProperties',
  'propertyNames',
  'contains',
  'minContains',
  'maxContains',
  'additionalItems',
  'dependentRequired',
  'dependentSchemas',
  'contentEncoding',
  'contentMediaType',
  'contentSchema',
  'deprecated',
  'readOnly',
  'writeOnly',
  'minProperties',
  'maxProperties',
  'nullable',
  '$dynamicRef',
  '$dynamicAnchor',
  '$schema',
  '$id',
  '$anchor',
  '$ref',
  '$defs',
  'prefixItems',
  'additionalProperties',
]);

/** 枚举值是否为标量（MFJS 只接受标量枚举） */
function isScalarValue(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

/** 由标量值推断 JSON Schema 类型 */
function inferScalarType(value: unknown): string | undefined {
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (value === null) return 'null';
  return undefined;
}

/** 递归归一化 MFJS schema 节点（const→enum、oneOf→anyOf、标量类型、去校验关键字） */
function normalizeMoonshotNode(value: unknown): unknown {
  // info 裸布尔子 schema 统一收敛为开放对象
  if (value === true || value === false) {
    return {};
  }
  if (Array.isArray(value)) {
    return value.map(normalizeMoonshotNode);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  // info const → 单值 enum（MFJS 不认 const），缺类型时按值推断
  if ('const' in source) {
    const constValue = source.const;
    if (isScalarValue(constValue)) {
      out.enum = [constValue];
      const inferred = inferScalarType(constValue);
      if (inferred && source.type === undefined) {
        out.type = inferred;
      }
    }
  }

  // info oneOf 折叠进 anyOf（MFJS 只认 anyOf）
  const oneOf = source.oneOf;
  const anyOf = source.anyOf;
  const mergedAnyOf =
    Array.isArray(oneOf) && Array.isArray(anyOf)
      ? [...anyOf, ...oneOf]
      : Array.isArray(oneOf)
        ? oneOf
        : Array.isArray(anyOf)
          ? anyOf
          : undefined;

  for (const [key, child] of Object.entries(source)) {
    if (key === 'const' || key === 'oneOf' || key === 'anyOf') {
      continue;
    }
    if (MOONSHOT_UNSUPPORTED_KEYS.has(key)) {
      continue;
    }
    if (
      key === 'properties' &&
      child &&
      typeof child === 'object' &&
      !Array.isArray(child)
    ) {
      const properties: Record<string, unknown> = {};
      for (const [name, schema] of Object.entries(
        child as Record<string, unknown>,
      )) {
        properties[name] = normalizeMoonshotNode(schema);
      }
      out.properties = properties;
      continue;
    }
    if ((key === 'items' || key === 'allOf') && Array.isArray(child)) {
      out[key] = child.map(normalizeMoonshotNode);
      continue;
    }
    if (
      (key === 'items' || key === 'allOf') &&
      child &&
      typeof child === 'object'
    ) {
      out[key] = normalizeMoonshotNode(child);
      continue;
    }
    if (key === 'type' && Array.isArray(child)) {
      const types = child.filter(
        (item): item is string => typeof item === 'string',
      );
      const nonNull = [...new Set(types.filter((item) => item !== 'null'))];
      if (nonNull.length <= 1) {
        if (nonNull[0] !== undefined) {
          out.type = nonNull[0];
        }
      } else {
        out.anyOf = nonNull.map((type) => ({ type }));
      }
      continue;
    }
    if (key === 'enum' && Array.isArray(child)) {
      const scalars = child.filter(isScalarValue);
      // info 含非标量的枚举 MFJS 无法表达，整体丢弃
      if (scalars.length === child.length && scalars.length > 0) {
        out.enum = scalars;
        const inferred = inferScalarType(scalars[0]);
        if (inferred && source.type === undefined) {
          out.type = inferred;
        }
      }
      continue;
    }
    out[key] = normalizeMoonshotNode(child);
  }

  if (mergedAnyOf) {
    const existing = Array.isArray(out.anyOf) ? out.anyOf : [];
    out.anyOf = [...existing, ...mergedAnyOf.map(normalizeMoonshotNode)];
  }
  return out;
}

/** 语法约束后端可展开的开放子 schema（裸布尔无法编译为语法） */
const OPEN_SUBSCHEMA_WIDENING = Object.freeze({
  anyOf: [
    { type: 'string' },
    { type: 'number' },
    { type: 'boolean' },
    { type: 'object' },
    { type: 'array' },
    { type: 'null' },
  ],
});

/** 语法约束后端的 schema 值槽位（additionalProperties 布尔语义需保留） */
const GRAMMAR_SCHEMA_VALUE_KEYS = new Set([
  'items',
  'additionalItems',
  'contains',
  'contentSchema',
  'propertyNames',
  'if',
  'then',
  'else',
  'not',
  'unevaluatedItems',
]);

/** 递归展开语法约束后端无法编译的裸布尔子 schema */
function sanitizeGrammarNode(value: unknown, isSubschema: boolean): unknown {
  if (value === true) {
    return isSubschema ? OPEN_SUBSCHEMA_WIDENING : value;
  }
  if (value === false) {
    return isSubschema ? { not: OPEN_SUBSCHEMA_WIDENING } : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeGrammarNode(item, isSubschema));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(source)) {
    if (
      key === 'properties' &&
      child &&
      typeof child === 'object' &&
      !Array.isArray(child)
    ) {
      const properties: Record<string, unknown> = {};
      for (const [name, schema] of Object.entries(
        child as Record<string, unknown>,
      )) {
        properties[name] = sanitizeGrammarNode(schema, true);
      }
      out.properties = properties;
      continue;
    }
    if (GRAMMAR_SCHEMA_VALUE_KEYS.has(key)) {
      out[key] = sanitizeGrammarNode(child, true);
      continue;
    }
    if (
      (key === 'anyOf' || key === 'allOf' || key === 'oneOf') &&
      Array.isArray(child)
    ) {
      out[key] = child.map((item) => sanitizeGrammarNode(item, true));
      continue;
    }
    out[key] = child;
  }
  return out;
}

/** 按方言改写工具 schema（未声明方言时原样返回） */
function applyToolSchemaFlavor(
  schema: Record<string, unknown>,
  flavor: ToolSchemaFlavor | undefined,
): Record<string, unknown> {
  if (flavor === 'moonshot-mfjs') {
    return normalizeMoonshotNode(schema) as Record<string, unknown>;
  }
  if (flavor === 'grammar') {
    return sanitizeGrammarNode(schema, false) as Record<string, unknown>;
  }
  return schema;
}

// info 将 V3 function tools 转为干净的 OpenAI tools 格式
// info schemaFlavor 声明工具 schema 方言：MFJS 严格子集或语法约束后端的裸布尔展开
export function toOpenAiTools(
  tools: LanguageModelV3CallOptions['tools'],
  schemaFlavor?: ToolSchemaFlavor,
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
        parameters: applyToolSchemaFlavor(
          sanitizeJsonSchema(
            JSON.parse(JSON.stringify(tool.inputSchema)) as Record<
              string,
              unknown
            >,
          ),
          schemaFlavor,
        ),
      },
    }));
}

// info 根据模型能力清洗不兼容的请求参数
// info 处理：temperature 不支持则移除、temperature 范围钳位、topP/topK 不支持则移除、tools 不支持则移除
// info o1/o3/o4/gpt-5/gpt-6 系推理模型名判定（温度恒为 1，不依赖能力表）；
// info gpt-6 系在部分网关（如 opencode Go）同样拒绝 temperature 参数（强制 1 也 400）
export function isReasoningModelFixedTemperature(modelId: string): boolean {
  // info 剥 vendor 前缀（openai/o3-mini 类自定义 id），采用 sanitizeBodyForModel 的归一方式
  const name = modelId.trim().split('/').pop() ?? modelId.trim();
  // info gpt-5-chat 系为非推理对话模型，接受自定义温度
  if (/^gpt-5-chat/i.test(name)) {
    return false;
  }
  return /^(o[134](-preview|-mini|-pro|-mini-high)?(-\d{4}-\d{2}-\d{2})?(?=$|[^.\d])|gpt-5($|[^.\d])|gpt-5\.\d|gpt-6($|[^.\d])|gpt-6\.\d)/i.test(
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

  // info tools 处理：模型不支持 function calling 则移除 tools 与 tool_choice（能力位驱动共用剥离）
  stripNativeToolsFromBody(body, capabilities);
}

// info 构建干净的 chat/completions 请求体，仅保留白名单字段
export function buildChatCompletionsBody(
  modelId: string,
  options: LanguageModelV3CallOptions,
  stream: boolean,
  capabilities?: ModelCapabilities,
  streamIncludeUsage = true,
  credentialRedaction = false,
  historyEncoding?: { dialectId: DialectId },
): Record<string, unknown> {
  // info 先解析工具定义：消息投影需据此判定是否强制回传历史思考（DeepSeek 带 tools 时强校验）
  // info 字段兼容轴 strict 门控：all_strict 注入｜none 剥离｜mixed 保留原声明；未声明轴时逐位不变
  const tools = applyToolStrictMode(
    toOpenAiTools(options.tools, resolveToolSchemaFlavor(capabilities)),
    resolveToolStrictMode(capabilities),
  );
  // info in-band 历史编码仅在无原生工具能力时启用（能力位单一判定源，supportsTools=true 原生路径零变化）
  const inlineDialect =
    historyEncoding && shouldStripNativeTools(capabilities) ? historyEncoding.dialectId : undefined;
  // info 消息投影：历史工具调用规范化 + 出站凭证脱敏后转为 OpenAI 消息
  const projectedMessages = toOpenAiMessages(
    // info 历史工具调用规范化（跨供应商重放 400 防护）+ 出站凭证脱敏（config 开关）
    redactTextPartsInPrompt(sanitizeToolCallHistory(options.prompt), credentialRedaction),
    {
      capabilities,
      hasTools: tools.length > 0,
      modelId,
      ...(inlineDialect ? { historyDialect: inlineDialect } : {}),
    },
  );
  const body: Record<string, unknown> = {
    model: modelId,
    // info 字段兼容轴 system 合并：端点只接受单条 system 时归并到首条，未声明轴时数组逐位不变
    messages: shouldMergeSystemMessages(capabilities)
      ? mergeSystemMessages(projectedMessages)
      : projectedMessages,
    stream,
  };

  // info 流式请求显式声明回传 usage：缺省时官方 API 流式 usage 恒为空，用量统计静默失明
  // info 身份预设 opencode 可关闭（Zen PAYG 端点等场景），关闭时整个 stream_options 不发送
  // info 字段兼容轴 supportsUsageInStreaming=false（网关对 stream_options 整体 400）时同样省略
  const streamUsageAxes = capabilities as
    | (ModelCapabilities & { supportsUsageInStreaming?: boolean })
    | undefined;
  if (stream && streamIncludeUsage && streamUsageAxes?.supportsUsageInStreaming !== false) {
    body.stream_options = { include_usage: true };
  }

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
    const requestedChoice: unknown = body.tool_choice === undefined ? 'auto' : body.tool_choice;
    // info 字段兼容轴门控：端点拒绝 tool_choice 时整体省略（tools 保留）；拒绝强制形态时降级 auto
    const toolChoiceDecision = resolveToolChoiceDecision(requestedChoice, capabilities);
    if (toolChoiceDecision.kind === 'set' && toolChoiceDecision.value !== undefined) {
      body.tool_choice = toolChoiceDecision.value;
    } else {
      delete body.tool_choice;
    }
  }

  // info 采样参数整组门控：推理模型（o 系/GPT-5/GPT-6）对显式采样参数出现即 400（与值无关，
  // info 显式 1 亦被严格网关拒绝），temperature/top_p 同组省略；常规模型照常透传。
  // info 输出上限不受该门控影响：官方 API 对推理模型要求 max_completion_tokens 字段名（下方独立分支）
  // info 端点级采样门控：能力位显式声明不支持采样参数时整组省略（与推理模型启发式取交集）
  const samplingParamsAllowed =
    !isReasoningModelFixedTemperature(modelId) && !shouldOmitSamplingParams(capabilities);
  if (samplingParamsAllowed && options.temperature !== undefined) {
    body.temperature = options.temperature;
  }

  if (samplingParamsAllowed && options.topP !== undefined) {
    body.top_p = options.topP;
  }

  const outputBudget = resolveOutputTokenBudget(options.maxOutputTokens, capabilities);
  if (outputBudget !== undefined) {
    // info 字段兼容轴：clampOutputToModelMax / alwaysSendMaxTokens / 历史 64k 钳制统一走预算解析
    const clamped = outputBudget;
    // info 字段兼容轴 maxTokensField 显式声明时优先（网关侧字段口径与模型代际启发式解耦）
    const maxTokensFieldAxes = capabilities as
      | (ModelCapabilities & { maxTokensField?: 'max_tokens' | 'max_completion_tokens' })
      | undefined;
    const maxTokensField = maxTokensFieldAxes?.maxTokensField;
    if (maxTokensField === 'max_tokens') {
      body.max_tokens = clamped;
    } else if (maxTokensField === 'max_completion_tokens') {
      body.max_completion_tokens = clamped;
    } else if (isReasoningModelFixedTemperature(modelId)) {
      // info o 系/GPT-5 推理模型官方 API 仅接受 max_completion_tokens，max_tokens 会被 400 拒绝
      body.max_completion_tokens = clamped;
    } else {
      body.max_tokens = clamped;
    }
  }

  if (options.stopSequences && options.stopSequences.length > 0) {
    // info 单序列发字符串形态（严格端点挑剔数组）；多序列发数组并钳制官方硬上限 4 个
    const sequences = options.stopSequences.slice(0, 4);
    body.stop = sequences.length === 1 ? sequences[0] : sequences;
  }

  // info 根据模型能力清洗不兼容参数（温度范围钳位、移除不支持的 topP/topK/tools）
  sanitizeBodyWithCapabilities(body, capabilities);

  return body;
}
