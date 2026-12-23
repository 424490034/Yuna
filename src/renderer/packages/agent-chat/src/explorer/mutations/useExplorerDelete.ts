/**
 * useExplorerDelete — 资源管理器回收站删除与永久删除（逐项结果、只读门禁、降级重试）。
 */

import type { ExplorerDeleteBatchResult } from '../deleteDetails';
import { translateFsError } from '../fsErrorText';
import type { ExplorerMutationContext } from './explorerMutationContext';

/** 删除写操作 */
export type ExplorerDeleteMutations = {
	/** 批量删除（移到回收站） */
	trashEntries: (rels: string[]) => Promise<boolean>;
	/** 移到回收站并返回逐项结果（降级永久删除时只重试失败项用） */
	trashEntriesDetailed: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
	/** 批量永久删除 */
	deletePermanentEntries: (rels: string[]) => Promise<boolean>;
	/** 永久删除并返回逐项结果 */
	deletePermanentDetailed: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
};

/**
 * 创建删除写操作。
 * @param ctx 共享上下文
 */
export function createExplorerDelete(ctx: ExplorerMutationContext): ExplorerDeleteMutations {
	const { shell, t, writeOptions, notifyError, isReadonlyRel, applyRemoval, refreshGit } = ctx;

	/**
	 * 逐项删除执行器：单条失败不影响同批其余项，成功项同步标签并刷新 git。
	 * @param rels 待删除相对路径
	 * @param channel 删除通道（回收站 / 永久删除）
	 */
	const runDeleteBatch = async (
		rels: string[],
		channel: 'fs:trashEntry' | 'fs:removeEntry'
	): Promise<ExplorerDeleteBatchResult> => {
		// info 只读门禁：任一目标命中只读规则时整批拒绝（失败项保留供降级重试判定）
		if (rels.some((rel) => isReadonlyRel(rel, false) || isReadonlyRel(rel, true))) {
			notifyError(t('explorer.errTargetReadonly'));
			return { ok: false, succeeded: [], failed: [...rels], errorCode: 'path-readonly' };
		}
		/** 成功项 */
		const succeeded: string[] = [];
		/** 失败项 */
		const failed: string[] = [];
		/** 首个失败原因 */
		let errorCode: string | undefined;
		for (const rel of rels) {
			const r = (await shell.invoke(channel, rel, writeOptions)) as {
				ok?: boolean;
				error?: string;
			};
			if (r?.ok) {
				succeeded.push(rel);
				continue;
			}
			failed.push(rel);
			errorCode = errorCode ?? r?.error ?? 'unknown';
		}
		if (succeeded.length > 0) {
			applyRemoval(succeeded);
			await refreshGit();
		}
		if (failed.length > 0) {
			notifyError(translateFsError(t, errorCode, 'explorer.errDelete', 'delete'));
		}
		return { ok: failed.length === 0, succeeded, failed, ...(errorCode ? { errorCode } : {}) };
	};

	/** 批量删除（移到回收站）：不写入撤销日志（回收站内容无法可靠还原） */
	const trashEntriesDetailed = (rels: string[]): Promise<ExplorerDeleteBatchResult> =>
		runDeleteBatch(rels, 'fs:trashEntry');

	/** 移到回收站的布尔兼容入口 */
	const trashEntries = async (rels: string[]): Promise<boolean> => (await trashEntriesDetailed(rels)).ok;

	/** 批量永久删除（不可恢复）：不写入撤销日志（无法可靠还原） */
	const deletePermanentDetailed = (rels: string[]): Promise<ExplorerDeleteBatchResult> =>
		runDeleteBatch(rels, 'fs:removeEntry');

	/** 永久删除的布尔兼容入口 */
	const deletePermanentEntries = async (rels: string[]): Promise<boolean> =>
		(await deletePermanentDetailed(rels)).ok;

	return { trashEntries, trashEntriesDetailed, deletePermanentEntries, deletePermanentDetailed };
}
