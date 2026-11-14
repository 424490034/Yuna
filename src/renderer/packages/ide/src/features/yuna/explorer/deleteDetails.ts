/**
 * deleteDetails — 逐项删除结果与扩展动作类型。
 *
 * 动作桥的公开签名保持布尔兼容；删除流程通过可选扩展方法读取逐项成败，
 * 以便回收站失败降级时只重试失败条目。
 */

import type { WorkspaceExplorerActions } from './types';

/** 逐项删除结果 */
export type ExplorerDeleteBatchResult = {
	/** 是否全部删除成功 */
	ok: boolean;
	/** 成功删除的相对路径 */
	succeeded: string[];
	/** 失败（或未执行）的相对路径 */
	failed: string[];
	/** 首个失败原因（主进程错误码） */
	errorCode?: string;
};

/** 删除类动作的逐项结果扩展（缺省时调用方回落布尔签名） */
export type ExplorerActionsWithDeleteDetails = WorkspaceExplorerActions & {
	/** 移到回收站并返回逐项结果 */
	trashEntriesDetailed?: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
	/** 永久删除并返回逐项结果 */
	deletePermanentDetailed?: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
};

/**
 * 读取动作桥的逐项删除能力（缺省返回 null）。
 * @param actions 动作桥
 */
export function readDeleteDetails(
	actions: WorkspaceExplorerActions,
): Required<Pick<ExplorerActionsWithDeleteDetails, 'trashEntriesDetailed' | 'deletePermanentDetailed'>> | null {
	/** 扩展视图（仅当两个方法都存在时启用逐项语义） */
	const extended = actions as ExplorerActionsWithDeleteDetails;
	if (extended.trashEntriesDetailed && extended.deletePermanentDetailed) {
		return {
			trashEntriesDetailed: extended.trashEntriesDetailed,
			deletePermanentDetailed: extended.deletePermanentDetailed,
		};
	}
	return null;
}
