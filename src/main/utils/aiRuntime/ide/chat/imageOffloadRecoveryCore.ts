/**
 * imageOffloadRecoveryCore — 图片 offload 失败恢复纯核心（洋葱圈 Core 层）。
 *
 * 路由返回图片预算拒绝时，从错误链读取错误码与需占位的最旧图片数量；
 * 按请求顺序把历史输入中的最旧图片替换为固定占位文本：
 * 仅处理 user 附件图片与工具结果多模态图片，跳过助手输出与已占位图片；
 * 返回新历史数组，不修改入参条目。
 */

import { IMAGE_OMISSION_TEXT } from '../../core/providerImageBudgetClampCore';
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
  stringifyAgentAssistantPayload,
} from './structuredAssistantCore';

/** 图片预算拒绝错误码（路由要求调用方占位最旧图片） */
export const IMAGE_OFFLOAD_REQUIRED_CODE = 'IMAGE_OFFLOAD_REQUIRED';

/** 请求错误透传字段（供插件事件消费） */
export interface RequestErrorFailureFields {
  /** 机器可读错误码 */
  code?: string;
  /** 需要额外占位的最旧图片数量 */
  offloadImages?: number;
}

/** 错误链走查时读取的子对象字段 */
const ERROR_CHILD_KEYS = ['cause', 'failure', 'data', 'error', 'details', 'response'] as const;

/** 错误链走查时可解析 JSON 的文本字段 */
const ERROR_BODY_KEYS = ['body', 'responseBody', 'responseText'] as const;

/** 文本中的图片占位数量提示（最旧图片占位错误文案形态） */
const OFFLOAD_COUNT_MESSAGE_PATTERN = /(\d+)\s+more oldest occurrence\(s\) must be offloaded\./i;

/** 文本中的图片占位数量 JSON 字段形态 */
const OFFLOAD_COUNT_TEXT_PATTERN = /"offloadImages"\s*:\s*(\d+)/;

/** 详情串中的图片占位数量形态（offloadImages=N） */
const OFFLOAD_COUNT_DETAIL_PATTERN = /\boffloadImages=(\d+)/;

/** 历史条目最小可处理形状 */
export interface OffloadableHistoryItem {
  /** 消息角色 */
  role: string;
  /** 可见/结构化正文 */
  content: string;
  /** 渲染层附件分片 */
  parts?: unknown[];
  /** 持久化结构化块（附件引用优先） */
  blocks?: unknown[];
  /** 模型实际看到用户文本快照 */
  modelContent?: string;
}

/** 图片占位游标（跨条目共享剩余数量与已占位计数） */
interface OffloadCursor {
  /** 还需占位的图片数量 */
  remaining: number;
  /** 已占位的图片数量 */
  offloaded: number;
}

/** 判定值是否为普通记录对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取正整数（安全整数且大于 0，否则 undefined） */
function readPositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

/** 解析错误链中可用的文本字段（JSON 形态尝试解析为对象） */
function collectErrorTextFields(record: Record<string, unknown>): string[] {
  const texts: string[] = [];
  for (const key of ERROR_BODY_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      texts.push(value);
    }
  }
  for (const key of ['message', 'detail'] as const) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      texts.push(value);
    }
  }
  return texts;
}

/** 从文本中读取占位数量（直接匹配提示文案或 JSON 字段） */
function readOffloadCountFromText(text: string): number | undefined {
  const messageMatch = OFFLOAD_COUNT_MESSAGE_PATTERN.exec(text);
  if (messageMatch) {
    const count = readPositiveInteger(Number(messageMatch[1]));
    if (count !== undefined) {
      return count;
    }
  }
  const jsonMatch = OFFLOAD_COUNT_TEXT_PATTERN.exec(text);
  if (jsonMatch) {
    return readPositiveInteger(Number(jsonMatch[1]));
  }
  const detailMatch = OFFLOAD_COUNT_DETAIL_PATTERN.exec(text);
  if (detailMatch) {
    return readPositiveInteger(Number(detailMatch[1]));
  }
  return undefined;
}

/**
 * 沿错误链读取请求错误码与图片占位数量。
 *
 * 支持直接字段、嵌套 cause/failure/data/error、响应体 JSON 文本与错误文案提示；
 * 仅返回结构化可信值，非法数量忽略。
 */
