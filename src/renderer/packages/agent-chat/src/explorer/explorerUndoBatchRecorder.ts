/**
 * explorerUndoBatchRecorder — 批量写操作（移动/复制/导入）的撤销日志记录。
 *
 * 批量操作整体成功时记为单条日志，撤销/重做按条目逐项执行并累计失败。
 */

import type { TFunction } from '../i18n';
import { pushExplorerUndoEntry } from './explorerUndoJournal';
import {
	baseNameOf,
	parentRelOf,
	type ExplorerUndoFs,
	type ExplorerUndoRemapPair,
	type ExplorerUndoReporter,
} from './explorerUndoCore';

/** 批量记录器依赖 */
export type ExplorerUndoBatchRecorderDeps = {
	/** 翻译函数 */
	t: TFunction;
	/** 本树所属根键（日志条目归属） */
	rootKey: string;
	/** 打开标签路径重映射 */
	remapTabs: (pairs: ExplorerUndoRemapPair[]) => void;
	/** git 状态刷新 */
	refreshGit: () => void | Promise<unknown>;
};

/** 批量记录器（移动/复制/导入） */
export type ExplorerUndoBatchRecorder = {
	/** 记录移动（剪切粘贴/拖拽移动，批量记为单条） */
	recordMove: (pairs: ExplorerUndoRemapPair[]) => void;
	/** 记录复制粘贴（撤销=删除副本；重做=按原源路径重新复制） */
	recordCopy: (pairs: ExplorerUndoRemapPair[]) => void;
	/** 记录仓外导入（只支持撤销；导入源为仓外绝对路径，不提供重做） */
	recordImport: (rels: string[]) => void;
};

/**
 * 创建批量记录器。
 * @param deps 记录器依赖
 * @param fs fs 逆动作封装
 * @param reporter 提示通道
 * @returns 批量记录器
 */
export function createExplorerUndoBatchRecorder(
	deps: ExplorerUndoBatchRecorderDeps,
	fs: ExplorerUndoFs,
	reporter: ExplorerUndoReporter
): ExplorerUndoBatchRecorder {
	const { t, rootKey, remapTabs, refreshGit } = deps;

	/** 记录移动：撤销=移回原父目录原名；重做=再移到原目标名 */
	const recordMove = (pairs: ExplorerUndoRemapPair[]): void => {
		if (pairs.length === 0) {
			return;
		}
		/** 展示名（单项带名称，多项带数量） */
		const label =
			pairs.length > 1
				? t('explorer.undoLabel.moveMany', { count: pairs.length })
				: t('explorer.undoLabel.move', { name: baseNameOf(pairs[0].newRel) });
		pushExplorerUndoEntry({
			kind: 'move',
			rootKey,
			label,
			itemCount: pairs.length,
			undo: async () => {
				/** 已成功移回的路径对 */
				const restoredPairs: ExplorerUndoRemapPair[] = [];
				for (const pair of pairs) {
					const moved = await fs.moveEntry(pair.newRel, parentRelOf(pair.rel), baseNameOf(pair.rel));
					if (moved != null) {
						restoredPairs.push({ rel: pair.newRel, newRel: pair.rel, isDir: pair.isDir });
					}
				}
				if (restoredPairs.length > 0) {
					remapTabs(restoredPairs);
					await refreshGit();
				}
				if (restoredPairs.length !== pairs.length) {
					reporter.undoError();
					return false;
				}
				reporter.undoDone(label);
				return true;
			},
			redo: async () => {
				/** 已成功再移动的路径对 */
				const appliedPairs: ExplorerUndoRemapPair[] = [];
				for (const pair of pairs) {
					const moved = await fs.moveEntry(pair.rel, parentRelOf(pair.newRel), baseNameOf(pair.newRel));
					if (moved != null) {
						appliedPairs.push({ rel: pair.rel, newRel: pair.newRel, isDir: pair.isDir });
					}
				}
				if (appliedPairs.length > 0) {
					remapTabs(appliedPairs);
					await refreshGit();
				}
				if (appliedPairs.length !== pairs.length) {
					reporter.redoError();
					return false;
				}
				reporter.redoDone(label);
				return true;
			},
		});
	};

	/** 记录复制粘贴：撤销=删除副本；重做=从原源路径重新复制 */
	const recordCopy = (pairs: ExplorerUndoRemapPair[]): void => {
		if (pairs.length === 0) {
			return;
		}
		/** 展示名（单项带名称，多项带数量） */
		const label =
			pairs.length > 1
				? t('explorer.undoLabel.copyMany', { count: pairs.length })
				: t('explorer.undoLabel.copy', { name: baseNameOf(pairs[0].newRel) });
		pushExplorerUndoEntry({
			kind: 'copy',
			rootKey,
			label,
			itemCount: pairs.length,
			undo: async () => {
				if (!(await fs.removeMany(pairs.map((pair) => pair.newRel)))) {
					reporter.undoError();
					return false;
				}
				reporter.undoDone(label);
				return true;
			},
			redo: async () => {
				/** 已成功复制的条目数 */
				let copied = 0;
				for (const pair of pairs) {
					const landed = await fs.copyEntry(pair.rel, parentRelOf(pair.newRel), baseNameOf(pair.newRel));
					if (landed != null) {
						copied += 1;
					}
				}
				if (copied > 0) {
					await refreshGit();
				}
				if (copied !== pairs.length) {
					reporter.redoError();
					return false;
				}
				reporter.redoDone(label);
				return true;
			},
		});
	};

	/** 记录仓外导入：撤销=删除导入副本；重做不提供（仓外源路径无法保证落点名称稳定） */
	const recordImport = (rels: string[]): void => {
		if (rels.length === 0) {
			return;
		}
		/** 展示名（单项带名称，多项带数量） */
		const label =
			rels.length > 1
				? t('explorer.undoLabel.importMany', { count: rels.length })
				: t('explorer.undoLabel.import', { name: baseNameOf(rels[0]) });
		pushExplorerUndoEntry({
			kind: 'import',
			rootKey,
			label,
			itemCount: rels.length,
			undo: async () => {
				if (!(await fs.removeMany(rels))) {
					reporter.undoError();
					return false;
				}
				reporter.undoDone(label);
				return true;
			},
			redo: async () => {
				reporter.redoError();
				return false;
			},
		});
	};

	return { recordMove, recordCopy, recordImport };
}
