import type {
  LanguageModelV3CallOptions,
  LanguageModelV3Prompt,
} from '@ai-sdk/provider';
import type { ModelCapabilities } from './types';
import { toOpenAiTools, toImageUrl, isReasoningModelFixedTemperature } from './nativeRequestBody';
// info 端点思考密文能力（include 枚举门控，未知端点不带）
import { resolveModelCapabilities } from './modelCapabilities';
// info strict 工具 schema 预检隔离（坏工具单工具剔除，防整轮 400）
import { quarantineInvalidTools } from './strictToolValidation';
// info 历史工具调用规范化（跨供应商重放 400 防护）
import { sanitizeToolCallHistory } from './toolCallHistoryCore';
// info 出站凭证脱敏（config 开关，copy-on-write）
import { redactTextPartsInPrompt } from './credentialRedactionCore';
import { aiLogger } from '../../logger';
// info 请求组装兼容层（视觉占位常量 / 输出上限钳制）
import { NON_VISION_IMAGE_PLACEHOLDER, clampProviderOutputTokens } from './requestCompatCore';
// info 网关路由与 store 检测（OpenRouter 路由字段 / 本地后端 store 规避）
import { applyGatewayRoutingParams, isOpenRouterBaseUrl, supportsStoreParam } from './gatewayRoutingCore';
// info 原生工具能力剥离（能力位驱动，三条请求构建路径共用）
import { shouldStripNativeTools, stripNativeToolsFromBody } from './toolCapabilityStrip';
// info 服务等级降级判定（族钳制 + 端点声明门控 + 成本计数）
import { resolveServiceTierForRequest } from './serviceTierCore';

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

/**
 * 合成思考项（必回放占位）：正文取本轮存证思考，无可用正文给非空占位——
 * 端点把「缺失思考项」与「空 reasoning_text」同等拒绝，故两者都必须补齐；
 * 不伪造 id：伪造的 rs_ 前缀 id 会被按自有存储校验的端点判为不存在。
 */
function buildSyntheticReasoningItem(text: string): Record<string, unknown> {
  return {
    type: 'reasoning',
    summary: [],
    content: [{ type: 'reasoning_text', text }],
  };
}

/**
 * 必文填充：无密文且无非空 reasoning_text 的思考项，从 summary 补正文；
 * 携带密文的项原样回放（密文是端点侧不透明原文，不可改写）。
 */
function withRequiredReasoningText(item: Record<string, unknown>): Record<string, unknown> {
  if (typeof item.encrypted_content === 'string') {
    return item;
  }
  const content = item.content;
  if (Array.isArray(content)) {
    const hasText = content.some((part) => {
      const record = part as { type?: unknown; text?: unknown } | null;
      return (
        !!record &&
        record.type === 'reasoning_text' &&
        typeof record.text === 'string' &&
        record.text.trim().length > 0
      );
    });
    if (hasText) {
      return item;
    }
  }
  const summary = Array.isArray(item.summary) ? item.summary : [];
  const summaryText = summary
    .map((part) => (part as { text?: unknown } | null)?.text)
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .join('\n\n');
  return {
    ...item,
    content: [{ type: 'reasoning_text', text: summaryText || 'reasoning unavailable' }],
  };
}