export function extractRequestErrorFailureFields(error: unknown): RequestErrorFailureFields {
  /** 待走查对象队列（BFS，限制总数防异常链膨胀） */
  const queue: unknown[] = [error];
  /** 已访问对象集合（防循环引用） */
  const seen = new Set<object>();
  /** 命中的错误码 */
  let code: string | undefined;
  /** 命中的图片占位数量 */
  let offloadImages: number | undefined;
  /** 文本中是否出现图片占位错误码 */
  let sawOffloadCodeInText = false;
  /** 走查节点预算 */
  let visited = 0;
  while (queue.length > 0 && visited < 32) {
    const current = queue.shift();
    visited += 1;
    let record: Record<string, unknown> | undefined;
    if (isRecord(current)) {
      if (seen.has(current)) {
        continue;
      }
      seen.add(current);
      record = current;
    } else if (typeof current === 'string') {
      const trimmed = current.trim();
      if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && trimmed.length > 2) {
        try {
          queue.push(JSON.parse(trimmed) as unknown);
        } catch {
          // 非 JSON 文本按普通错误文案处理
        }
      }
      if (!sawOffloadCodeInText && current.includes(IMAGE_OFFLOAD_REQUIRED_CODE)) {
        sawOffloadCodeInText = true;
      }
      if (offloadImages === undefined) {
        offloadImages = readOffloadCountFromText(current);
        if (offloadImages !== undefined && OFFLOAD_COUNT_MESSAGE_PATTERN.test(current)) {
          sawOffloadCodeInText = true;
        }
      }
      continue;
    }
    if (!record) {
      continue;
    }
    if (code === undefined && typeof record.code === 'string' && record.code.trim().length > 0) {
      code = record.code.trim();
    }
    if (offloadImages === undefined) {
      offloadImages = readPositiveInteger(record.offloadImages);
    }
    for (const key of ERROR_CHILD_KEYS) {
      const child = record[key];
      if (child !== undefined && child !== null) {
        queue.push(child);
      }
    }
    for (const text of collectErrorTextFields(record)) {
      if (!sawOffloadCodeInText && text.includes(IMAGE_OFFLOAD_REQUIRED_CODE)) {
        sawOffloadCodeInText = true;
      }
      if (offloadImages === undefined) {
        offloadImages = readOffloadCountFromText(text);
        if (offloadImages !== undefined && OFFLOAD_COUNT_MESSAGE_PATTERN.test(text)) {
          sawOffloadCodeInText = true;
        }
      }
      const trimmed = text.trim();
      if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && trimmed.length > 2) {
        queue.push(trimmed);
      }
    }
  }
  if (code === undefined && sawOffloadCodeInText) {
    code = IMAGE_OFFLOAD_REQUIRED_CODE;
  }
  const result: RequestErrorFailureFields = {};
  if (code !== undefined) {
    result.code = code;
  }
  if (offloadImages !== undefined) {
    result.offloadImages = offloadImages;
  }
  return result;
}

/** 在文本末尾追加指定数量的图片占位行 */
function appendOmissionPlaceholders(text: string, count: number): string {
  if (count <= 0) {
    return text;
  }
  const placeholders = Array.from({ length: count }, () => IMAGE_OMISSION_TEXT).join('\n');
  return text.length > 0 ? `${text}\n${placeholders}` : placeholders;
}

