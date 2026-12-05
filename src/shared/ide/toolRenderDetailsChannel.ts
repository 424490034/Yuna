/**
 * 工具渲染细节的进程内旁路通道。
 *
 * 渲染细节不再拼进模型可见的工具结果文本：工具执行层把归一化后的细节登记到本通道，
 * 结构化消息构建器按 toolCallId 取回并写入可选字段 renderDetails；
 * 实时 UI 通过独立事件 tool_render_details 获取同一份细节。
 */

import type { ToolRenderDetails } from './toolRenderDetails';

/** 渲染细节独立事件类型（主进程 → 渲染层，按 toolCallId 关联） */
export const TOOL_RENDER_DETAILS_EVENT = 'tool_render_details';

/** 待消费细节的存活上限（毫秒；未被结构化消息消费的登记自动过期） */
const PENDING_TTL_MS = 5 * 60 * 1000;

/** 待消费细节的最大条数（防异常路径导致进程内登记无限增长） */
const PENDING_MAX_ENTRIES = 512;

/** 待消费细节登记项 */
interface PendingRenderDetails {
  /** 归一化后的渲染细节 */
  details: ToolRenderDetails;
  /** 登记时间戳（毫秒） */
  registeredAt: number;
}

/** 按 toolCallId 暂存的待消费细节 */
const pendingRenderDetails = new Map<string, PendingRenderDetails>();

/** 清理过期与超量登记（Map 插入序即登记序） */
function prunePendingRenderDetails(now: number): void {
  for (const [key, item] of pendingRenderDetails) {
    if (now - item.registeredAt <= PENDING_TTL_MS) {
      break;
    }
    pendingRenderDetails.delete(key);
  }
  while (pendingRenderDetails.size > PENDING_MAX_ENTRIES) {
    const oldest = pendingRenderDetails.keys().next().value;
    if (typeof oldest !== 'string') {
      break;
    }
    pendingRenderDetails.delete(oldest);
  }
}

/**
 * 归一化工具调用 id：内部转发（tool_invoke）会给 id 追加 `::工具名` 后缀，
 * 结构化消息与 UI 事件都以外部 toolCallId 关联，此处剥掉该后缀。
 * @param toolCallId 原始工具调用 id
 * @param toolName 工具名（缺省不剥后缀）
 * @returns 关联用 toolCallId
 */
export function resolveToolCallIdForDetails(
  toolCallId: string,
  toolName?: string,
): string {
  if (!toolCallId || !toolName) {
    return toolCallId;
  }
  const suffix = `::${toolName}`;
  return toolCallId.endsWith(suffix)
    ? toolCallId.slice(0, toolCallId.length - suffix.length)
    : toolCallId;
}

/**
 * 登记一次工具渲染细节，等待结构化消息构建器按 toolCallId 取回。
 * @param toolCallId 关联用工具调用 id
 * @param details 归一化后的渲染细节
 */
export function registerToolRenderDetails(
  toolCallId: string,
  details: ToolRenderDetails,
): void {
  if (!toolCallId) {
    return;
  }
  const now = Date.now();
  prunePendingRenderDetails(now);
  pendingRenderDetails.delete(toolCallId);
  pendingRenderDetails.set(toolCallId, { details, registeredAt: now });
}

/**
 * 取出并移除指定工具调用的渲染细节。
 * @param toolCallId 关联用工具调用 id
 * @returns 渲染细节；未登记或已过期返回 undefined
 */
export function takeToolRenderDetails(
  toolCallId: string,
): ToolRenderDetails | undefined {
  if (!toolCallId) {
    return undefined;
  }
  const item = pendingRenderDetails.get(toolCallId);
  if (!item) {
    return undefined;
  }
  pendingRenderDetails.delete(toolCallId);
  if (Date.now() - item.registeredAt > PENDING_TTL_MS) {
    return undefined;
  }
  return item.details;
}
