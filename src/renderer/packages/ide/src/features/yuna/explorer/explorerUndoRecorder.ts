/**
 * explorerUndoRecorder — 资源管理器可逆操作记录器。
 *
 * 写操作整体成功后，把逆动作（撤销/重做）封装成日志条目写入 explorerUndoJournal；
 * 失败提示与成功提示由本条目的闭包负责，日志模块保持与 UI 解耦。
 */

import { pushExplorerUndoEntry } from './explorerUndoJournal';
import {
	baseNameOf,
	childRelOf,
	createExplorerUndoFs,
	createExplorerUndoReporter,
	type ExplorerUndoRecorderDeps,
} from './explorerUndoCore';
import {
	createExplorerUndoBatchRecorder,
	type ExplorerUndoBatchRecorder,
} from './explorerUndoBatchRecorder';

export type { ExplorerUndoRecorderDeps, ExplorerUndoRemapPair } from './explorerUndoCore';

/** 可逆操作记录器（各写操作成功后调用对应 record 方法） */
export type ExplorerUndoRecorder = {
	/** 记录新建文件/文件夹（新建条目为一次操作） */
	recordCreate: (parentRel: string, name: string, kind: 'file' | 'dir') => void;
	/** 记录重命名（同目录内改回原名） */
	recordRename: (oldRel: string, newRel: string, isDir: boolean) => void;
} & ExplorerUndoBatchRecorder;

/**
 * 创建可逆操作记录器。
 * @param deps 记录器依赖（fs 通道/提示/git 刷新/标签同步）
 * @returns 记录器
 */
export function createExplorerUndoRecorder(deps: ExplorerUndoRecorderDeps): ExplorerUndoRecorder {
	const { t, rootKey, notifyError, notifyInfo, refreshGit, remapTabs } = deps;
	/** fs 逆动作封装 */
	const fs = createExplorerUndoFs(deps);
	/** 提示通道 */
	const reporter = createExplorerUndoReporter(t, notifyError, notifyInfo);

	/** 记录新建：撤销=递归删除新条目；重做=按原路径重建 */
	const recordCreate = (parentRel: string, name: string, kind: 'file' | 'dir'): void => {
		/** 新建条目相对路径 */
		const createdRel = childRelOf(parentRel, name);
		/** 展示名（末段名称） */
		const label = t('explorer.undoLabel.create', { name: baseNameOf(createdRel) });
		pushExplorerUndoEntry({
			kind: 'create',
			rootKey,
			label,
			itemCount: 1,
			undo: async () => {
				if (!(await fs.removeMany([createdRel]))) {
					reporter.undoError();
					return false;
				}
				reporter.undoDone(label);
				return true;
			},
			redo: async () => {
				if (!(await fs.createEntry(createdRel, kind))) {
					reporter.redoError();
					return false;
				}
				await refreshGit();
				reporter.redoDone(label);
				return true;
			},
		});
	};

	/** 记录重命名：撤销=改回原名；重做=再改新名 */
	const recordRename = (oldRel: string, newRel: string, isDir: boolean): void => {
		/** 原名 */
		const oldName = baseNameOf(oldRel);
		/** 新名 */
		const newName = baseNameOf(newRel);
		/** 展示名（以新名标识本次操作） */
		const label = t('explorer.undoLabel.rename', { name: newName });
		pushExplorerUndoEntry({
			kind: 'rename',
			rootKey,
			label,
			itemCount: 1,
			undo: async () => {
				const restored = await fs.renameEntry(newRel, oldName);
				if (restored == null) {
					reporter.undoError();
					return false;
				}
				// 打开标签按目录前缀同步回原名
				remapTabs([{ rel: newRel, newRel: oldRel, isDir }]);
				await refreshGit();
				reporter.undoDone(label);
				return true;
			},
			redo: async () => {
				const applied = await fs.renameEntry(oldRel, newName);
				if (applied == null) {
					reporter.redoError();
					return false;
				}
				remapTabs([{ rel: oldRel, newRel: applied, isDir }]);
				await refreshGit();
				reporter.redoDone(label);
				return true;
			},
		});
	};

	/** 批量记录器（移动/复制/导入） */
	const batch = createExplorerUndoBatchRecorder({ t, rootKey, remapTabs, refreshGit }, fs, reporter);

	return { recordCreate, recordRename, ...batch };
}
