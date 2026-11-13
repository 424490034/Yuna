/**
 * useExplorerConfirmFlows — 资源管理器确认类流程编排（同名覆盖、根目录重排、拖放确认）。
 * 持有待确认状态、执行 loading、安全兜底计时器，并向拖放链路暴露放行回调。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExplorerDropPending, ExplorerReorderPending } from '../components/ExplorerDropDialogs';
import type { ExplorerOverwritePending } from '../components/ExplorerImportDialogs';

/** hook 参数 */
export type UseExplorerConfirmFlowsParams = {
	/** 树数据刷新（导入完成后收口覆盖确认） */
	refresh: () => void;
	/** 根目录重排执行者 */
	onReorderRoots?: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void | Promise<unknown>;
};

/** hook 产出 */
export type ExplorerConfirmFlows = {
	/** 待确认同名覆盖 */
	pendingOverwrite: ExplorerOverwritePending | null;
	/** 打开同名覆盖确认 */
	setPendingOverwrite: (pending: ExplorerOverwritePending | null) => void;
	/** 覆盖导入执行中 */
	overwriting: boolean;
	/** 覆盖导入执行标记（事件回调同步读取） */
	overwritingRef: React.RefObject<boolean>;
	/** 待确认根重排 */
	pendingReorder: ExplorerReorderPending | null;
	/** 打开根重排确认 */
	setPendingReorder: (pending: ExplorerReorderPending | null) => void;
	/** 根重排执行中 */
	reordering: boolean;
	/** 根重排执行标记（事件回调同步读取） */
	reorderingRef: React.RefObject<boolean>;
	/** 待确认拖放 */
	pendingDrop: ExplorerDropPending | null;
	/** 打开拖放确认 */
	setPendingDrop: (pending: ExplorerDropPending | null) => void;
	/** 覆盖导入收口（清计时器与弹窗状态） */
	finishOverwrite: () => void;
	/** 根重排收口（清计时器与弹窗状态） */
	finishReorder: () => void;
	/** 确认覆盖（进入 loading 并放行导入链路） */
	handleConfirmOverwrite: () => void;
	/** 取消覆盖（执行中忽略） */
	handleCancelOverwrite: () => void;
	/** 确认根重排（进入 loading 并放行重排链路） */
	handleConfirmReorder: () => void;
	/** 取消根重排（执行中忽略） */
	handleCancelReorder: () => void;
	/** 确认拖放 */
	handleConfirmPendingDrop: () => void;
	/** 取消拖放 */
	handleCancelPendingDrop: () => void;
	/** 拖放链路刷新（导入成功后收口覆盖确认弹窗） */
	refreshForDrop: () => void;
	/** 根重排执行包装（完成后收口确认弹窗） */
	reorderRootsForDrop: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => Promise<void>;
	/** 仓外导入完成收口（关闭覆盖确认弹窗并清 loading） */
	settleExternalImport: (result: { ok: boolean }) => void;
	/** 根重排完成收口（关闭重排确认弹窗并清 loading） */
	settleRootReorder: (ok: boolean) => void;
};

/**
 * 创建确认类流程编排器。
 * @param p 刷新与根重排执行者
 */
