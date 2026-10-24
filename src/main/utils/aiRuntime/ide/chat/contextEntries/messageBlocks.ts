/**
 * 消息内容块工具（结构化条目 ↔ AI SDK 消息）
 *
 * 口径：
 * - 条目只保存结构（text/thinking/tool-call/tool-result/image），正文投影由块派生；
 * - 旧数据没有 blocks 时按 content 投影为单个文本块，保证旧会话可读可续；
 * - 投影到发送视图时按角色选择合法内容形态，工具结果不再退化为字符串。
 */
import type {
  AssistantContent,
  ImagePart,
  ModelMessage,
  TextPart,
  ToolCallPart,
  ToolContent,
  ToolResultPart,
  UserContent,
} from 'ai';
import type { JSONValue } from '@ai-sdk/provider';
import type { ProviderOptions, ReasoningPart, ToolResultOutput } from '@ai-sdk/provider-utils';
import type {
  ImageContentBlock,
  MessageContentBlock,
  MessageContextEntry,
  ThinkingContentBlock,
  ToolCallContentBlock,
  ToolResultContentBlock,
} from './types';

/** 取块列表的文本投影 */
export function textOfBlocks(blocks: readonly MessageContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'text' || block.type === 'thinking') {
      parts.push(block.text);
      continue;
    }
    if (block.type === 'tool-call') {
      parts.push(`${block.toolName}(${safeJson(block.input)})`);
      continue;
    }
    if (block.type === 'tool-result') {
      parts.push(typeof block.output === 'string' ? block.output : safeJson(block.output));
      continue;
    }
    parts.push(`[image:${block.mediaType}]`);
  }
  return parts.join('\n');
}

/** 文本转文本块 */
export function blocksFromText(text: string): MessageContentBlock[] {
  return [{ type: 'text', text }];
}

/** 安全序列化（循环引用等异常回退为空对象字面量） */
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/** 判断块数组是否含非文本块 */
export function hasNonTextBlocks(blocks: readonly MessageContentBlock[]): boolean {
  return blocks.some((block) => block.type !== 'text');
}

/**
 * 解析持久化的块数组
 *
 * @param value 原始值
 * @returns 合法块数组；非数组或全部非法返回 null
 */
export function parseMessageBlocks(value: unknown): MessageContentBlock[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const blocks: MessageContentBlock[] = [];
  for (const item of value) {
    const block = parseBlock(item);
    if (block) {
      blocks.push(block);
    }
  }
  return blocks.length > 0 ? blocks : null;
}

/** 解析单个块 */
function parseBlock(value: unknown): MessageContentBlock | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.type === 'text' && typeof record.text === 'string') {
    return { type: 'text', text: record.text };
  }
  if (record.type === 'thinking' && typeof record.text === 'string') {
    return {
      type: 'thinking',
      text: record.text,
      ...(typeof record.signature === 'string' ? { signature: record.signature } : {}),
    };
  }
  if (
    record.type === 'tool-call' &&
    typeof record.toolCallId === 'string' &&
    typeof record.toolName === 'string'
  ) {
    return {
      type: 'tool-call',
      toolCallId: record.toolCallId,
      toolName: record.toolName,
      input: record.input,
    };
  }
  if (
    record.type === 'tool-result' &&
    typeof record.toolCallId === 'string' &&
    typeof record.toolName === 'string'
  ) {
    return {
      type: 'tool-result',
      toolCallId: record.toolCallId,
      toolName: record.toolName,
      output: record.output,
    };
  }
  if (record.type === 'image' && typeof record.mediaType === 'string' && typeof record.data === 'string') {
    return { type: 'image', mediaType: record.mediaType, data: record.data };
  }
  return null;
}

/** 取条目块（缺省投影为文本块） */
export function resolveMessageBlocks(
  entry: Pick<MessageContextEntry, 'content' | 'blocks'>,
): MessageContentBlock[] {
  return entry.blocks && entry.blocks.length > 0 ? entry.blocks : blocksFromText(entry.content);
}

/** 字节数据转 base64 文本 */
function toBase64(value: Uint8Array | ArrayBuffer): string {
  return Buffer.from(value instanceof ArrayBuffer ? new Uint8Array(value) : value).toString('base64');
}

/** 图片载荷转可持久化文本 */
function imageDataToString(image: unknown): string {
  if (typeof image === 'string') {
    return image;
  }
  if (image instanceof URL) {
    return image.href;
  }
  if (image instanceof Uint8Array || image instanceof ArrayBuffer) {
    return toBase64(image);
  }
  return '';
}

/**
 * 由模型消息投影出正文与块
 *
 * @param message 模型消息
 * @returns 文本投影与结构化块
 */
export function blocksFromModelMessage(message: ModelMessage): {
  content: string;
  blocks: MessageContentBlock[];
} {
  if (typeof message.content === 'string') {
    return { content: message.content, blocks: blocksFromText(message.content) };
  }
  const blocks: MessageContentBlock[] = [];
  for (const part of message.content) {
    const block = blockFromPart(part);
    if (block) {
      blocks.push(block);
    }
  }
  return { content: textOfBlocks(blocks), blocks };
}

