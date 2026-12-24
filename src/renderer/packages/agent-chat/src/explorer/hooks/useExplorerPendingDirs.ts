/**
 * useExplorerPendingDirs — 未加载目录展开请求的 pending 行 key 集合（渲染层 loading 兜底）。
 * 不依赖模型内部状态：行节点 loaded 置位后自动清除，失败降级空目录同样收口。
 */

import { useCallback, useEffect, useState } from 'react';
import type { ExplorerRow } from '../flattenRows';

/** 空集合常量（无 pending 时复用引用，避免逐次分配） */
const EMPTY_KEYS: ReadonlySet<string> = new Set();

/** hook 产出 */
export type UseExplorerPendingDirsResult = {
	/** 请求中的行 key 集合 */
	pendingKeys: ReadonlySet<string>;
	/** 标记行进入加载中 */
	markPending: (key: string) => void;
	/** 行是否处于加载中 */
	isPending: (key: string) => boolean;
};

/**
 * 目录加载中集合 hook。
 * @param rows 当前可见行（loaded 置位即收口）
 */
export function useExplorerPendingDirs(rows: ExplorerRow[]): UseExplorerPendingDirsResult {
	/** 请求中的行 key 集合 */
	const [pending, setPending] = useState<ReadonlySet<string>>(EMPTY_KEYS);

	/** 标记加载中（重复标记保引用） */
	const markPending = useCallback((key: string) => {
		setPending((prev) => {
			if (prev.has(key)) {
				return prev;
			}
			const next = new Set(prev);
			next.add(key);
			return next;
		});
	}, []);

	// 行已加载/已消失：移出 pending（失败降级空目录也会置 loaded）
	useEffect(() => {
		setPending((prev) => {
			if (prev.size === 0) {
				return prev;
			}
			/** 待收口集合（按需分配） */
			let next: Set<string> | null = null;
			prev.forEach((key) => {
				const row = rows.find((r) => r.key === key);
				if (!row || row.node.loaded) {
					next ??= new Set(prev);
					next.delete(key);
				}
			});
			return next ?? prev;
		});
	}, [rows]);

	/** 行是否处于加载中 */
	const isPending = useCallback((key: string) => pending.has(key), [pending]);

	return { pendingKeys: pending, markPending, isPending };
}