/** 占位 user 条目的附件图片（blocks 优先；无 blocks 回退 parts，与实际发送读取同口径） */
function offloadUserItem<T extends OffloadableHistoryItem>(item: T, cursor: OffloadCursor): T {
  if (Array.isArray(item.blocks) && item.blocks.length > 0) {
    /** 过滤后的结构化块 */
    const nextBlocks: unknown[] = [];
    /** 本条占位数量 */
    let omitted = 0;
    for (const block of item.blocks) {
      if (
        cursor.remaining > 0 &&
        isRecord(block) &&
        (block.type === 'image-ref' || block.type === 'image')
      ) {
        cursor.remaining -= 1;
        cursor.offloaded += 1;
        omitted += 1;
        continue;
      }
      nextBlocks.push(block);
    }
    if (omitted === 0) {
      return item;
    }
    const nextItem = {
      ...item,
      // 保留非空 blocks，避免发送装配在 blocks 为空时回退 parts 重新内联原图
      blocks:
        nextBlocks.length > 0
          ? nextBlocks
          : [
              {
                type: 'text',
                text: Array.from({ length: omitted }, () => IMAGE_OMISSION_TEXT).join('\n'),
              },
            ],
      content: appendOmissionPlaceholders(item.content, omitted),
    } as T;
    if (typeof item.modelContent === 'string') {
      (nextItem as OffloadableHistoryItem).modelContent = appendOmissionPlaceholders(
        item.modelContent,
        omitted,
      );
    }
    return nextItem;
  }
  if (!Array.isArray(item.parts) || item.parts.length === 0) {
    return item;
  }
  /** 过滤后的附件分片 */
  const nextParts: unknown[] = [];
  /** 本条占位数量 */
  let omitted = 0;
  for (const part of item.parts) {
    const isImageRef =
      isRecord(part) && part.kind === 'image_ref' && typeof part.relPath === 'string';
    if (cursor.remaining > 0 && isImageRef) {
      cursor.remaining -= 1;
      cursor.offloaded += 1;
      omitted += 1;
      continue;
    }
    nextParts.push(part);
  }
  if (omitted === 0) {
    return item;
  }
  const nextItem = {
    ...item,
    parts: nextParts,
    content: appendOmissionPlaceholders(item.content, omitted),
  } as T;
  if (typeof item.modelContent === 'string') {
    (nextItem as OffloadableHistoryItem).modelContent = appendOmissionPlaceholders(
      item.modelContent,
      omitted,
    );
  }
  return nextItem;
}

/** 占位助手结构化消息内工具结果的多模态图片（跳过纯助手输出与已占位文本） */
function offloadAssistantItem<T extends OffloadableHistoryItem>(item: T, cursor: OffloadCursor): T {
  if (cursor.remaining <= 0 || !isStructuredAssistantMessage(item.content)) {
    return item;
  }
  const payload =
    parseAgentAssistantPayload(item.content) ?? parseAgentAssistantPayloadRepaired(item.content);
  if (!payload) {
    return item;
  }
  /** 是否有任意图片被替换 */
  let changed = false;
  /** 逐工具块处理结构化结果 */
  const parts = payload.parts.map((part) => {
    if (part.type !== 'tool' || !Array.isArray(part.resultStructured)) {
      return part;
    }
    /** 当前工具块内容是否变化 */
    let partChanged = false;
    /** 替换最旧图片块为占位文本块 */
    const resultStructured = part.resultStructured.map((block) => {
      if (cursor.remaining > 0 && block.type === 'image') {
        cursor.remaining -= 1;
        cursor.offloaded += 1;
        partChanged = true;
        changed = true;
        return { type: 'text' as const, text: IMAGE_OMISSION_TEXT };
      }
      return block;
    });
    return partChanged ? { ...part, resultStructured } : part;
  });
  if (!changed) {
    return item;
  }
  return {
    ...item,
    content: stringifyAgentAssistantPayload({ ...payload, parts }),
  } as T;
}

/**
 * 把历史中最旧的指定数量输入图片替换为占位内容。
 *
 * 顺序：历史条目顺序 → 条目内图片出现顺序；跳过助手纯输出与已占位项；
 * 不会修改传入条目，未命中的条目原样复用。
 */
export function offloadOldestHistoryImages<T extends OffloadableHistoryItem>(
  history: readonly T[],
  count: number,
): { history: T[]; offloaded: number } {
  const safeCount = Number.isSafeInteger(count) && count > 0 ? count : 0;
  if (safeCount === 0) {
    return { history: [...history], offloaded: 0 };
  }
  /** 跨条目共享占位游标 */
  const cursor: OffloadCursor = { remaining: safeCount, offloaded: 0 };
  /** 新历史数组（仅在命中时创建新条目） */
  const nextHistory: T[] = [];
  for (const item of history) {
    if (cursor.remaining <= 0) {
      nextHistory.push(item);
      continue;
    }
    if (item.role === 'user') {
      nextHistory.push(offloadUserItem(item, cursor));
    } else if (item.role === 'assistant') {
      nextHistory.push(offloadAssistantItem(item, cursor));
    } else {
      nextHistory.push(item);
    }
  }
  return { history: cursor.offloaded > 0 ? nextHistory : [...history], offloaded: cursor.offloaded };
}