// info 将 V3 prompt 转为 Responses API instructions 与 input
// info replayReasoningItems：端点声明支持 reasoning 输入项（requestsReasoningEncryptedContent）才回放，
// info 未声明端点不认识该输入形态，回放会被拒（等效按端点过滤思考历史）
// info requiresReasoningItem：端点硬性要求每轮/工具轮回传思考项（同 chat/completions 的 requires* 语义），缺失即合成占位项
export function toResponsesInput(
  prompt: LanguageModelV3Prompt,
  options?: {
    replayReasoningItems?: boolean;
    requiresReasoningItem?: 'allTurns' | 'toolTurns';
    /** 端点能力位（supportsVision 视觉能力判断；缺省视为不支持视觉） */
    capabilities?: ModelCapabilities;
    /** 本轮不再回放加密推理密文（服务端拒绝既有密文后的重试） */
    dropEncryptedReasoning?: boolean;
  },
): {
  instructions?: string;
  input: Array<Record<string, unknown>>;
} {
  const instructions: string[] = [];
  const input: Array<Record<string, unknown>> = [];
  const replayReasoningItems = options?.replayReasoningItems === true;
  const requiresReasoningItem = options?.requiresReasoningItem;
  const capabilities = options?.capabilities;
  const dropEncryptedReasoning = options?.dropEncryptedReasoning === true;

  for (const message of prompt) {
    if (message.role === 'system') {
      if (message.content.trim()) {
        instructions.push(message.content);
      }
      continue;
    }

    if (message.role === 'user') {
      // info 多模态支持：文本 → input_text，图片 file part → input_image
      // info 视觉守卫：capabilities 未声明视觉的端点剥离 input_image 并注入占位文本
      // info （模型可感知图片被省略，比静默丢弃或上游 400 更优）
      const supportsVision = capabilities?.supportsVision === true;
      const content: Array<Record<string, unknown>> = [];
      const text = readTextParts(message.content, 'text');
      if (text) {
        content.push({ type: 'input_text', text });
      }
      let sawImage = false;
      for (const part of message.content) {
        if (part.type === 'file' && part.mediaType.startsWith('image/')) {
          if (!supportsVision) {
            sawImage = true;
            continue;
          }
          content.push({
            type: 'input_image',
            image_url: toImageUrl(part.data, part.mediaType),
          });
        }
      }
      if (sawImage) {
        content.push({ type: 'input_text', text: NON_VISION_IMAGE_PLACEHOLDER });
      }
      if (content.length > 0) {
        input.push({ role: 'user', content });
      }
      continue;
    }

    if (message.role === 'assistant') {
      // info 本响应轮起始位置（占位思考项按轮插到轮首，保持「思考在前」的输入序）
      const turnStart = input.length;
      let reasoningItemEmitted = false;
      const carriedTexts: string[] = [];
      const hasToolCall = message.content.some((part) => part.type === 'tool-call');
      const requiresNow =
        requiresReasoningItem === 'allTurns' ||
        (requiresReasoningItem === 'toolTurns' && hasToolCall);

      // info 思考项回放：整项 JSON 签名重建 reasoning 输入项，置于该响应消息之前；
      // info 端点未声明密文能力则整体不回放（防切换端点后被不认识的输入形态拒绝）；
      // info 必回放时同步收集存证正文（供合成占位用）并对原生项做必文填充
      if (replayReasoningItems) {
        for (const part of message.content) {
          if (part.type !== 'reasoning') {
            continue;
          }
          if (requiresNow && part.text) {
            carriedTexts.push(part.text);
          }
          const reasoningItem = parseReasoningInputItem(part);
          if (reasoningItem) {
            // 重试轮剔除服务端已拒绝的加密推理密文，思考正文与工具历史保持
            if (dropEncryptedReasoning && typeof reasoningItem.encrypted_content === 'string') {
              continue;
            }
            input.push(requiresNow ? withRequiredReasoningText(reasoningItem) : reasoningItem);
            reasoningItemEmitted = true;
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

      // info 必回放合成：本轮产出过输入项而未发出思考项 → 按存证正文合成占位项插到轮首；
      // info 无产出的空轮不合成（端点只校验有内容的续写轮）
      if (requiresNow && !reasoningItemEmitted && input.length > turnStart) {
        const carried = carriedTexts.join('\n');
        input.splice(turnStart, 0, buildSyntheticReasoningItem(carried || 'reasoning unavailable'));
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
  // info 保留原始 inputSchema：清理层会去掉 patternProperties 等键，strict 判定需看原始语义
  const originalSchemas = new Map<string, unknown>();
  for (const tool of tools) {
    if (tool.type === 'function') {
      originalSchemas.set(tool.name, tool.inputSchema);
    }
  }
  // info strict 预检隔离：坏 schema 工具（enum/const 与 type 矛盾）单工具剔除，
  // info 防一个工具 400 掉整轮对话（隔离名单仅日志提示，不带工具继续请求）
  const { tools: validatedTools, quarantined } = quarantineInvalidTools(openAiTools);
  if (quarantined.length > 0) {
    aiLogger.warn(
      `[ResponsesTools] strict schema 预检隔离 ${quarantined.length} 个坏工具: [${quarantined.join(', ')}]`,
    );
  }
  return validatedTools.map((tool) => {
    const fn = tool.function as {
      name?: string;
      description?: string;
      parameters?: unknown;
    };
    // info strict 只能表达闭合对象：自由对象/布尔子 schema 等不可表达节点整工具回退非 strict，
    // info 避免把开放对象静默闭成空对象导致模型参数被丢弃
    const strictEligible =
      isRecordValue(fn.parameters) &&
      !hasUnrepresentableStrictNode(originalSchemas.get(fn.name ?? '') ?? fn.parameters);

    return {
      type: 'function',
      name: fn.name ?? '',
      description: fn.description ?? '',
      // info strict 模式 schema 加固（上游严格校验逐层要求 additionalProperties:false + required 全键）；
      // info 不可表达时保留开放语义并显式声明 strict:false
      parameters: strictEligible
        ? hardenSchemaForStrictMode(fn.parameters)
        : sanitizeSchemaForNonStrictResponses(fn.parameters),
      strict: strictEligible,
    };
  });
}

/**
 * strict 模式 JSON Schema 加固（OpenAI Responses strict:true 硬性要求）：
 * - 先探测 strict 无法表达的节点（自由对象/布尔子 schema 等），命中则整工具回退 strict:false；
 * - strict 路径：剥离不支持关键字，每个 object 节点强制 additionalProperties:false + required 全键；
 * - 非 strict 路径：保留开放对象语义，仅补齐 object 的 properties 防止 Responses 拒绝；
 * - 递归遍历 properties / items / anyOf / oneOf / allOf / $defs 分支；
 * - 非对象输入原样返回（容错）。
 */

/** strict 模式不支持的结构校验关键字（上游 400 逐个实证 + OpenAI structured outputs 文档） */
const STRICT_UNSUPPORTED_KEYWORDS = [
	'propertyNames',
	'patternProperties',
	'unevaluatedProperties',
	'unevaluatedItems',
	'if',
	'then',
	'else',
	'dependentSchemas',
	'dependentRequired',
	'contains',
	'minProperties',
	'maxProperties',
	'pattern',
	'format',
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
] as const;

/** 判定 strict 模式支持的 JSON Schema 类型值（上游仅接受 string 形态的六基础类型） */
function isSupportedSchemaType(type: unknown): boolean {
	return (
		type === 'string' ||
		type === 'number' ||
		type === 'boolean' ||
		type === 'integer' ||
		type === 'object' ||
		type === 'array' ||
		type === 'null'
	);
}

/** 规范化 strict 不支持的 type 值：anyOf 联合类型 → 任一受支持类型；其余回退 string */
function normalizeSchemaType(type: unknown): unknown {
	if (isSupportedSchemaType(type)) {
		return type;
	}
	if (Array.isArray(type)) {
		const supported = type.find((item) => isSupportedSchemaType(item));
		return supported ?? 'string';
	}
	return 'string';
}

/** 判定值是否为普通对象（排除数组与 null） */
function isRecordValue(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** strict 组合关键字 */
const STRICT_COMBINATOR_KEYS = ['anyOf', 'oneOf', 'allOf'] as const;

/** 判定对象节点是否为无约束开放对象（strict 无法表达，闭合后会丢失自由字段） */
function isBareOpenObject(node: Record<string, unknown>): boolean {
	return (
		node.type === 'object' &&
		!isRecordValue(node.properties) &&
		!Object.prototype.hasOwnProperty.call(node, 'additionalProperties') &&
		!Object.prototype.hasOwnProperty.call(node, '$ref') &&
		!STRICT_COMBINATOR_KEYS.some((key) => Array.isArray(node[key]))
	);
}

/**
 * 探测 strict 无法表达的 schema 节点（任一节点命中即整工具回退非 strict）：
 * - 布尔子 schema / 空 schema；
 * - patternProperties 或开放 additionalProperties（true / schema）；
 * - 无 properties 的裸对象；无 type/组合/$ref/not 的无约束节点；
 * - properties / items / prefixItems / 组合分支 / $defs 内的同类节点。
 */
export function hasUnrepresentableStrictNode(value: unknown): boolean {
	if (typeof value === 'boolean') {
		return true;
	}
	if (Array.isArray(value)) {
		return value.some((entry) => hasUnrepresentableStrictNode(entry));
	}
	if (!isRecordValue(value)) {
		return false;
	}
	const node = value;
	if (Object.keys(node).length === 0) {
		return true;
	}
	if (isRecordValue(node.patternProperties) && Object.keys(node.patternProperties).length > 0) {
		return true;
	}
	if (node.additionalProperties === true || isRecordValue(node.additionalProperties)) {
		return true;
	}
	if (isBareOpenObject(node)) {
		return true;
	}
	const hasCombinator = STRICT_COMBINATOR_KEYS.some((key) => Array.isArray(node[key]));
	const hasConcreteShape =
		node.type !== undefined ||
		isRecordValue(node.properties) ||
		hasCombinator ||
		typeof node.$ref === 'string' ||
		isRecordValue(node.not) ||
		node.items !== undefined;
	if (!hasConcreteShape) {
		return true;
	}
	if (isRecordValue(node.properties)) {
		for (const child of Object.values(node.properties)) {
			if (hasUnrepresentableStrictNode(child)) {
				return true;
			}
		}
	}
	if (node.items !== undefined) {
		if (hasUnrepresentableStrictNode(node.items)) {
			return true;
		}
	}
	if (Array.isArray(node.prefixItems)) {
		if (node.prefixItems.some((entry) => hasUnrepresentableStrictNode(entry))) {
			return true;
		}
	}
	for (const key of STRICT_COMBINATOR_KEYS) {
		const branches = node[key];
		if (Array.isArray(branches) && branches.some((entry) => hasUnrepresentableStrictNode(entry))) {
			return true;
		}
	}
	if (isRecordValue(node.$defs)) {
		for (const child of Object.values(node.$defs)) {
			if (hasUnrepresentableStrictNode(child)) {
				return true;
			}
		}
	}
	return false;
}

function hardenSchemaForStrictMode(schema: unknown): unknown {
	return sanitizeResponsesSchemaNode(schema, true);
}

/** 非 strict 路径：剥离不支持关键字并补齐 Responses 必需结构，但不闭合开放对象 */
function sanitizeSchemaForNonStrictResponses(schema: unknown): unknown {
	return sanitizeResponsesSchemaNode(schema, false);
}

/** 递归清洗 Responses 工具 schema；closeObjects 决定是否按 strict 规则闭合对象 */
function sanitizeResponsesSchemaNode(schema: unknown, closeObjects: boolean): unknown {
	if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
		return schema;
	}
	const source = schema as Record<string, unknown>;
	const node: Record<string, unknown> = {};
	// info 先剥 strict 不支持的关键字，再拷贝剩余字段
	for (const [key, value] of Object.entries(source)) {
		if ((STRICT_UNSUPPORTED_KEYWORDS as readonly string[]).includes(key)) {
			continue;
		}
		node[key] = value;
	}
	if (node.type !== undefined) {
		node.type = normalizeSchemaType(node.type);
	}
	if (node.type === 'object') {
		const properties = isRecordValue(node.properties) ? node.properties : undefined;
		if (properties) {
			// 递归加固每个属性子 schema
			node.properties = Object.fromEntries(
				Object.entries(properties).map(([key, value]) => [
					key,
					sanitizeResponsesSchemaNode(value, closeObjects),
				])
			);
		} else {
			// info 无属性节点补空 properties（上游 Responses 要求 object 节点字段齐全）
			node.properties = {};
		}
		if (closeObjects) {
			// info strict 模式禁止开放对象：无论用户是否声明统一强制 false
			node.additionalProperties = false;
			// info required 恒生成（含空数组）：上游 strict 要求所有 object 节点显式携带 required
			node.required = Object.keys(node.properties as Record<string, unknown>);
		} else if (
			// info 非 strict：仅完全裸对象显式开放，避免缺省 properties 被读成闭合空对象
			source.additionalProperties === undefined &&
			!isRecordValue(source.properties) &&
			!Object.prototype.hasOwnProperty.call(source, '$ref') &&
			!STRICT_COMBINATOR_KEYS.some((key) => Array.isArray(source[key]))
		) {
			node.additionalProperties = true;
		}
	}
	// info 分支/元素子 schema 递归（items 单 schema 或元组数组两种形态）
	if (node.items !== undefined) {
		node.items = Array.isArray(node.items)
			? node.items.map((item) => sanitizeResponsesSchemaNode(item, closeObjects))
			: sanitizeResponsesSchemaNode(node.items, closeObjects);
	}
	for (const keyword of STRICT_COMBINATOR_KEYS) {
		const branches = node[keyword];
		if (Array.isArray(branches)) {
			node[keyword] = branches.map((branch) => sanitizeResponsesSchemaNode(branch, closeObjects));
		}
	}
	if (isRecordValue(node.$defs)) {
		const defs = node.$defs;
		node.$defs = Object.fromEntries(
			Object.entries(defs).map(([key, value]) => [
				key,
				sanitizeResponsesSchemaNode(value, closeObjects),
			])
		);
	}
	return node;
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
import { appendCompactionTrigger } from '../ide/chat/nativeCompaction/responsesCompactionRequestCore';
// info vendorId 用于端点能力判定（思考密文 include 门控，缺省按无 vendor 处理）
export function buildResponsesBody(
  modelId: string,
  options: LanguageModelV3CallOptions,
  stream: boolean,
  vendorId?: string,
  baseUrl?: string,
  credentialRedaction = false,
  /** 专用压缩请求开关（普通对话请求恒 false，避免每轮触发压缩丢答案） */
  enableCompactionTrigger = false,
  /** 目录侧声明的端点能力位（supportsTools=false 时与内部解析取交集，驱动工具剥离） */
  declaredCapabilities?: ModelCapabilities,
  /** 本轮不再回放加密推理密文（服务端拒绝后的重试） */
  dropEncryptedReasoning = false,
): Record<string, unknown> {
  // info 端点思考密文能力（include 门控 + 请求侧思考项回放门控，同一个「端点认识 reasoning 项」声明）
  const resolved = resolveModelCapabilities(modelId, vendorId ?? '', 'openai-responses');
  // info 工具能力取交集：目录声明不支持原生工具时强制关闭（声明驱动，不依赖协议推断）
  const capabilities = shouldStripNativeTools(declaredCapabilities)
    ? { ...resolved, supportsTools: false }
    : resolved;
  // info 必回放派生：端点声明密文能力（认识思考项）且带 requires* 硬要求时启用；
  // info allTurns 优先（其为工具轮语义的超集），未声明密文能力的端点绝不合成（不认识该项形态）
  const replayReasoningItems = capabilities.requestsReasoningEncryptedContent === true;
  const requiresReasoningItem: 'allTurns' | 'toolTurns' | undefined = !replayReasoningItems
    ? undefined
    : capabilities.requiresReasoningContentForAllAssistantTurns === true
      ? 'allTurns'
      : capabilities.requiresReasoningContentForToolCalls === true
        ? 'toolTurns'
        : undefined;
  const { instructions, input } = toResponsesInput(
    // info 历史工具调用规范化（跨供应商重放 400 防护）+ 出站凭证脱敏（config 开关）
    redactTextPartsInPrompt(sanitizeToolCallHistory(options.prompt), credentialRedaction),
    {
      replayReasoningItems,
      requiresReasoningItem,
      // info 视觉守卫：端点能力位透传（supportsVision 决定 input_image 是否内联）
      capabilities,
      dropEncryptedReasoning,
    },
  );
  const body: Record<string, unknown> = {
    model: modelId,
    input,
    stream,
    // info 关闭服务端留存（codexOAuthAdapter store:false）：官方 Responses API
    // info store 默认 true 会在服务端保留输入输出副本；
    // info 本地推理后端（转发上游未知）不发 store 字段（部分代理拒绝该字段）
    ...(supportsStoreParam(baseUrl) ? { store: false } : {}),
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

  // info 采样参数整组门控：o 系/GPT-5/GPT-6 等固定温度
  // info 推理模型对显式采样参数（temperature/top_p）整组拒绝（出现即 400，与值无关），
  // info 门控命中时温度与核采样同组省略；常规模型正常透传
  const supportsSamplingParams = !isReasoningModelFixedTemperature(modelId);
  if (supportsSamplingParams && options.temperature !== undefined) {
    // info 非 0-2 钳位保持既有语义（此前 Math.min(…, 1) 限制上限导致高温度请求被静默改写）
    body.temperature = options.temperature;
  }
  if (supportsSamplingParams && options.topP !== undefined) {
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

  // info service tier 透传（openai 家族：顶层 service_tier 字段；其余家族 Responses 路径不消费）
  // info 族不支持或端点未声明时降级为省略，默认请求行为不变
  const advertisedTiers = providerOptions?.openai?.serviceTiers;
  const serviceTierDecision = resolveServiceTierForRequest({
    family: 'openai',
    requested: providerOptions?.openai?.serviceTier,
    ...(Array.isArray(advertisedTiers)
      ? {
          advertisedTiers: advertisedTiers.filter(
            (tier): tier is string => typeof tier === 'string',
          ),
        }
      : {}),
  });
  if (serviceTierDecision.tier) {
    body.service_tier = serviceTierDecision.tier;
  } else if (serviceTierDecision.degraded) {
    aiLogger.info(
      `[Responses] service tier 降级为默认档: reason=${serviceTierDecision.omittedReason ?? 'unknown'}`,
    );
  }

  // info OpenRouter 网关路由：顶层 provider 字段（order/only）+ session_id 粘性路由
  // info （仅 OpenRouter host 生效；路由偏好来自 providerOptions.openrouter）
  applyGatewayRoutingParams(
    body,
    {
      isOpenRouterHost: isOpenRouterBaseUrl(baseUrl),
      openRouterRouting: providerOptions?.openrouter as
        | { order?: string[]; only?: string[] }
        | undefined,
    },
    providerOptions?.openrouter && typeof providerOptions.openrouter === 'object'
      ? String((providerOptions.openrouter as { sessionId?: unknown }).sessionId ?? '') || undefined
      : undefined
  );

  if (options.maxOutputTokens !== undefined) {
    // info provider 级输出天花板钳制（目录 maxTokens 常为上下文窗口口径，超真实上限被上游 400）
    body.max_output_tokens = clampProviderOutputTokens(options.maxOutputTokens);
  }

  // info Responses API 无 top-level stop 字段：stopSequences 有意丢弃
  // info（上游不识别该字段；终止语义由模型自主结束或 max_output_tokens 承载）

  const toolChoice = toResponsesToolChoice(options.toolChoice);
  if (toolChoice) {
    body.tool_choice = toolChoice;
  }

  const textFormat = toResponsesTextFormat(options.responseFormat);
  if (textFormat) {
    body.text = textFormat;
  }

  // info 工具能力剥离：端点不支持原生 function calling 时移除 tools 与 tool_choice
  stripNativeToolsFromBody(body, capabilities);

  // info 原生压缩触发：仅专用压缩请求（enableCompactionTrigger=true）且开关开启时追加
  if (
    enableCompactionTrigger &&
    ['1', 'true', 'on'].includes((process.env.YUAN_NATIVE_COMPACTION ?? '').trim().toLowerCase())
  ) {
    return appendCompactionTrigger({ body, enabled: true });
  }

  return body;
}