/** 由 AI SDK 内容分片投影块 */
function blockFromPart(part: unknown): MessageContentBlock | null {
  if (!part || typeof part !== 'object') {
    return null;
  }
  const record = part as Record<string, unknown>;
  if (record.type === 'text' && typeof record.text === 'string') {
    return { type: 'text', text: record.text };
  }
  if (record.type === 'reasoning' && typeof record.text === 'string') {
    return { type: 'thinking', text: record.text };
  }
  if (record.type === 'tool-call') {
    return {
      type: 'tool-call',
      toolCallId: String(record.toolCallId ?? ''),
      toolName: String(record.toolName ?? ''),
      input: record.input,
    };
  }
  if (record.type === 'tool-result') {
    return {
      type: 'tool-result',
      toolCallId: String(record.toolCallId ?? ''),
      toolName: String(record.toolName ?? ''),
      output: record.output,
    };
  }
  if (record.type === 'image') {
    return {
      type: 'image',
      mediaType: typeof record.mediaType === 'string' ? record.mediaType : 'image/png',
      data: imageDataToString(record.image),
    };
  }
  if (record.type === 'file') {
    const mediaType = typeof record.mediaType === 'string' ? record.mediaType : 'application/octet-stream';
    if (mediaType.startsWith('image/')) {
      return { type: 'image', mediaType, data: imageDataToString(record.data) };
    }
    return { type: 'text', text: `[file:${mediaType}]` };
  }
  return null;
}

/** 未知值转 JSON 值（不可序列化部分降级为字符串） */
function toJsonValue(value: unknown): JSONValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJsonValue(item));
  }
  if (typeof value === 'object') {
    const result: Record<string, JSONValue> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = toJsonValue(item);
    }
    return result;
  }
  return String(value);
}

/** 结果载荷转 AI SDK 工具结果输出 */
function toToolResultOutput(output: unknown): ToolResultOutput {
  if (typeof output === 'string') {
    return { type: 'text', value: output };
  }
  if (output && typeof output === 'object') {
    const record = output as Record<string, unknown>;
    if ((record.type === 'text' || record.type === 'error-text') && typeof record.value === 'string') {
      return { type: record.type, value: record.value };
    }
    if (record.type === 'json') {
      return { type: 'json', value: toJsonValue(record.value) };
    }
    if (record.type === 'execution-denied') {
      return {
        type: 'execution-denied',
        ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
      };
    }
  }
  return { type: 'json', value: toJsonValue(output) };
}

/** 思考签名转 provider 选项 */
function thinkingOptions(block: ThinkingContentBlock): { providerOptions?: ProviderOptions } {
  if (!block.signature) {
    return {};
  }
  return { providerOptions: { anthropic: { signature: block.signature } } };
}

/** 图片块转 SDK 图片分片 */
function toImagePart(block: ImageContentBlock): ImagePart {
  return {
    type: 'image',
    image: /^https?:\/\//i.test(block.data) ? new URL(block.data) : block.data,
    mediaType: block.mediaType,
  };
}

/** 工具结果块转 SDK 分片 */
function toToolResultPart(block: ToolResultContentBlock): ToolResultPart {
  return {
    type: 'tool-result',
    toolCallId: block.toolCallId,
    toolName: block.toolName,
    output: toToolResultOutput(block.output),
  };
}

/** 工具调用块转 SDK 分片 */
function toToolCallPart(block: ToolCallContentBlock): ToolCallPart {
  return {
    type: 'tool-call',
    toolCallId: block.toolCallId,
    toolName: block.toolName,
    input: block.input,
  };
}

/** 块 → assistant 内容分片 */
export function toAssistantContent(blocks: readonly MessageContentBlock[]): Exclude<AssistantContent, string> {
  const parts: Exclude<AssistantContent, string> = [];
  for (const block of blocks) {
    if (block.type === 'text') {
      parts.push({ type: 'text', text: block.text } satisfies TextPart);
    } else if (block.type === 'thinking') {
      parts.push({ type: 'reasoning', text: block.text, ...thinkingOptions(block) } satisfies ReasoningPart);
    } else if (block.type === 'tool-call') {
      parts.push(toToolCallPart(block));
    } else if (block.type === 'tool-result') {
      parts.push(toToolResultPart(block));
    } else {
      parts.push({ type: 'file', data: block.data, mediaType: block.mediaType });
    }
  }
  return parts;
}

/** 块 → user 内容分片 */
export function toUserContent(blocks: readonly MessageContentBlock[]): Exclude<UserContent, string> {
  const parts: Exclude<UserContent, string> = [];
  for (const block of blocks) {
    if (block.type === 'image') {
      parts.push(toImagePart(block));
      continue;
    }
    parts.push({ type: 'text', text: block.type === 'text' || block.type === 'thinking' ? block.text : textOfBlocks([block]) });
  }
  return parts;
}

/** 块 → tool 内容分片 */
export function toToolContent(blocks: readonly MessageContentBlock[]): ToolContent {
  const parts: ToolContent = [];
  for (const block of blocks) {
    if (block.type === 'tool-result') {
      parts.push(toToolResultPart(block));
    } else {
      parts.push({
        type: 'tool-result',
        toolCallId: '',
        toolName: '',
        output: { type: 'text', value: textOfBlocks([block]) },
      });
    }
  }
  return parts;
}
