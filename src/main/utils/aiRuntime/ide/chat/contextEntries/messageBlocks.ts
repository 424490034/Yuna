/**
 * 消息内容块工具（结构化条目 ↔ AI SDK 消息）
 *
 * 口径：
 * - 条目只保存结构（text/thinking/tool-call/tool-result/image 与引用块），正文投影由块派生；
 * - 旧数据没有 blocks 时按 content 投影为单个文本块，保证旧会话可读可续；
 * - 投影到发送视图时按角色选择合法内容形态，工具结果不再退化为字符串；
 * - 块类型与解析/文本投影原语统一引用持久层（sessionMessageBlocksCore），本模块只做 SDK 投影。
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
  FileRefContentBlock,
  ImageContentBlock,
  ImageRefContentBlock,
  MessageContentBlock,
  MessageContextEntry,
  PasteRefContentBlock,
  ThinkingContentBlock,
  ToolCallContentBlock,
  ToolResultContentBlock,
} from './types';

// info 块类型解析与文本投影原语由持久层承载（与落库口径同口径），此处按旧出口名再导出
export {
  blocksFromText,
  hasNonTextBlocks,
  parseMessageBlocks,
  refBlocksFromParts,
  textOfBlocks,
} from '../../session/sessionMessageBlocksCore';
// info 模块内投影函数消费同一原语（本地绑定，避免再导出符号不可直接调用）
import {
  blocksFromText as blocksFromTextLocal,
  textOfBlocks as textOfBlocksLocal,
} from '../../session/sessionMessageBlocksCore';
// info 思考块级时长读取（直接字段 / providerOptions / providerMetadata 三来源）
import { readThinkingDurationMs } from '../../../core/thinkingDurationCore';

/**
 * 取条目块（缺省投影为文本块）
 *
 * 消费顺序：blocks 优先；无 blocks 回退 content 文本投影（旧数据兼容）。
 */
export function resolveMessageBlocks(
  entry: Pick<MessageContextEntry, 'content' | 'blocks'>,
): MessageContentBlock[] {
  return entry.blocks && entry.blocks.length > 0 ? entry.blocks : blocksFromTextLocal(entry.content);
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
    return { content: message.content, blocks: blocksFromTextLocal(message.content) };
  }
  const blocks: MessageContentBlock[] = [];
  for (const part of message.content) {
    const block = blockFromPart(part);
    if (block) {
      blocks.push(block);
    }
  }
  return { content: textOfBlocksLocal(blocks), blocks };
}

