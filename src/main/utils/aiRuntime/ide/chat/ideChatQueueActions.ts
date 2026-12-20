/** DSH 队列变更动作向 IDE 等待队列的纯语义转换。 */
import type { IdeChatQueueItem } from './ideChatQueue';

/** 仅接受文本替换块；附件块由调用层明确拒绝。 */
export interface IdeChatQueueTextBlock {
  readonly type: 'text';
  readonly text: string;
}

/** 插件可对仍处于 pending 的队列项执行的动作。 */
export type IdeChatQueueAction =
  | { readonly kind: 'edit'; readonly content: readonly IdeChatQueueTextBlock[] }
  | { readonly kind: 'remove' }
  | { readonly kind: 'steer' };

/** 队列动作的稳定业务结果。 */
export type IdeChatQueueActionResult =
  | { readonly ok: true; readonly list: IdeChatQueueItem[]; readonly item: IdeChatQueueItem; readonly kind: IdeChatQueueAction['kind'] }
  | { readonly ok: false; readonly code: string };

/** 校验编辑块并生成纯文本；任何非文本块都保持稳定拒绝语义。 */
function readEditText(action: Extract<IdeChatQueueAction, { kind: 'edit' }>): { readonly ok: true; readonly text: string } | { readonly ok: false; readonly code: string } {
  if (!Array.isArray(action.content) || action.content.length === 0) {
    return { ok: false, code: 'gateway/bad-request' };
  }
  let text = '';
  for (const block of action.content as readonly unknown[]) {
    if (!block || typeof block !== 'object') {
      return { ok: false, code: 'gateway/bad-request' };
    }
    const record = block as Record<string, unknown>;
    if (record.type !== 'text') {
      return { ok: false, code: record.type === 'image' || record.type === 'file' ? 'session/attachment-invalid' : 'gateway/bad-request' };
    }
    if (typeof record.text !== 'string') {
      return { ok: false, code: 'gateway/bad-request' };
    }
    text += record.text;
  }
  return text.trim().length > 0 ? { ok: true, text } : { ok: false, code: 'gateway/bad-request' };
}

/**
 * 原子应用一个队列动作。校验失败时不改动入参；成功时返回新数组与保留元数据的条目。
 * steer 是否可注入当前轮由 running 快照判定，原队列只在全部检查通过后移除该项。
 */
export function applyIdeChatQueueAction(
  list: readonly IdeChatQueueItem[],
  itemId: string,
  action: IdeChatQueueAction,
  running: boolean,
): IdeChatQueueActionResult {
  const index = list.findIndex(item => item.id === itemId);
  const item = index >= 0 ? list[index] : undefined;
  if (!item || item.status !== 'queued') {
    return { ok: false, code: 'session/queue-item-not-found' };
  }
  if (action.kind === 'edit') {
    const edited = readEditText(action);
    if (!edited.ok) return edited;
    const nextItem: IdeChatQueueItem = {
      ...item,
      text: edited.text,
      parts: action.content.map(block => ({ kind: 'text', text: block.text })),
    };
    const next = [...list];
    next[index] = nextItem;
    return { ok: true, list: next, item: nextItem, kind: 'edit' };
  }
  if (action.kind === 'remove') {
    return { ok: true, list: list.filter(entry => entry.id !== itemId), item, kind: 'remove' };
  }
  if (action.kind === 'steer') {
    if (!running) return { ok: false, code: 'session/steer-unavailable' };
    return { ok: true, list: list.filter(entry => entry.id !== itemId), item, kind: 'steer' };
  }
  return { ok: false, code: 'gateway/bad-request' };
}
