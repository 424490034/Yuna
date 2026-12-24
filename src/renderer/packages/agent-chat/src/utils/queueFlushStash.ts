import type { IdeChatQueueItem } from '../types/queueTypes';

/**
 * 每会话「被终止/意外错误释放」的待回填条目暂存表。
 * 模块级：同一渲染窗口内跨会话共享；离屏会话被释放的队列先暂存于此，
 * 待用户切换到该会话时再合并回填到草稿，避免跨会话内容丢失。
 */
const flushedStash = new Map<string, IdeChatQueueItem[]>();

/** 暂存某会话被释放的待发送条目（离屏会话：待切换到该会话时再回填） */
export function stashFlushedQueueItems(
	threadId: string,
	items: IdeChatQueueItem[],
): void {
	if (!threadId || items.length === 0) {
		return;
	}
	const prev = flushedStash.get(threadId) ?? [];
	flushedStash.set(threadId, [...prev, ...items]);
}

/** 取出并清空某会话暂存的待回填条目（无则返回 null） */
export function takeFlushedQueueItems(threadId: string): IdeChatQueueItem[] | null {
	const items = flushedStash.get(threadId);
	if (!items || items.length === 0) {
		return null;
	}
	flushedStash.delete(threadId);
	return items;
}
