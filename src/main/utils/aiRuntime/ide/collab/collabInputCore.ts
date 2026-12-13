/**
 * 宿主等待输入归一：把挂起的交互门归类为对 guest 可读的等待类型与简短标题。
 * 纯函数、无 IO；只读取摘要字段，不透出审批/表单的原始敏感载荷。
 */
import type { PendingInteractionSnapshot } from '../chat/agentInteractionCore';
import type { CollabInputKind, CollabWaitingInput } from './types';

/** 等待标题最大字符数，避免把长计划整体广播给 guest */
const MAX_WAITING_TITLE_CHARS = 120;

/** 等待类型紧迫度：权限审批 > 提问作答 > 其它对话框 */
const INPUT_PRIORITY: Record<CollabInputKind, number> = {
  approval: 3,
  ask: 2,
  dialog: 1,
};

/** 把交互门种类映射为对外等待类型 */
export function classifyPendingInputKind(kind: PendingInteractionSnapshot['kind']): CollabInputKind {
  if (kind === 'tool_approval') {
    return 'approval';
  }
  if (kind === 'user_input' || kind === 'plan_question') {
    return 'ask';
  }
  return 'dialog';
}

/** 从单个挂起请求提取简短标题（仅摘要字段） */
function waitingTitleOf(item: PendingInteractionSnapshot): string {
  switch (item.kind) {
    case 'tool_approval':
      return item.request.detail ?? item.request.command ?? item.request.toolName;
    case 'user_input':
      return item.request.agentTitle;
    case 'plan_question':
      return item.request.question.text;
    default:
      return '';
  }
}

/** 截断标题到安全长度 */
function clampTitle(title: string): string {
  const trimmed = title.trim();
  return trimmed.length > MAX_WAITING_TITLE_CHARS ? trimmed.slice(0, MAX_WAITING_TITLE_CHARS) : trimmed;
}

/**
 * 汇总宿主等待输入：无挂起时返回空闲；存在挂起时取最紧迫类型并附其标题。
 * @param items 指定线程的挂起交互门快照
 * @returns 可广播给 guest 的等待汇总
 */
export function summarizePendingInput(items: readonly PendingInteractionSnapshot[]): CollabWaitingInput {
  let bestKind: CollabInputKind | null = null;
  let bestPriority = 0;
  let bestTitle = '';
  for (const item of items) {
    const kind = classifyPendingInputKind(item.kind);
    const priority = INPUT_PRIORITY[kind];
    if (priority <= bestPriority) {
      continue;
    }
    bestKind = kind;
    bestPriority = priority;
    bestTitle = waitingTitleOf(item);
  }
  if (!bestKind) {
    return { inputRequired: false, inputKind: null, waitingTitle: '' };
  }
  return { inputRequired: true, inputKind: bestKind, waitingTitle: clampTitle(bestTitle) };
}
