/**
 * useExplorerUndoKeys — 资源管理器撤销/重做键盘执行器。
 *
 * 树组件只负责把 Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y 映射到 runUndo / runRedo；
 * 日志读写、提示与标签同步由日志条目闭包完成，执行成功后重拉树数据。
 */

import { useCallback, useRef } from 'react';
import { redoExplorerAction, undoExplorerAction } from './explorerUndoJournal';

/** 键盘执行器参数 */
export type UseExplorerUndoKeysParams = {
	/** 树数据刷新（撤销/重做成功后重拉已加载目录） */
	refresh: () => void;
};

/** 键盘执行器返回值 */
export type ExplorerUndoKeys = {
	/** 执行撤销（空栈/重入时静默） */
	runUndo: () => void;
	/** 执行重做（空栈/重入时静默） */
	runRedo: () => void;
};

/**
 * 创建撤销/重做键盘执行器。
 * @param params 刷新回调
 * @returns 撤销/重做执行函数
 */
export function useExplorerUndoKeys(params: UseExplorerUndoKeysParams): ExplorerUndoKeys {
	/** 刷新回调最新引用（避免依赖变化导致键盘处理器重建） */
	const refreshRef = useRef(params.refresh);
	refreshRef.current = params.refresh;

	/** 撤销：成功后重拉树数据（提示由日志条目闭包发出） */
	const runUndo = useCallback(() => {
		void undoExplorerAction().then((outcome) => {
			if (outcome.status === 'done') {
				refreshRef.current();
			}
		});
	}, []);

	/** 重做：成功后重拉树数据（提示由日志条目闭包发出） */
	const runRedo = useCallback(() => {
		void redoExplorerAction().then((outcome) => {
			if (outcome.status === 'done') {
				refreshRef.current();
			}
		});
	}, []);

	return { runUndo, runRedo };
}
