/**
 * toolResultContentCore — 工具结果多模态输出投影纯核心（洋葱圈 Core 层）。
 *
 * 把工具结果 content 输出拆为「文本 + 可提升的图片附件」：
 * - 内联 base64 图片不再被序列化成文本塞进 tool 消息正文；
 * - 视觉模型下图片提升到后续用户消息的多模态通道，纯文本模型替换为占位说明；
 * - 已外置引用/占位文本/非图片文件只保留简短文本，不携带二进制载荷。
 */

import type { ToolResultOutput } from '@ai-sdk/provider-utils';

/** 工具结果图片占位文本（视觉模型：图片已提升至后续消息） */
export const TOOL_RESULT_IMAGE_ATTACHED_TEXT = '[image attached in following message]';

/** 工具结果图片占位文本（非视觉模型） */
export const TOOL_RESULT_IMAGE_OMITTED_TEXT = '[image omitted: model does not support vision]';

/** 工具结果非图片文件占位文本（不携带二进制载荷） */
export const TOOL_RESULT_FILE_OMITTED_TEXT = '[file omitted: binary payload not inlined]';

/** 单个提升到用户消息的图片附件 */
export interface ToolResultImageAttachment {
  /** 可发送的图片地址（data URL 或 http(s) URL） */
  url: string;
}

/** 工具结果投影结果 */
export interface ToolResultProjection {
  /** 进入 tool 消息正文的文本 */
  text: string;
  /** 需要提升到后续用户消息的图片附件（按出现顺序） */
  images: ToolResultImageAttachment[];
}

/** 投影选项 */
export interface ToolResultProjectionOptions {
  /** 目标模型是否支持视觉输入 */
  supportsVision: boolean;
  /** 是否把内联图片提升到多模态通道（false 时只保留文本占位） */
  hoistImages: boolean;
}

/** data URL 形态的内联图片（声明 image/* 且含 base64 载荷） */
const DATA_IMAGE_URL_RE = /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/i;

/** 裸 base64 字符集 */
const BASE64_BODY_RE = /^[A-Za-z0-9+/=\s]+$/;

/** 有效内联图片 base64 的最小长度（过短视为占位/脏数据） */
const MIN_INLINE_IMAGE_CHARS = 64;

/** 判定字符串是否为可发送的内联图片数据（data URL 或裸 base64） */
export function isInlineImagePayload(raw: unknown): raw is string {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (trimmed.startsWith('data:')) {
    return DATA_IMAGE_URL_RE.test(trimmed);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return false;
  }
  if (trimmed.length < MIN_INLINE_IMAGE_CHARS) {
    return false;
  }
  return BASE64_BODY_RE.test(trimmed);
}

/** 判定字符串是否为可提升的图片地址（内联图片或 http(s) 地址） */
export function isHoistableImageUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return true;
  }
  return isInlineImagePayload(trimmed);
}

/** 组装图片地址：data URL 透传、http(s) 透传、裸 base64 拼成 data URL */
function buildImageUrl(data: string, mediaType: string): string {
  const trimmed = data.trim();
  if (/^(data:|https?:\/\/)/i.test(trimmed)) {
    return trimmed;
  }
  const mime =
    typeof mediaType === 'string' && mediaType.startsWith('image/')
      ? mediaType
      : 'image/png';
  return `data:${mime};base64,${trimmed.replace(/\s+/g, '')}`;
}

/** 安全序列化未知对象（限制长度，避免异常形态夹带巨型载荷） */
function safeStringify(value: unknown): string {
  try {
    const text = JSON.stringify(value ?? null);
    return typeof text === 'string' ? text.slice(0, 4000) : String(value ?? '');
  } catch {
    return String(value ?? '');
  }
}

/**
 * 工具结果输出投影：按 AI SDK ToolResultOutput 形状拆出文本与图片附件。
 * 非 content 形状沿用既有文本/JSON 语义；content 形状逐块处理，永不把图片 base64
 * 序列化为 tool 正文文本。
 */
