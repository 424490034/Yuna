/**
 * useExplorerReveal — reveal 目标逐级定位：
 * 祖先链懒加载、展开集合合并、嵌套父展开、目标行选中。
 */

import { useEffect, useRef } from 'react';
import type { ExplorerModel } from '../explorerModel';
import { buildExpandedKey, flattenRows, nestCollapsedKey } from '../flattenRows';
import { sortSiblings } from '../explorerSort';
import { nestSiblings } from '../explorerFileNesting';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerSortLexicographic } from '../fileComparers';
import { DEFAULT_AUTO_REVEAL_EXCLUDE, isPathOrAncestorExcluded } from '../../../../../../../../shared/ide/explorerGlob';
import { parentRelOf } from '../pathUtils';
import type { UseExplorerModelParams } from './useExplorerModelTypes';

/** hook 参数 */
export type UseExplorerRevealParams = {
	/** 编辑器激活文件 reveal 目标 */
	revealTarget: { rootKey: string; rel: string } | null;
	/** 最新参数快照（排除规则/排序/文件嵌套配置） */
	paramsRef: { current: UseExplorerModelParams };
	/** 多根模型引用 */
	modelRef: { current: ExplorerModel | null };
	/** 展开集合镜像 */
	expandedRef: { current: ReadonlySet<string> };
	/** 展开集合统一写入口 */
	applyExpanded: (updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void;
	/** 确保目录已加载 */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 写入选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
	/** 字典序偏好（嵌套链解析与扁平化一致） */
	lexicographic: ExplorerSortLexicographic;
};

/**
 * reveal 定位 hook。
 * @param p reveal 目标/模型引用/展开集合/加载与选中回调
 */
export function useExplorerReveal(p: UseExplorerRevealParams): void {
	const { revealTarget, ensureDirLoaded, applyExpanded, lexicographic } = p;
	/** 参数快照（effect 只随 reveal 目标与稳定回调重启） */
	const latestRef = useRef(p);
	latestRef.current = p;

	// reveal 定位：逐级懒加载祖先链 → 祖先入 expanded → 嵌套父展开 → 目标行选中
	useEffect(() => {
		if (!revealTarget || !revealTarget.rel) {
			return;
		}
		const { paramsRef, modelRef, expandedRef, setSelection } = latestRef.current;
		const revealExclude = paramsRef.current.autoRevealExclude ?? DEFAULT_AUTO_REVEAL_EXCLUDE;
		if (isPathOrAncestorExcluded(revealTarget.rel, revealExclude)) {
			return;
		}
		/** 竞态标记 */
		let cancelled = false;
		void (async () => {
			const model = modelRef.current;
			if (!model) {
				return;
			}
			const { rootKey, rel } = revealTarget;
			// 父目录链（含根 ''）
			const segs = rel.split('/').filter(Boolean);
			/** 祖先目录 rel 链 */
			const parentRels: string[] = [''];
			for (let i = 1; i < segs.length; i++) {
				parentRels.push(segs.slice(0, i).join('/'));
			}
			// 逐级懒加载（祖先链必须可展开）
			for (const pr of parentRels) {
				if (cancelled) {
					return;
				}
				await ensureDirLoaded(rootKey, pr);
			}
			if (cancelled) {
				return;
			}
			// 祖先链加入展开集合（非根）；同类变更用 changed 标记，避免增删抵消时漏写
			const merged = new Set(expandedRef.current);
			/** 展开集合是否发生变更 */
			let changed = false;
			parentRels.forEach((pr) => {
				/** 祖先目录展开键 */
				const ancestorKey = buildExpandedKey(rootKey, pr);
				if (pr && !merged.has(ancestorKey)) {
					merged.add(ancestorKey);
					changed = true;
				}
			});
			// 嵌套父展开：目标为已被 file nesting 收纳的文件时，按规则解析其顶层父文件
			const nesting = paramsRef.current.fileNesting;
			/** 目标文件的顶层嵌套父文件 rel（非嵌套目标为 null） */
			let nestedParentRel: string | null = null;
			const targetNode = model.getNode(rootKey, rel);
			if (nesting?.enabled === true && paramsRef.current.bypassNesting !== true && targetNode?.kind === 'file') {
				/** 目标父目录节点（同级条目即嵌套规则输入） */
				const parentNode = model.getNode(rootKey, parentRelOf(rel));
				if (parentNode?.children) {
					/** 与 flatten 一致的排序（同级先匹配者优先的规则结果保持稳定） */
					const sorted = sortSiblings(
						parentNode.children,
						paramsRef.current.sortOrder ?? 'default',
						undefined,
						paramsRef.current.sortReverse === true,
						undefined,
						lexicographic,
					);
					/** 收纳目标文件的顶层嵌套项 */
					const entry = nestSiblings(sorted, nesting.patterns).find((item) =>
						item.nested.some((nestedNode) => nestedNode.rel === rel),
					);
					if (entry) {
						nestedParentRel = entry.node.rel;
					}
				}
			}
			if (nestedParentRel !== null) {
				/** 嵌套父展开键（与 flatten 的父文件行 key 一致） */
				const parentKey = buildExpandedKey(rootKey, nestedParentRel);
				if (nesting?.expand === true) {
					// 默认展开模式：清除折叠标记即露出嵌套子项
					if (merged.delete(nestCollapsedKey(parentKey))) {
						changed = true;
					}
				} else if (!merged.has(parentKey)) {
					// 默认折叠模式：补入展开键即露出嵌套子项
					merged.add(parentKey);
					changed = true;
				}
			}
			if (changed) {
				applyExpanded(() => merged);
			}
			// 目标定位选中（压缩链匹配：目标可能是链中段节点；按归属根限定，防跨根同名 rel 误选）
			const nextRows = flattenRows(model, { expanded: merged, order: 'default' });
			const hit = nextRows.find(
				(r) => r.node.rootKey === rootKey && (r.node.rel === rel || r.trail.some((n) => n.rel === rel)),
			);
			if (hit) {
				setSelection({ focusKey: hit.key, selected: new Set([hit.key]), anchorKey: hit.key });
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [revealTarget, ensureDirLoaded, applyExpanded, lexicographic]);
}
