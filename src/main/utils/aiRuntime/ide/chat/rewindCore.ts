/**
 * 会话回退（rewind）核心
 *
 * 口径：
 * - 回退点落在目标消息；目标若是工具调用/结果，锚点提升到其所属 assistant 消息，
 *   同批 sibling 工具调用与结果一并保留（不丢失已完成工作）；
 * - 产出可读 report：回退点、丢弃条数、重挂 sibling 工具调用；
 * - 只计算计划，落盘由存储层按 branch entry 执行；
 * - 计划携带同批 sibling 工具结果 entry（reattachedEntries），由存储层重挂到新分支，
 *   保证分支切换后已完成工具结果仍在活动分支上（模型上下文与视图不丢已完成工作）。
 */
import type { MessageEntry, SessionEntry } from '../session/sessionEntriesCore';

/** 回退请求 */
export interface RewindPlanInput {
  /** 会话 entry 链（JSONL 权威顺序） */
  entries: readonly SessionEntry[];
  /** 目标消息 entry id */
  targetEntryId: string;
}

/** 回退计划 */
export interface RewindPlan {
  /** 是否可执行 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 实际回退锚点 entry id（branch entry 的父节点） */
  anchorEntryId?: string;
  /** 目标消息 id */
  targetEntryId?: string;
  /** 将被丢弃的 entry 数（锚点之后） */
  droppedCount?: number;
  /** 同批重挂的 sibling 工具调用 id */
  reattachedToolCallIds?: string[];
  /** 同批重挂的 sibling 工具结果 entry（供落库重挂到新分支） */
  reattachedEntries?: SessionEntry[];
  /** 可读报告 */
  report?: string;
}

/** 消息型 entry 的角色 */
function isMessageLike(entry: SessionEntry): boolean {
  return entry.kind === 'message' || entry.kind === 'custom_message';
}

/**
 * 构建回退计划
 *
 * @param input 回退输入
 * @returns 回退计划
 */
export function planRewind(input: RewindPlanInput): RewindPlan {
  const index = input.entries.findIndex((entry) => entry.id === input.targetEntryId);
  if (index < 0) {
    return { ok: false, error: 'target-not-found' };
  }
  const target = input.entries[index];
  if (!isMessageLike(target)) {
    return { ok: false, error: 'target-not-message' };
  }
  // info 工具消息回退：锚点提升到最近的前序 assistant 消息，保留同批 sibling 工具调用
  let anchorIndex = index;
  let targetId = target.id;
  if (target.kind === 'message' && target.role === 'tool') {
    for (let i = index - 1; i >= 0; i -= 1) {
      const candidate = input.entries[i];
      if (candidate.kind === 'message' && candidate.role === 'assistant') {
        anchorIndex = i;
        targetId = candidate.id;
        break;
      }
    }
  }
  const anchor = input.entries[anchorIndex];
  if (!anchor) {
    return { ok: false, error: 'anchor-not-found' };
  }
  const droppedCount = Math.max(0, input.entries.length - anchorIndex - 1);
  const reattachedEntries = collectSiblingToolEntries(input.entries, anchor.id);
  const reattachedToolCallIds = [
    ...new Set(reattachedEntries.map((entry) => parseToolCallId(entry.content)).filter((id) => id !== undefined)),
  ];
  const report = [
    `回退到 ${targetId}`,
    `丢弃后续 ${droppedCount} 条 entry`,
    reattachedToolCallIds.length > 0
      ? `重挂同批工具调用 ${reattachedToolCallIds.join(', ')}`
      : '无同批 sibling 工具调用',
  ].join('；');
  return {
    ok: true,
    anchorEntryId: anchor.id,
    targetEntryId: targetId,
    droppedCount,
    reattachedToolCallIds,
    reattachedEntries,
    report,
  };
}

/** 收集锚点后紧邻的同批工具结果 entry（sibling 重挂数据源；首个非工具 entry 即止） */
function collectSiblingToolEntries(entries: readonly SessionEntry[], anchorId: string): MessageEntry[] {
  const collected: MessageEntry[] = [];
  let collecting = false;
  for (const entry of entries) {
    if (entry.id === anchorId) {
      collecting = true;
      continue;
    }
    if (!collecting) {
      continue;
    }
    if (entry.kind === 'message' && entry.role === 'tool') {
      collected.push(entry);
      continue;
    }
    break;
  }
  return collected;
}

/** 从工具结果正文中解析 toolCallId（JSON 文本优先） */
function parseToolCallId(content: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(content);
    if (parsed && typeof parsed === 'object') {
      const id = (parsed as { toolCallId?: unknown; tool_call_id?: unknown }).toolCallId ??
        (parsed as { tool_call_id?: unknown }).tool_call_id;
      if (typeof id === 'string' && id) {
        return id;
      }
    }
  } catch {
    // info 非结构化正文无法解析，忽略
  }
  return undefined;
}

/** 构造回退落盘摘要（branch entry 摘要卡文案） */
export function buildRewindSummary(plan: RewindPlan): string {
  if (!plan.ok) {
    return '';
  }
  return `[rewind] 已回退到 ${plan.targetEntryId ?? ''}，丢弃 ${plan.droppedCount ?? 0} 条记录`;
}
