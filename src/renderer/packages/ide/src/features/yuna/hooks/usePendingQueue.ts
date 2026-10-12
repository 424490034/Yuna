import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatStreamPayload } from '../types/ipcTypes';
import type { IdeChatQueueItem } from '../types/queueTypes';
import {
	listChatQueue,
	pauseChatQueue,
	removeChatQueueItem,
	reorderChatQueue,
	resumeChatQueue,
	takeChatQueueItem,
	terminateAndSendQueueHead,
} from '../utils/queueIpc';

type UsePendingQueueParams = {
	/** yunaShell 句柄；缺失时（浏览器 mock 异常）不订阅也不拉取 */
	shell: Window['yunaShell'] | undefined;
	/** 当前活跃会话线程 id；null 表示无会话 */
	threadId: string | null;
	/** 队列被终止/意外错误释放时的回调（含来源 threadId；回填/暂存由上层实现，保持本 hook 无 composer 依赖） */
	onFlush?: (items: IdeChatQueueItem[], threadId: string) => void;
	/** 单条派发失败回调（含来源 threadId；回填草稿防丢内容由上层实现） */
	onItemFailed?: (item: IdeChatQueueItem, threadId: string) => void;
};

/**
 * 每会话独立的待发送队列状态（渲染层只读视图 + 队列操作 RPC）。
 * 队列权威在主进程：切换会话拉取 queue:list 快照，变更经 queue_update 全量替换。
 */
export function usePendingQueue({ shell, threadId, onFlush, onItemFailed }: UsePendingQueueParams) {
	const [items, setItems] = useState<IdeChatQueueItem[]>([]);
	const [paused, setPaused] = useState(false);
	// 订阅回调内按最新线程过滤，避免每次切换线程都重建订阅
	const threadIdRef = useRef<string | null>(threadId);
	threadIdRef.current = threadId;
	// flush 回调经 ref 读取最新实现，避免因回调重建导致订阅反复重建
	const onFlushRef = useRef(onFlush);
	onFlushRef.current = onFlush;
	// 单条失败回调经 ref 读取最新实现
	const onItemFailedRef = useRef(onItemFailed);
	onItemFailedRef.current = onItemFailed;

	// 切换活跃会话时拉取该会话队列快照；快照返回时校验线程未漂移（竞态保护）
	useEffect(() => {
		if (!shell || !threadId) {
			setItems([]);
			setPaused(false);
			return;
		}
		let cancelled = false;
		void listChatQueue(shell, threadId).then((snapshot) => {
			if (cancelled || !snapshot || threadIdRef.current !== threadId) {
				return;
			}
			setItems(snapshot.queue);
			setPaused(snapshot.paused);
		});
		return () => {
			cancelled = true;
		};
	}, [shell, threadId]);

	// 订阅队列事件：仅消费当前活跃会话的 queue_update / queue_item_failed / queue_flushed
	useEffect(() => {
		if (!shell) {
			return;
		}
		const unsub = shell.subscribeChat((raw: unknown) => {
			const payload = raw as ChatStreamPayload;
			if (payload.type === 'queue_update') {
				if (payload.threadId !== threadIdRef.current) {
					return;
				}
				setItems(payload.queue);
				setPaused(payload.paused);
				return;
			}
			if (payload.type === 'queue_item_failed') {
				// info 失败项已被主进程移出队列：当前会话本地幂等剔除，并交由上层回填草稿（防丢内容）
				if (payload.threadId === threadIdRef.current) {
					setItems((prev) => prev.filter((item) => item.id !== payload.item.id));
				}
				onItemFailedRef.current?.(payload.item, payload.threadId);
				return;
			}
			if (payload.type === 'queue_flushed') {
				// info 离屏会话的释放也需回填：不按活跃会话过滤，交由上层按 threadId 分流（当前会话即回填，离屏暂存）
				if (payload.threadId === threadIdRef.current) {
					// info 释放条目已不在权威队列中：本地按 id 剔除，避免陈旧预览残留
					const flushedIds = new Set(payload.items.map((item) => item.id));
					setItems((prev) => prev.filter((item) => !flushedIds.has(item.id)));
				}
				onFlushRef.current?.(payload.items, payload.threadId);
			}
		});
		return unsub;
	}, [shell]);

	// 重排：成功用主进程回传队列覆盖本地
	const reorder = useCallback(
		async (orderedIds: string[]): Promise<boolean> => {
			const tid = threadIdRef.current;
			if (!shell || !tid) {
				return false;
			}
			const state = await reorderChatQueue(shell, { threadId: tid, orderedIds });
			if (!state) {
				return false;
			}
			setItems(state.queue);
			setPaused(state.paused);
			return true;
		},
		[shell],
	);

	// 删除单条：成功用主进程回传队列覆盖本地
	const remove = useCallback(
		async (itemId: string): Promise<boolean> => {
			const tid = threadIdRef.current;
			if (!shell || !tid) {
				return false;
			}
			const state = await removeChatQueueItem(shell, { threadId: tid, itemId });
			if (!state) {
				return false;
			}
			setItems(state.queue);
			setPaused(state.paused);
			return true;
		},
		[shell],
	);

	// 原子取出单条（编辑回填）：成功返回条目并覆盖本地队列
	const take = useCallback(
		async (itemId: string): Promise<IdeChatQueueItem | null> => {
			const tid = threadIdRef.current;
			if (!shell || !tid) {
				return null;
			}
			const result = await takeChatQueueItem(shell, { threadId: tid, itemId });
			if (!result) {
				return null;
			}
			setItems(result.queue);
			return result.item;
		},
		[shell],
	);

	// 暂停自动派发：成功用主进程回传队列覆盖本地
	const pause = useCallback(async (): Promise<boolean> => {
		const tid = threadIdRef.current;
		if (!shell || !tid) {
			return false;
		}
		const state = await pauseChatQueue(shell, tid);
		if (!state) {
			return false;
		}
		setItems(state.queue);
		setPaused(state.paused);
		return true;
	}, [shell]);

	// 恢复自动派发：成功用主进程回传队列覆盖本地
	const resume = useCallback(async (): Promise<boolean> => {
		const tid = threadIdRef.current;
		if (!shell || !tid) {
			return false;
		}
		const state = await resumeChatQueue(shell, tid);
		if (!state) {
			return false;
		}
		setItems(state.queue);
		setPaused(state.paused);
		return true;
	}, [shell]);

	// 终止当前回合并立即派发队首：成功用主进程回传队列覆盖本地；失败回传错误码供上层提示
	const terminateAndSendHead = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
		const tid = threadIdRef.current;
		if (!shell || !tid) {
			return { ok: false, error: 'no-thread' };
		}
		const outcome = await terminateAndSendQueueHead(shell, tid);
		if (!outcome.ok) {
			return outcome.error ? { ok: false, error: outcome.error } : { ok: false };
		}
		setItems(outcome.state.queue);
		setPaused(outcome.state.paused);
		return { ok: true };
	}, [shell]);

	return useMemo(
		() => ({
			items,
			paused,
			reorder,
			remove,
			take,
			pause,
			resume,
			terminateAndSendHead,
		}),
		[items, paused, reorder, remove, take, pause, resume, terminateAndSendHead],
	);
}
