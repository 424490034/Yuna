import {
	type ThreadInfo,
	normalizeThreadRow,
	threadInfoListEqual,
} from '../types/threadTypes';

/** 渲染层向主进程回传的线程版本提示（version 为服务端稳定版本） */
export type ThreadVersionHint = {
	id: string;
	version: string;
};

/** 详情增量请求的提示与缺口判定 */
export type ThreadDetailHintPlan = {
	hints: ThreadVersionHint[];
	needsFetch: boolean;
	versionsKnown: boolean;
};

/**
 * 增量合并线程列表：服务端只回变化行 + 完整顺序，未变化行沿用旧引用；
 * 摘要/diff 等详情字段由 applyThreadRowsPreservingDetails 按 updatedAt 保留。
 */
export function mergeThreadListIncremental(
	prev: ThreadInfo[],
	changed: ThreadInfo[],
	order: string[],
	removedIds: string[] = [],
): ThreadInfo[] {
	const removed = new Set(removedIds);
	const changedById = new Map(changed.map((row) => [row.id, row]));
	const prevById = new Map(prev.map((row) => [row.id, row]));
	const next: ThreadInfo[] = [];
	const seen = new Set<string>();
	for (const id of order) {
		if (removed.has(id) || seen.has(id)) {
			continue;
		}
		seen.add(id);
		const changedRow = changedById.get(id);
		if (!changedRow) {
			// info 未变化行直接复用旧引用，避免整表重建引发侧栏重渲染
			const prevRow = prevById.get(id);
			if (prevRow) {
				next.push(prevRow);
			}
			continue;
		}
		const existing = prevById.get(id);
		// info updatedAt 未变时保留本地详情字段（摘要/diff 统计），仅覆盖轻量字段
		const merged =
			existing && existing.updatedAt === changedRow.updatedAt
				? // info modelId/turnStatus 显式取服务端新值，清除状态时同步清掉本地残留
					{ ...existing, ...changedRow, modelId: changedRow.modelId, turnStatus: changedRow.turnStatus }
				: changedRow;
		next.push(normalizeThreadRow(merged));
	}
	// info order 为服务端完整顺序：不在顺序中的旧行视为已删除，不保留残影
	return threadInfoListEqual(prev, next) ? prev : next;
}

/** 合并版本映射：先删除消失线程，再覆盖变化行；空补丁返回原引用 */
export function mergeThreadVersions(
	prev: Record<string, string>,
	patch: Record<string, string>,
	removedIds: string[] = [],
): Record<string, string> {
	if (removedIds.length === 0 && Object.keys(patch).length === 0) {
		return prev;
	}
	const next = { ...prev };
	for (const id of removedIds) {
		delete next[id];
	}
	for (const [id, version] of Object.entries(patch)) {
		if (version) {
			next[id] = version;
		}
	}
	return next;
}

/** 全量替换版本映射（全量校准/首屏） */
export function replaceThreadVersions(patch: Record<string, string>): Record<string, string> {
	return { ...patch };
}

/** 两个版本映射是否完全一致（用于侧栏快照跳过重建） */
export function versionRecordsEqual(
	a: Record<string, string>,
	b: Record<string, string>,
): boolean {
	const aKeys = Object.keys(a);
	const bKeys = Object.keys(b);
	if (aKeys.length !== bKeys.length) {
		return false;
	}
	for (const key of aKeys) {
		if (a[key] !== b[key]) {
			return false;
		}
	}
	return true;
}

/**
 * 生成详情增量提示：已详情化的行回传旧版本供服务端跳过；
 * 缺失或版本滞后的行回传空串强制重算，服务端会比较后只回变化行。
 */
export function planThreadDetailHints(
	ids: readonly string[],
	rowVersions: Record<string, string>,
	detailVersions: Record<string, string>,
): ThreadDetailHintPlan {
	if (ids.length === 0) {
		return { hints: [], needsFetch: false, versionsKnown: false };
	}
	const versionsKnown = ids.every((id) => typeof rowVersions[id] === 'string');
	if (!versionsKnown) {
		// info 旧服务端/首屏缺版本：回空提示让服务端按全量返回详情
		return { hints: [], needsFetch: true, versionsKnown: false };
	}
	const hints = ids.map((id) => ({ id, version: detailVersions[id] ?? '' }));
	const needsFetch = ids.some((id) => detailVersions[id] !== rowVersions[id]);
	return { hints, needsFetch, versionsKnown: true };
}
