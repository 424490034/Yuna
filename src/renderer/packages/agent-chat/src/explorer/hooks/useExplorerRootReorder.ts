/**
 * useExplorerRootReorder — 根目录重排：
 * 目标根可重排判定、重排专用确认与执行。
 */

import { useCallback, useRef } from 'react';
import type { ExplorerDragPayload } from '../../utils/explorerDropImport';
import type { ExplorerRow } from '../flattenRows';

/** hook 参数 */
export type UseExplorerRootReorderParams = {
	/** 根目录重排回调 */
	onReorderRoots?: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void;
	/** 可重排根键集合（主根不参与） */
	reorderableRootKeys?: readonly string[];
	/** 根重排确认（返回 false 取消） */
	beforeReorderRoots?: (info: {
		sourceRootKey: string;
		targetRootKey: string;
		position: 'before' | 'after';
	}) => Promise<boolean>;
	/** 根重排执行完成回调（成功/失败都回调，用于重排确认弹窗确定性收口） */
	onRootReorderSettled?: (ok: boolean) => void;
};

/** hook 产出 */
export type UseExplorerRootReorderResult = {
	/** 解析可重排目标根键（不可重排返回 null） */
	resolveTarget: (payload: ExplorerDragPayload, row: ExplorerRow | null) => string | null;
	/** 确认后执行根重排 */
	runReorder: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void;
};

/**
 * 根重排 hook。
 * @param p 重排回调/可重排根集合/重排确认
 */
export function useExplorerRootReorder(p: UseExplorerRootReorderParams): UseExplorerRootReorderResult {
	const { onReorderRoots, reorderableRootKeys } = p;
	/** 根重排确认快照 */
	const beforeReorderRootsRef = useRef(p.beforeReorderRoots);
	beforeReorderRootsRef.current = p.beforeReorderRoots;
	/** 根重排完成回调快照 */
	const onRootReorderSettledRef = useRef(p.onRootReorderSettled);
	onRootReorderSettledRef.current = p.onRootReorderSettled;

	/** 解析可重排目标根键（根行、非同根、目标根可重排且已注入重排回调） */
	const resolveTarget = useCallback(
		(payload: ExplorerDragPayload, row: ExplorerRow | null): string | null => {
			const targetRootKey = row && row.node.rel === '' && row.node.kind === 'dir' ? row.node.rootKey : null;
			if (!targetRootKey) {
				return null;
			}
			if (targetRootKey === payload.rootKey) {
				return null;
			}
			if (!onReorderRoots) {
				return null;
			}
			if (!reorderableRootKeys?.includes(targetRootKey)) {
				return null;
			}
			return targetRootKey;
		},
		[onReorderRoots, reorderableRootKeys],
	);

	/** 确认后执行根重排（专用确认，不复用普通拖放确认） */
	const runReorder = useCallback(
		(sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => {
			void (async () => {
				const okConfirm = beforeReorderRootsRef.current
					? await beforeReorderRootsRef.current({ sourceRootKey, targetRootKey, position })
					: true;
				if (!okConfirm) {
					return;
				}
				/** 重排执行结果（异常按失败收口，确认弹窗不悬挂） */
				let ok = false;
				try {
					await onReorderRoots?.(sourceRootKey, targetRootKey, position);
					ok = true;
				} finally {
					// info 执行结束即确定性收口重排确认弹窗（失败提示由既有重排链路处理）
					onRootReorderSettledRef.current?.(ok);
				}
			})();
		},
		[onReorderRoots],
	);

	return { resolveTarget, runReorder };
}
