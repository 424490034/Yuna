import { normalizeWorkspaceRelPathForMatch } from '../../../../../agent-chat/src/utils/agentFileChangesFromGit';

/** 磁盘对账所需的最小 tab 字段（避免与编辑器 tab 组件类型耦合） */
export type DiskReconcileTabLike = {
	filePath: string;
	rootKey?: string;
	readonly?: boolean;
	virtualContent?: unknown;
	draft?: unknown;
};

/** 判断相对路径是否被变更路径直接命中，或位于其目录之下 */
function matchesChangedPath(rel: string, changedSet: ReadonlySet<string>): boolean {
	if (changedSet.has(rel)) {
		return true;
	}
	let slash = rel.lastIndexOf('/');
	while (slash > 0) {
		if (changedSet.has(rel.slice(0, slash))) {
			return true;
		}
		slash = rel.lastIndexOf('/', slash - 1);
	}
	return false;
}

/**
 * 过滤需要参与磁盘对账的打开 tab。
 * 带变更路径时只保留命中路径的 tab，避免 agent 写单文件时把所有文件全部重读。
 */
export function filterTabsForDiskReconcile<T extends DiskReconcileTabLike>(
	tabs: readonly T[],
	rootKeyFilter: string | undefined,
	changedPaths: readonly string[] | undefined,
	mainRootKey: string
): T[] {
	// info 空路径表示整根变更，仍按全量对账
	const changedSet =
		changedPaths && changedPaths.length > 0
			? new Set(changedPaths.map((rel) => normalizeWorkspaceRelPathForMatch(rel)))
			: null;
	return tabs.filter((tab) => {
		// info 只读/虚拟文档/未落盘草稿不参与磁盘对账（无真实磁盘基线）
		if (tab.readonly || tab.virtualContent || typeof tab.draft === 'string' || !tab.filePath.trim()) {
			return false;
		}
		if (rootKeyFilter && (tab.rootKey ?? mainRootKey) !== rootKeyFilter) {
			return false;
		}
		if (changedSet) {
			const rel = normalizeWorkspaceRelPathForMatch(tab.filePath);
			if (!matchesChangedPath(rel, changedSet)) {
				return false;
			}
		}
		return true;
	});
}
