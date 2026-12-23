/**
 * useExplorerGitDecorations — 资源管理器行 git 装饰编排（状态字母、徽标、目录聚合气泡）。
 * 数据来自按根状态映射，本 hook 负责忽略项合并与祖先目录聚合缓存。
 */

import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../i18n';
import { aggregateDirStatus, dirStatusOf, dirStatusTitleOf } from '../gitDecorate';
import type { ExplorerRow } from '../flattenRows';
import type { GitPathStatusMap } from '../types';

/** 空目录聚合状态（查表未命中该根时的兜底，避免逐次分配） */
const EMPTY_AGGREGATED: Map<string, string> = new Map();
/** git 状态字母 → i18n 状态名键后缀（U/M/A/D/C/I → explorer.gitDecoration.*） */
const GIT_STATUS_I18N_KEYS: Record<string, string> = {
	U: 'explorer.gitDecoration.untracked',
	M: 'explorer.gitDecoration.modified',
	A: 'explorer.gitDecoration.added',
	D: 'explorer.gitDecoration.deleted',
	C: 'explorer.gitDecoration.conflict',
	I: 'explorer.gitDecoration.ignored',
};

/** hook 参数 */
export type UseExplorerGitDecorationsParams = {
	/** 根清单 */
	roots: { rootKey: string }[];
	/** 按根解析 git 状态映射 */
	statusOfRoot: (rootKey: string | undefined) => GitPathStatusMap;
	/** 当前可见行 */
	visibleRows: ExplorerRow[];
	/** 置灰开关（关闭时不参与忽略项装饰） */
	excludeGitIgnore: boolean;
	/** 翻译函数 */
	t: TFunction;
};

/** hook 产出 */
export type ExplorerGitDecorations = {
	/** git 状态字母 → 本地化状态名 */
	gitStatusName: (label: string) => string;
	/** 行 git 状态字母 */
	gitLabelOf: (row: ExplorerRow) => string;
	/** 目录行是否展示子项装饰气泡 */
	showBubbleOf: (row: ExplorerRow) => boolean;
	/** 目录行气泡 title */
	bubbleTitleOf: (row: ExplorerRow) => string;
};

/**
 * 创建行 git 装饰编排器。
 * @param p 根清单、状态映射与可见行
 */
export function useExplorerGitDecorations(p: UseExplorerGitDecorationsParams): ExplorerGitDecorations {
	/** 按根聚合 git 状态（文件级 + .gitignore 忽略标记 → 祖先目录映射；各根独立避免跨根 rel 冲突） */
	const aggregatedByRoot = useMemo(() => {
		const map = new Map<string, Map<string, string>>();
		p.roots.forEach((r) => {
			/** 合并映射：git 状态优先，未被 git 跟踪的忽略项补 'I' */
			const merged = { ...p.statusOfRoot(r.rootKey) };
			if (p.excludeGitIgnore) {
				p.visibleRows.forEach((row) => {
					if (!row.isTruncationMarker && row.node.rootKey === r.rootKey && row.node.ignored && !merged[row.node.rel]) {
						merged[row.node.rel] = { xy: '!!', label: 'I' };
					}
				});
			}
			map.set(r.rootKey, aggregateDirStatus(merged));
		});
		return map;
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [p.roots, p.statusOfRoot, p.visibleRows, p.excludeGitIgnore]);

	/** git 状态字母 → 本地化状态名（徽标/气泡 title；未知字母返回空串不设 title） */
	const gitStatusName = useCallback(
		(label: string) => {
			const key = GIT_STATUS_I18N_KEYS[label.toUpperCase()];
			return key ? p.t(key) : '';
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[p.t],
	);

	/** git 状态字母查询：文件行查所属根状态映射（忽略态回落 I）；目录行取该根内子树聚合状态 */
	const gitLabelOf = useCallback(
		(row: ExplorerRow) => {
			const rootStatus = p.statusOfRoot(row.node.rootKey);
			// 自身被 .gitignore 命中且无 git 跟踪状态：文件/目录统一回落 'I'
			const direct = rootStatus[row.node.rel]?.label;
			if (direct) {
				return direct;
			}
			if (row.node.ignored && p.excludeGitIgnore) {
				return 'I';
			}
			if (row.node.kind === 'dir') {
				return dirStatusOf(aggregatedByRoot.get(row.node.rootKey) ?? EMPTY_AGGREGATED, row.node.rel);
			}
			return '';
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[p.statusOfRoot, aggregatedByRoot, p.excludeGitIgnore],
	);

	/** 目录行是否展示子项装饰气泡（自身无直接状态、颜色由后代聚合而来） */
	const showBubbleOf = useCallback(
		(row: ExplorerRow) =>
			row.node.kind === 'dir' &&
			!row.node.ignored &&
			!p.statusOfRoot(row.node.rootKey)[row.node.rel] &&
			Boolean(dirStatusOf(aggregatedByRoot.get(row.node.rootKey) ?? EMPTY_AGGREGATED, row.node.rel)),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[p.statusOfRoot, aggregatedByRoot],
	);

	/** 目录行气泡 title（聚合状态本地化名；无状态空串） */
	const bubbleTitleOf = useCallback(
		(row: ExplorerRow) =>
			dirStatusTitleOf(aggregatedByRoot.get(row.node.rootKey) ?? EMPTY_AGGREGATED, row.node.rel, gitStatusName),
		[aggregatedByRoot, gitStatusName],
	);

	return { gitStatusName, gitLabelOf, showBubbleOf, bubbleTitleOf };
}
