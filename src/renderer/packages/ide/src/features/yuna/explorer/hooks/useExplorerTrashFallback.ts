/**
 * useExplorerTrashFallback — 回收站删除失败降级确认的执行态编排。
 * 保持弹窗至执行结束：观察到 deleteExecuting 后回落 loading，避免状态回写早于执行态更新。
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** hook 参数 */
export type UseExplorerTrashFallbackParams = {
	/** 删除执行中 */
	deleteExecuting: boolean;
	/** 降级提示是否存在 */
	trashFallback: unknown;
	/** 重新执行永久删除 */
	retryPermanent: () => void;
	/** 关闭降级提示 */
	dismissTrashFallback: () => void;
};

/** hook 产出 */
export type ExplorerTrashFallback = {
	/** 降级永久删除执行中 */
	trashRetrying: boolean;
	/** 确认降级永久删除 */
	handleRetryPermanent: () => void;
	/** 取消降级永久删除 */
	handleDismissTrashFallback: () => void;
};

/**
 * 创建回收站降级执行态编排。
 * @param p 删除执行态与降级动作
 */
export function useExplorerTrashFallback(p: UseExplorerTrashFallbackParams): ExplorerTrashFallback {
	/** 回收站降级永久删除执行中（确认按钮 loading） */
	const [trashRetrying, setTrashRetrying] = useState(false);
	/** 降级永久删除是否已观察到执行态（避免状态回写早于执行态更新） */
	const trashSeenExecutingRef = useRef(false);

	// 降级永久删除执行结束（观察到执行态后回落 false）时收口确认弹窗
	useEffect(() => {
		if (!trashRetrying) {
			return;
		}
		if (p.deleteExecuting) {
			trashSeenExecutingRef.current = true;
			return;
		}
		if (trashSeenExecutingRef.current) {
			trashSeenExecutingRef.current = false;
			setTrashRetrying(false);
		}
	}, [p.deleteExecuting, trashRetrying]);

	/** 确认降级永久删除（保持弹窗至执行结束，期间 loading 并禁用取消） */
	const handleRetryPermanent = useCallback(() => {
		if (!p.trashFallback || trashRetrying) {
			return;
		}
		trashSeenExecutingRef.current = false;
		setTrashRetrying(true);
		p.retryPermanent();
	}, [p, trashRetrying]);

	/** 取消降级永久删除（执行中忽略） */
	const handleDismissTrashFallback = useCallback(() => {
		if (trashRetrying || p.deleteExecuting) {
			return;
		}
		p.dismissTrashFallback();
	}, [trashRetrying, p]);

	return { trashRetrying, handleRetryPermanent, handleDismissTrashFallback };
}
