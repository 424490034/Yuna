/**
 * useExplorerUndoKeys — 资源管理器撤销/重做键盘执行器。
 *
 * 树组件只负责把 Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y 映射到 runUndo / runRedo；
 * 日志读写、提示与标签同步由日志条目闭包完成，执行成功后重拉树数据。
 * 支持开关（explorer.enableUndo）与确认级别（explorer.confirmUndo）。
 */

import { useCallback, useRef, useState } from 'react';
import { peekExplorerRedoEntry, peekExplorerUndoEntry, redoExplorerAction, undoExplorerAction } from './explorerUndoJournal';
import type { ExplorerConfirmUndo } from './explorerSettings';

/** 待确认的撤销/重做动作 */
export type ExplorerUndoConfirmState = {
	/** 动作类型 */
	action: 'undo' | 'redo';
	/** 条目展示名 */
	label: string;
	/** 条目影响数量（批量操作 > 1） */
	count: number;
};

/** 键盘执行器参数 */
export type UseExplorerUndoKeysParams = {
	/** 树数据刷新（撤销/重做成功后重拉已加载目录） */
	refresh: () => void;
	/** 是否启用撤销/重做（explorer.enableUndo；缺省启用） */
	enabled?: boolean;
	/** 撤销确认级别（explorer.confirmUndo；缺省 default） */
	confirmUndo?: ExplorerConfirmUndo;
};

/** 键盘执行器返回值 */
export type ExplorerUndoKeys = {
	/** 执行撤销（空栈/重入时静默；需确认时进入待确认态） */
	runUndo: () => void;
	/** 执行重做（空栈/重入时静默；需确认时进入待确认态） */
	runRedo: () => void;
	/** 待确认状态（null 表示无） */
	pendingConfirm: ExplorerUndoConfirmState | null;
	/** 确认执行待处理动作 */
	confirmPending: () => void;
	/** 取消待处理动作 */
	cancelPending: () => void;
};

/** 撤销确认级别是否需要弹窗（verbose=每次；default=仅批量；light=不确认） */
function needsConfirm(level: ExplorerConfirmUndo, count: number): boolean {
	if (level === 'verbose') {
		return true;
	}
	if (level === 'default') {
		return count > 1;
	}
	return false;
}

/**
 * 创建撤销/重做键盘执行器。
 * @param params 刷新回调与撤销策略
 * @returns 撤销/重做执行函数与待确认状态
 */
export function useExplorerUndoKeys(params: UseExplorerUndoKeysParams): ExplorerUndoKeys {
	/** 最新参数快照（避免键盘处理器随配置频繁重建） */
	const paramsRef = useRef(params);
	paramsRef.current = params;
	/** 待确认动作 */
	const [pendingConfirm, setPendingConfirm] = useState<ExplorerUndoConfirmState | null>(null);

	/** 真正执行动作（确认后与无需确认时共用） */
	const execute = useCallback((action: 'undo' | 'redo') => {
		const runner = action === 'undo' ? undoExplorerAction : redoExplorerAction;
		void runner().then((outcome) => {
			if (outcome.status === 'done') {
				paramsRef.current.refresh();
			}
		});
	}, []);

	/** 请求执行：按开关与确认级别决定直接执行或进入待确认态 */
	const request = useCallback((action: 'undo' | 'redo') => {
		const { enabled, confirmUndo } = paramsRef.current;
		if (enabled === false) {
			return;
		}
		/** 目标条目快照 */
		const entry = action === 'undo' ? peekExplorerUndoEntry() : peekExplorerRedoEntry();
		if (!entry) {
			execute(action);
			return;
		}
		/** 条目影响数量（缺省视为单条） */
		const count = entry.itemCount ?? 1;
		if (needsConfirm(confirmUndo ?? 'default', count)) {
			setPendingConfirm({ action, label: entry.label, count });
			return;
		}
		execute(action);
	}, [execute]);

	/** 撤销：成功后重拉树数据（提示由日志条目闭包发出） */
	const runUndo = useCallback(() => request('undo'), [request]);

	/** 重做：成功后重拉树数据（提示由日志条目闭包发出） */
	const runRedo = useCallback(() => request('redo'), [request]);

	/** 确认执行待处理动作 */
	const confirmPending = useCallback(() => {
		const pending = pendingConfirm;
		setPendingConfirm(null);
		if (pending) {
			execute(pending.action);
		}
	}, [pendingConfirm, execute]);

	/** 取消待处理动作 */
	const cancelPending = useCallback(() => setPendingConfirm(null), []);

	return { runUndo, runRedo, pendingConfirm, confirmPending, cancelPending };
}
