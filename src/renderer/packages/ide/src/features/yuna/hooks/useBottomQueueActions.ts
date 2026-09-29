import {
	useCallback,
	useState,
	type Dispatch,
	type RefObject,
	type SetStateAction,
} from 'react';
import type { ComposerSegment } from '../utils/composerSegments';
import { mergeQueuedPartsWithDraft, queueItemToParts } from '../utils/queueBackfill';
import type { IdeChatQueueItem } from '../types/queueTypes';

/** 队列操作集合（来自 usePendingQueue） */
type BottomQueueOps = {
	take: (id: string) => Promise<IdeChatQueueItem | null>;
	remove: (id: string) => Promise<boolean>;
	reorder: (orderedIds: string[]) => Promise<boolean>;
	pause: () => Promise<boolean>;
	resume: () => Promise<boolean>;
	terminateAndSendHead: () => Promise<boolean>;
};

type UseBottomQueueActionsParams = {
	/** 队列操作集合 */
	ops: BottomQueueOps;
	/** 会话级暂停标记 */
	paused: boolean;
	/** 当前活跃会话线程 id（ref，读最新值） */
	threadIdRef: RefObject<string | null>;
	/** 当前底部草稿（ref，编辑回填时作为「草稿追加最后」部分） */
	composerSegmentsRef: RefObject<ComposerSegment[]>;
	/** 底部草稿 setter */
	setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
};

/**
 * 队列行内操作处理器：编辑回填 / 删除 / 拖拽排序 / 终止并发送 / 暂停恢复。
 * 以 busyKey 驱动按钮 loading 与互斥；编辑回填在条目取出后合并进草稿（条目在前、草稿在后）。
 */
export function useBottomQueueActions({
	ops,
	paused,
	threadIdRef,
	composerSegmentsRef,
	setComposerSegments,
}: UseBottomQueueActionsParams) {
	// 进行中的操作键（take:<id> / remove:<id> / reorder / terminate / pause）
	const [busyKey, setBusyKey] = useState<string | null>(null);

	// 编辑：原子取出条目并回填草稿；线程漂移时放弃回填
	const onEdit = useCallback(
		async (item: IdeChatQueueItem) => {
			const requestThreadId = threadIdRef.current;
			setBusyKey(`take:${item.id}`);
			try {
				const taken = await ops.take(item.id);
				if (!taken || threadIdRef.current !== requestThreadId) {
					return;
				}
				setComposerSegments(
					mergeQueuedPartsWithDraft([queueItemToParts(taken)], composerSegmentsRef.current),
				);
			} finally {
				setBusyKey(null);
			}
		},
		[ops, threadIdRef, composerSegmentsRef, setComposerSegments],
	);

	// 删除：从队列移除单条（dispatching 项由主进程拒绝）
	const onRemove = useCallback(
		async (item: IdeChatQueueItem) => {
			setBusyKey(`remove:${item.id}`);
			try {
				await ops.remove(item.id);
			} finally {
				setBusyKey(null);
			}
		},
		[ops],
	);

	// 拖拽排序：按新 id 顺序重排
	const onReorder = useCallback(
		async (orderedIds: string[]) => {
			setBusyKey('reorder');
			try {
				await ops.reorder(orderedIds);
			} finally {
				setBusyKey(null);
			}
		},
		[ops],
	);

	// 终止并发送队首：中止当前回合并立即派发队首，其余条目保留续排
	const onTerminateAndSend = useCallback(async () => {
		setBusyKey('terminate');
		try {
			await ops.terminateAndSendHead();
		} finally {
			setBusyKey(null);
		}
	}, [ops]);

	// 暂停/恢复：按当前标记切换会话级自动派发
	const onTogglePause = useCallback(async () => {
		setBusyKey('pause');
		try {
			await (paused ? ops.resume() : ops.pause());
		} finally {
			setBusyKey(null);
		}
	}, [ops, paused]);

	return { busyKey, onEdit, onRemove, onReorder, onTerminateAndSend, onTogglePause };
}
