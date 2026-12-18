/**
 * assistantPayloadSpillCore — 落库 assistant 载荷内工具结果截断纯核心（洋葱圈 Core 层）
 *
 * 背景：工具结果在流式链路已按工具分类阈值落盘外置，但落库的 assistant 结构化
 * 载荷（parts 内 type='tool' 的 result 字段）仍保留结果全文——单条可达数百 KB，
 * 是会话历史文件膨胀与回放时消息数暴涨的主要来源。本核心在落库前按既有阈值
 * 口径截断载荷内工具结果，保留头部与可回读指引。
 */

import { formatTruncateNotice } from './toolOutputMetaCore';
import { thresholdCharsForTool } from './toolResultPersistenceCore';
import { truncateHeadSinglePass } from './toolResultTruncationCore';

/** 截断后保留的结果字符数（与既有持久化 preview 口径一致） */
export const PAYLOAD_SPILL_PREVIEW_CHARS = 4_000;

/** 载荷工具结果截断结果 */
export interface PayloadSpillResult {
  /** 截断后的载荷文本（未截断时与入参一致） */
  payload: string;
  /** 被截断的工具结果条数 */
  truncated: number;
}

/** 载荷内工具结果 part 的最小形状 */
export interface ToolResultPart {
  type?: string;
  name?: string;
  result?: unknown;
  /** 多模态结构化结果（含图片块，可外置为引用） */
  resultStructured?: unknown;
}

/** 载荷最小形状 */
interface PayloadShape {
  parts?: ToolResultPart[];
  [key: string]: unknown;
}

/** 截断单个工具结果文本（单遍扫描保留头部 + 截断元数据 + 回读指引） */
function truncateToolResult(result: string): string {
  // info 单遍截断：一次扫描求原文行数，仅物化最终保留头部，避免重复扫描大结果
  const truncation = truncateHeadSinglePass(result, PAYLOAD_SPILL_PREVIEW_CHARS);
  if (!truncation) {
    return result;
  }
  const notice = formatTruncateNotice(truncation.meta);
  return `${truncation.body}\n${notice}\n(Full output truncated in stored transcript — re-run the tool or read the persisted result file for the complete text.)`;
}

/** parts 级工具结果截断结果 */
export interface PayloadPartsSpillResult<T = ToolResultPart> {
  /** 截断后的 parts（未截断时与入参等价） */
  parts: T[];
  /** 被截断的工具结果条数 */
  truncated: number;
}

/** 多模态图片外置回调（注入式；由 IO 层实现，返回引用标记） */
export type StructuredImageSpiller = (image: {
  /** base64 原文（不含 data URL 前缀亦可） */
  base64: string;
  /** 声明的 MIME 类型（可空） */
  mimeType: string;
}) => { ref: string; bytes: number } | null;

/** 载荷截断选项 */
export interface PayloadSpillOptions {
  /** 多模态图片外置回调（缺省则图片保持原样） */
  spillImage?: StructuredImageSpiller;
}

/** 结构化结果内容块（多模态） */
interface StructuredContentBlock {
  type?: string;
  text?: string;
  source?: { media_type?: string; data?: string; [key: string]: unknown };
  [key: string]: unknown;
}

/** 已外置图片引用标记前缀（回放/估算据此识别，不作为 base64 发送） */
export const EXTERNALIZED_IMAGE_REF_PREFIX = '[图片已外置:';

/**
 * 处理多模态结构化结果：把图片块的 base64 外置为引用标记（返回 null 时保留原内容）。
 * 无图片被外置时复用原数组引用，避免热路径无谓复制。
 * 已外置的引用标记跳过，保证入账外置与落库序列化重复调用幂等。
 */
export function spillStructuredImage(
  content: unknown,
  spillImage: StructuredImageSpiller | undefined,
): { content: unknown; spilled: number } {
  if (!spillImage || !Array.isArray(content)) {
    return { content, spilled: 0 };
  }
  let spilled = 0;
  let next: unknown[] | null = null;
  for (let i = 0; i < content.length; i += 1) {
    const block = content[i];
    const typed = block as StructuredContentBlock;
    if (!typed || typed.type !== 'image') {
      continue;
    }
    const base64 = typed.source?.data;
    if (typeof base64 !== 'string' || base64.length === 0) {
      continue;
    }
    // info 已外置为引用标记的块跳过，重复调用幂等
    if (base64.trimStart().startsWith(EXTERNALIZED_IMAGE_REF_PREFIX)) {
      continue;
    }
    const result = spillImage({ base64, mimeType: typed.source?.media_type ?? '' });
    if (!result) {
      continue;
    }
    if (!next) {
      next = content.slice();
    }
    next[i] = { ...typed, source: { ...typed.source, data: result.ref } };
    spilled += 1;
  }
  return { content: next ?? content, spilled };
}

/**
 * parts 级截断：按工具分类阈值截断 type='tool' part 的 result 全文，
 * 并在提供回调时把多模态图片 base64 外置为引用。
 * 未发生任何截断/外置时复用原 parts 数组引用。
 */
export function truncateAssistantPayloadParts<T extends ToolResultPart>(
  parts: readonly T[],
  options?: PayloadSpillOptions,
): PayloadPartsSpillResult<T> {
  let truncated = 0;
  let next: T[] | null = null;
  const replaceAt = (index: number, value: T): void => {
    if (!next) {
      next = parts.slice();
    }
    next[index] = value;
  };
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part || part.type !== 'tool') {
      continue;
    }
    const toolName = typeof part.name === 'string' ? part.name : '';
    const threshold = thresholdCharsForTool(toolName);
    let result = part.result;
    if (typeof result === 'string' && threshold !== null && result.length > threshold) {
      truncated += 1;
      result = truncateToolResult(result);
    }
    if (options?.spillImage && part.resultStructured !== undefined) {
      const spilled = spillStructuredImage(part.resultStructured, options.spillImage);
      if (spilled.spilled > 0) {
        replaceAt(i, { ...part, result, resultStructured: spilled.content } as T);
        continue;
      }
    }
    if (result === part.result) {
      continue;
    }
    replaceAt(i, { ...part, result } as T);
  }
  return { parts: next ?? (parts as unknown as T[]), truncated };
}

/**
 * 截断落库 assistant 载荷内的工具结果全文：
 * 非 JSON / 无 parts / 结构损坏时原样返回；按工具分类阈值判定是否截断。
 */
export function truncateAssistantPayloadToolResults(payload: string): PayloadSpillResult {
  if (!payload.includes('{') || !payload.includes('parts')) {
    return { payload, truncated: 0 };
  }
  let parsed: PayloadShape;
  try {
    parsed = JSON.parse(payload) as PayloadShape;
  } catch {
    return { payload, truncated: 0 };
  }
  if (!parsed || !Array.isArray(parsed.parts)) {
    return { payload, truncated: 0 };
  }
  const spilled = truncateAssistantPayloadParts(parsed.parts);
  if (spilled.truncated === 0) {
    return { payload, truncated: 0 };
  }
  return { payload: JSON.stringify({ ...parsed, parts: spilled.parts }), truncated: spilled.truncated };
}
