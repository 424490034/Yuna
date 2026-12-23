/**
 * deleteTargets — 删除目标收集与结果归并（纯函数）。
 *
 * 根行（rel='')与截断标记行永远不参与删除；执行结果按根分组返回，
 * 失败项通过相对路径回溯到目标行，供回收站失败降级重试。
 */

import type { ExplorerRow } from './flattenRows';
import type { ExplorerSelectionState } from './behaviorTable';
import type { ExplorerDeleteBatchResult } from './deleteDetails';

/** 删除目标行快照（确认弹窗展示与执行分派共用） */
export type DeleteTarget = {
	/** 行 key（rootKey:rel） */
	key: string;
	/** 相对路径 */
	rel: string;
	/** 显示名 */
	name: string;
	/** 是否目录 */
	isDir: boolean;
	/** 所属根键 */
	rootKey: string;
};

/** 单根执行结果（携带原始目标便于回溯） */
export type DeleteGroupResult = {
	/** 该根键 */
	rootKey: string;
	/** 该根下的目标 */
	targets: DeleteTarget[];
	/** 逐项结果 */
	result: ExplorerDeleteBatchResult;
};

/** 可删目标收集结果 */
export type CollectedDeleteTargets = {
	/** 待删除目标 */
	targets: DeleteTarget[];
	/** 目标对应行（警告判定用） */
	targetRows: ExplorerRow[];
};

/**
 * 从可见行与选择集收集可删目标（排除根行与截断标记行）。
 * @param rows 当前可见行
 * @param selection 当前选择状态
 */
export function collectDeleteTargets(
	rows: ExplorerRow[],
	selection: ExplorerSelectionState,
): CollectedDeleteTargets {
	/** 行 key → 行映射 */
	const rowsByKey = new Map(rows.map((row) => [row.key, row]));
	/** 待删除目标 */
	const targets: DeleteTarget[] = [];
	/** 目标对应行 */
	const targetRows: ExplorerRow[] = [];
	selection.selected.forEach((key) => {
		const row = rowsByKey.get(key);
		if (!row || row.isTruncationMarker || row.node.rel === '') {
			return;
		}
		targets.push({
			key: row.key,
			rel: row.node.rel,
			name: row.node.name,
			isDir: row.node.kind === 'dir',
			rootKey: row.node.rootKey,
		});
		targetRows.push(row);
	});
	return { targets, targetRows };
}

/**
 * 按根键分组（执行期多根并行）。
 * @param targets 待删除目标
 */
export function groupDeleteTargets(targets: DeleteTarget[]): Map<string, DeleteTarget[]> {
	/** 根键 → 目标列表 */
	const targetsByRoot = new Map<string, DeleteTarget[]>();
	targets.forEach((target) => {
		const list = targetsByRoot.get(target.rootKey);
		if (list) {
			list.push(target);
		} else {
			targetsByRoot.set(target.rootKey, [target]);
		}
	});
	return targetsByRoot;
}

/**
 * 从执行结果回溯失败目标（只返回失败项）。
 * @param results 各根执行结果
 */
export function failedDeleteTargets(results: DeleteGroupResult[]): DeleteTarget[] {
	return results.flatMap((entry) => {
		/** 失败相对路径集合 */
		const failedRels = new Set(entry.result.failed);
		return entry.targets.filter((target) => failedRels.has(target.rel));
	});
}
