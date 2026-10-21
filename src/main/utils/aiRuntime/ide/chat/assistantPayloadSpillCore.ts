/**
 * assistantPayloadSpillCore — 落库 assistant 载荷内工具结果截断纯核心（洋葱圈 Core 层）
 *
 * 背景：工具结果在流式链路已按工具分类阈值落盘外置，但落库的 assistant 结构化
 * 载荷（parts 内 type='tool' 的 result 字段）仍保留结果全文——单条可达数百 KB，
 * 是会话历史文件膨胀与回放时消息数暴涨的主要来源。本核心在落库前按既有阈值
 * 口径截断载荷内工具结果，保留头部与可回读指引。
 */

import { buildTruncateMeta, formatTruncateNotice } from './toolOutputMetaCore';
import { thresholdCharsForTool } from './toolResultPersistenceCore';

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
}

/** 载荷最小形状 */
interface PayloadShape {
  parts?: ToolResultPart[];
  [key: string]: unknown;
}

/** 截断单个工具结果文本（保留头部 + 截断元数据 + 回读指引） */
function truncateToolResult(toolName: string, result: string): string {
  const preview = result.slice(0, PAYLOAD_SPILL_PREVIEW_CHARS);
  const notice = formatTruncateNotice(
    buildTruncateMeta({
      original: result,
      kept: preview,
      direction: 'head',
    }),
  );
  return `${preview}\n${notice}\n(Full output truncated in stored transcript — re-run the tool or read the persisted result file for the complete text.)`;
}

/** parts 级工具结果截断结果 */
export interface PayloadPartsSpillResult<T = ToolResultPart> {
  /** 截断后的 parts（未截断时与入参等价） */
  parts: T[];
  /** 被截断的工具结果条数 */
  truncated: number;
}

/**
 * parts 级截断：按工具分类阈值截断 type='tool' part 的 result 全文。
 * 供载荷序列化出口直接调用（避免二次 JSON 解析/序列化往返）。
 */
export function truncateAssistantPayloadParts<T extends ToolResultPart>(
  parts: readonly T[],
): PayloadPartsSpillResult<T> {
  let truncated = 0;
  const next: T[] = parts.map((part) => {
    if (!part || part.type !== 'tool' || typeof part.result !== 'string') {
      return part;
    }
    const toolName = typeof part.name === 'string' ? part.name : '';
    const threshold = thresholdCharsForTool(toolName);
    if (threshold === null || part.result.length <= threshold) {
      return part;
    }
    truncated += 1;
    return { ...part, result: truncateToolResult(toolName, part.result) };
  });
  return { parts: next, truncated };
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