export function projectToolResultOutput(
  output: unknown,
  options: ToolResultProjectionOptions,
): ToolResultProjection {
  if (!output || typeof output !== 'object') {
    return { text: String(output ?? ''), images: [] };
  }
  const record = output as { type?: unknown; value?: unknown; text?: unknown; reason?: unknown };
  if (record.type === 'text' || record.type === 'error-text') {
    return { text: String(record.value ?? ''), images: [] };
  }
  if (record.type === 'json' || record.type === 'error-json') {
    return { text: JSON.stringify(record.value ?? null), images: [] };
  }
  if (record.type === 'execution-denied') {
    const reason = typeof record.reason === 'string' ? record.reason : '';
    return { text: `[tool execution denied${reason ? `: ${reason}` : ''}]`, images: [] };
  }
  if (record.type !== 'content' || !Array.isArray(record.value)) {
    if (typeof record.text === 'string') {
      return { text: record.text, images: [] };
    }
    return { text: safeStringify(output), images: [] };
  }
  const lines: string[] = [];
  const images: ToolResultImageAttachment[] = [];
  /** 收集图片块：可提升且视觉可用则挂到后续用户消息，否则写占位/引用文本 */
  const pushImage = (rawData: unknown, mediaType: string): void => {
    if (isInlineImagePayload(rawData)) {
      if (options.supportsVision && options.hoistImages) {
        images.push({ url: buildImageUrl(rawData, mediaType) });
        lines.push(TOOL_RESULT_IMAGE_ATTACHED_TEXT);
      } else if (!options.supportsVision) {
        lines.push(TOOL_RESULT_IMAGE_OMITTED_TEXT);
      } else {
        lines.push('[image omitted]');
      }
      return;
    }
    // info 已外置引用/占位文本等非 base64 形态：保留原文本让模型知道图片来源与路径
    const text = typeof rawData === 'string' ? rawData.trim() : '';
    lines.push(text.length > 0 ? text.slice(0, 500) : TOOL_RESULT_IMAGE_OMITTED_TEXT);
  };
  /** 收集 URL 形态图片/文件块 */
  const pushUrl = (rawUrl: unknown, mediaTypeHint?: string): void => {
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!url) {
      lines.push(TOOL_RESULT_IMAGE_OMITTED_TEXT);
      return;
    }
    if (isHoistableImageUrl(url)) {
      if (options.supportsVision && options.hoistImages) {
        images.push({ url: buildImageUrl(url, mediaTypeHint ?? 'image/png') });
        lines.push(TOOL_RESULT_IMAGE_ATTACHED_TEXT);
      } else if (!options.supportsVision) {
        lines.push(TOOL_RESULT_IMAGE_OMITTED_TEXT);
      } else {
        lines.push('[image omitted]');
      }
      return;
    }
    lines.push(url.slice(0, 500));
  };
  for (const item of record.value) {
    if (!item || typeof item !== 'object') {
      if (item !== undefined && item !== null) {
        lines.push(String(item));
      }
      continue;
    }
    const block = item as Record<string, unknown>;
    const type = typeof block.type === 'string' ? block.type : '';
    if (type === 'text') {
      if (typeof block.text === 'string') {
        lines.push(block.text);
      }
      continue;
    }
    if (type === 'image-data' || type === 'media') {
      pushImage(block.data, typeof block.mediaType === 'string' ? block.mediaType : '');
      continue;
    }
    if (type === 'file-data') {
      const mediaType = typeof block.mediaType === 'string' ? block.mediaType : '';
      if (mediaType.startsWith('image/')) {
        pushImage(block.data, mediaType);
      } else {
        lines.push(
          `${TOOL_RESULT_FILE_OMITTED_TEXT}${mediaType ? ` (${mediaType})` : ''}`,
        );
      }
      continue;
    }
    if (type === 'image-url' || type === 'file-url') {
      const mediaType = typeof block.mediaType === 'string' ? block.mediaType : '';
      if (type === 'file-url' && mediaType && !mediaType.startsWith('image/')) {
        lines.push(`${TOOL_RESULT_FILE_OMITTED_TEXT} (${mediaType})`);
      } else {
        pushUrl(block.url, mediaType || undefined);
      }
      continue;
    }
    if (type === 'image-file-id' || type === 'file-id') {
      const id = typeof block.fileId === 'string' ? block.fileId : '';
      lines.push(id ? `[file reference: ${id.slice(0, 120)}]` : '[file reference]');
      continue;
    }
    if (type === 'image' && block.source && typeof block.source === 'object') {
      const source = block.source as Record<string, unknown>;
      const mediaType = typeof source.media_type === 'string' ? source.media_type : '';
      pushImage(source.data, mediaType);
      continue;
    }
    lines.push(`[unsupported tool result block: ${type || 'unknown'}]`);
  }
  return { text: lines.join('\n'), images };
}

/**
 * 工具 execute 返回值归一为 AI SDK ToolResultOutput。
 * 已声明的多模态 content 形状原样保留（图片载荷交给请求投影层提升/占位），
 * 字符串转 text，其余对象序列化为文本，避免 SDK 默认 json 包装把图片 base64 灌进工具正文。
 * @param output 工具 execute 原始返回值
 * @returns AI SDK ToolResultOutput
 */
export function resolveToolResultModelOutput(output: unknown): ToolResultOutput {
  if (typeof output === 'string') {
    return { type: 'text', value: output };
  }
  if (output && typeof output === 'object' && !Array.isArray(output)) {
    const record = output as Record<string, unknown>;
    const type = typeof record.type === 'string' ? record.type : '';
    if (type === 'text' || type === 'error-text') {
      return typeof record.value === 'string'
        ? { type, value: record.value }
        : { type: 'text', value: safeStringify(record.value) };
    }
    if (type === 'content' && Array.isArray(record.value)) {
      return output as ToolResultOutput;
    }
    if (type === 'execution-denied') {
      return {
        type,
        ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
      };
    }
  }
  const text = safeStringify(output);
  return { type: 'text', value: text === 'null' ? '' : text };
}