/** JSON 序列化（循环引用等异常返回空字符串） */
function safeJsonText(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/** 工具结果图片占位行（发送前预算剔除/多模态提升产生的非语义占位，不参与正文比对） */
const IGNORED_TOOL_IMAGE_PLACEHOLDERS = new Set([
  '[image omitted: provider image limit]',
  '[image omitted: model does not support vision]',
  '[image attached in following message]',
  '[image omitted]',
]);

/**
 * 工具结果多模态 content 输出转可比较文本：
 * 只保留文本块语义，图片/文件二进制载荷不参与比对（预算剔除与多模态提升会造成
 * 发送视图与条目的图片块存在性差异，但正文文本必须一致，不能误报正文漂移）。
 */
function toolContentOutputText(value: readonly unknown[]): string {
  const lines: string[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const block = item as Record<string, unknown>;
    if (block.type !== 'text' || typeof block.text !== 'string') {
      continue;
    }
    if (IGNORED_TOOL_IMAGE_PLACEHOLDERS.has(block.text.trim())) {
      continue;
    }
    lines.push(block.text);
  }
  return lines.join('\n');
}

/** 工具结果输出转可比较文本：text/json 包装归一为底层文本，content 输出仅保留文本语义 */
function toolResultOutputText(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  if (output && typeof output === 'object' && !Array.isArray(output)) {
    const record = output as Record<string, unknown>;
    if ((record.type === 'text' || record.type === 'error-text') && typeof record.value === 'string') {
      return record.value;
    }
    if (record.type === 'json') {
      return typeof record.value === 'string' ? record.value : safeJsonText(record.value);
    }
    if (record.type === 'content' && Array.isArray(record.value)) {
      return toolContentOutputText(record.value);
    }
  }
  return safeJsonText(output);
}

/** 可比较文本投影：工具结果按底层文本归一，其余按标准块文本投影 */
export function comparableTextOfBlocks(blocks: readonly MessageContentBlock[]): string {
  return blocks
    .map((block) =>
      block.type === 'tool-result' ? toolResultOutputText(block.output) : textOfBlocksLocal([block]),
    )
    .join('\n');
}

/** 消息可比较文本投影（账本一致性核验与 legacy 尾部去重共用） */
export function comparableMessageContent(message: ModelMessage): string {
  return comparableTextOfBlocks(blocksFromModelMessage(message).blocks);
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
    const durationMs = readThinkingDurationMs(record);
    return {
      type: 'thinking',
      text: record.text,
      ...(durationMs !== undefined ? { durationMs } : {}),
    };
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

/** 工具结果 content 输出分片类型 */
type ToolContentOutputPart = Extract<ToolResultOutput, { type: 'content' }>['value'][number];

/** 工具结果 content 单个分片投影（保留文本/图片/文件块结构，未知分片丢弃） */
function toToolContentOutputPart(item: unknown): ToolContentOutputPart | null {
  if (!item || typeof item !== 'object') {
    return null;
  }
  const record = item as Record<string, unknown>;
  if (record.type === 'text' && typeof record.text === 'string') {
    return { type: 'text', text: record.text };
  }
  if (record.type === 'media' && typeof record.data === 'string' && typeof record.mediaType === 'string') {
    return { type: 'media', data: record.data, mediaType: record.mediaType };
  }
  if (
    record.type === 'file-data' &&
    typeof record.data === 'string' &&
    typeof record.mediaType === 'string'
  ) {
    return {
      type: 'file-data',
      data: record.data,
      mediaType: record.mediaType,
      ...(typeof record.filename === 'string' ? { filename: record.filename } : {}),
    };
  }
  if (record.type === 'file-url' && typeof record.url === 'string') {
    return { type: 'file-url', url: record.url };
  }
  if (record.type === 'image-data' && typeof record.data === 'string' && typeof record.mediaType === 'string') {
    return { type: 'image-data', data: record.data, mediaType: record.mediaType };
  }
  if (record.type === 'image-url' && typeof record.url === 'string') {
    return { type: 'image-url', url: record.url };
  }
  return null;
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
    // info 多模态内容块输出原样保留：图片/媒体块不能被降级为 json 文本
    if (record.type === 'content' && Array.isArray(record.value)) {
      const value: ToolContentOutputPart[] = [];
      for (const item of record.value) {
        const part = toToolContentOutputPart(item);
        if (part) {
          value.push(part);
        }
      }
      return { type: 'content', value };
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

/** 引用块 → 可读文本占位（引用结构不内联 base64/paste 全文，SDK 投影降级为文本提示） */
function refBlockPlaceholder(block: ImageRefContentBlock | FileRefContentBlock | PasteRefContentBlock): TextPart {
  if (block.type === 'paste-ref') {
    // info 粘贴占位文案与持久层文本投影同口径（sessionMessageBlocksCore），不内联全文
    return { type: 'text', text: `[粘贴文本: ${block.name}]` };
  }
  return {
    type: 'text',
    text: block.type === 'image-ref' ? `[附件图片: ${block.relPath}]` : `[附件文件: ${block.relPath}]`,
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
    } else if (block.type === 'image') {
      parts.push({ type: 'file', data: block.data, mediaType: block.mediaType });
    } else {
      parts.push(refBlockPlaceholder(block));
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
    if (block.type === 'image-ref' || block.type === 'file-ref') {
      parts.push(refBlockPlaceholder(block));
      continue;
    }
    parts.push({ type: 'text', text: block.type === 'text' || block.type === 'thinking' ? block.text : textOfBlocksLocal([block]) });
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
        output: { type: 'text', value: textOfBlocksLocal([block]) },
      });
    }
  }
  return parts;
}