export function useExplorerConfirmFlows(p: UseExplorerConfirmFlowsParams): ExplorerConfirmFlows {
	/** 待确认拖放 */
	const [pendingDrop, setPendingDrop] = useState<ExplorerDropPending | null>(null);
	/** 待确认的同名覆盖导入 */
	const [pendingOverwrite, setPendingOverwrite] = useState<ExplorerOverwritePending | null>(null);
	/** 待确认的根目录重排 */
	const [pendingReorder, setPendingReorder] = useState<ExplorerReorderPending | null>(null);
	/** 同名覆盖导入执行中 */
	const [overwriting, setOverwriting] = useState(false);
	/** 根目录重排执行中 */
	const [reordering, setReordering] = useState(false);
	/** 覆盖导入执行标记（事件回调同步读取，防重复提交） */
	const overwritingRef = useRef(false);
	/** 根重排执行标记（事件回调同步读取，防重复提交） */
	const reorderingRef = useRef(false);
	/** 覆盖导入异常保险计时器（正常由导入完成回调确定性收口） */
	const overwriteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	// 覆盖确认的异常保险计时器随组件卸载清理
	useEffect(() => {
		return () => {
			if (overwriteTimerRef.current) {
				clearTimeout(overwriteTimerRef.current);
			}
		};
	}, []);

	/** 结束覆盖确认（清计时器与弹窗状态） */
	const finishOverwrite = useCallback(() => {
		if (overwriteTimerRef.current) {
			clearTimeout(overwriteTimerRef.current);
			overwriteTimerRef.current = null;
		}
		overwritingRef.current = false;
		setOverwriting(false);
		setPendingOverwrite(null);
	}, []);

	/** 结束根重排确认（清执行标记与弹窗状态） */
	const finishReorder = useCallback(() => {
		reorderingRef.current = false;
		setReordering(false);
		setPendingReorder(null);
	}, []);

	/** 确认覆盖：进入 loading 并放行导入链路（导入完成后由 refresh 收口） */
	const handleConfirmOverwrite = useCallback(() => {
		if (!pendingOverwrite || overwritingRef.current) {
			return;
		}
		overwritingRef.current = true;
		setOverwriting(true);
		pendingOverwrite.resolve(true);
		// info 导入完成由 onExternalImportSettled 确定性收口；此处 60s 仅作异常未回调时的保险
		overwriteTimerRef.current = setTimeout(finishOverwrite, 60000);
	}, [pendingOverwrite, finishOverwrite]);

	/** 取消覆盖确认（执行中忽略） */
	const handleCancelOverwrite = useCallback(() => {
		if (overwritingRef.current || !pendingOverwrite) {
			return;
		}
		const pending = pendingOverwrite;
		setPendingOverwrite(null);
		pending.resolve(false);
	}, [pendingOverwrite]);

	/** 确认根重排：进入 loading 并放行重排链路 */
	const handleConfirmReorder = useCallback(() => {
		if (!pendingReorder || reorderingRef.current) {
			return;
		}
		reorderingRef.current = true;
		setReordering(true);
		pendingReorder.resolve(true);
	}, [pendingReorder]);

	/** 取消根重排确认（执行中忽略） */
	const handleCancelReorder = useCallback(() => {
		if (reorderingRef.current || !pendingReorder) {
			return;
		}
		const pending = pendingReorder;
		setPendingReorder(null);
		pending.resolve(false);
	}, [pendingReorder]);

	/** 确认拖放（关闭弹窗并放行投放链路） */
	const handleConfirmPendingDrop = useCallback(() => {
		if (!pendingDrop) {
			return;
		}
		const pending = pendingDrop;
		setPendingDrop(null);
		pending.resolve(true);
	}, [pendingDrop]);

	/** 取消拖放（关闭弹窗并拒绝投放链路） */
	const handleCancelPendingDrop = useCallback(() => {
		if (!pendingDrop) {
			return;
		}
		const pending = pendingDrop;
		setPendingDrop(null);
		pending.resolve(false);
	}, [pendingDrop]);

	/** 拖放链路刷新：导入成功后收口覆盖确认弹窗 */
	const refreshForDrop = useCallback(() => {
		p.refresh();
		if (overwritingRef.current) {
			finishOverwrite();
		}
	}, [p, finishOverwrite]);

	/** 根重排执行包装：完成后收口确认弹窗 */
	const reorderRootsForDrop = useCallback(
		async (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => {
			try {
				await p.onReorderRoots?.(sourceRootKey, targetRootKey, position);
			} finally {
				if (reorderingRef.current) {
					finishReorder();
				}
			}
		},
		[p, finishReorder],
	);

	/** 仓外导入完成：无论成败都关闭覆盖确认并清 loading（失败提示由导入链路发出） */
	const settleExternalImport = useCallback(() => {
		if (overwritingRef.current) {
			finishOverwrite();
		}
	}, [finishOverwrite]);

	/** 根重排完成：关闭重排确认并清 loading（失败提示由重排链路发出） */
	const settleRootReorder = useCallback(() => {
		if (reorderingRef.current) {
			finishReorder();
		}
	}, [finishReorder]);

	return {
		pendingOverwrite,
		setPendingOverwrite,
		overwriting,
		overwritingRef,
		pendingReorder,
		setPendingReorder,
		reordering,
		reorderingRef,
		pendingDrop,
		setPendingDrop,
		finishOverwrite,
		finishReorder,
		handleConfirmOverwrite,
		handleCancelOverwrite,
		handleConfirmReorder,
		handleCancelReorder,
		handleConfirmPendingDrop,
		handleCancelPendingDrop,
		refreshForDrop,
		reorderRootsForDrop,
		settleExternalImport,
		settleRootReorder,
	};
}
