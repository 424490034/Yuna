/**
 * useExplorerRows — 可见行派生：
 * 嵌套目录标记扫描 + flatRows 扁平化（排序模式/反转/压缩/文件嵌套参与）。
 */

import { useMemo } from 'react';
import type { ExplorerModel, ExplorerNode } from '../explorerModel';
import { flattenRows, type ExplorerRow } from '../flattenRows';
import { nestSiblings } from '../explorerFileNesting';
import type { ExplorerSortOrder } from '../explorerSort';
import type { ExplorerSortLexicographic } from '../fileComparers';

/** 文件嵌套配置（与 explorer. 设置同形） */
export type ExplorerFileNestingConfig = { enabled: boolean; expand: boolean; patterns: Record<string, string> };

/** hook 参数 */
export type UseExplorerRowsParams = {
	/** 多根模型（引用恒定，结构可变） */
	model: ExplorerModel | null;
	/** 树结构版本号（模型可变结构的重算信号） */
	version: number;
	/** 展开集合 */
	expanded: ReadonlySet<string>;
	/** 生效排序模式 */
	sortOrder: ExplorerSortOrder;
	/** 同级排序反转 */
	sortReverse: boolean;
	/** 压缩单链目录 */
	compactFolders: boolean;
	/** 文件嵌套配置 */
	fileNesting?: ExplorerFileNestingConfig;
	/** 字典序偏好 */
	lexicographic: ExplorerSortLexicographic;
	/** 过滤生效时平铺（不套用文件嵌套） */
	bypassNesting: boolean;
};

/**
 * 可见行派生 hook。
 * @param p 模型/展开集合/排序与嵌套配置
 * @returns 扁平化可见行
 */
export function useExplorerRows(p: UseExplorerRowsParams): ExplorerRow[] {
	const { model, version, expanded, sortOrder, sortReverse, compactFolders, fileNesting, lexicographic, bypassNesting } =
		p;
	/** 有嵌套子项的目录 rel 集合（foldersNestsFiles 排序优先判定；与 fileNesting.enabled 解耦） */
	const nestedDirRels = useMemo(() => {
		void version;
		/** 目录 rel 集合 */
		const result = new Set<string>();
		if (!model || sortOrder !== 'foldersNestsFiles') {
			return result;
		}
		/** 当前嵌套规则（嵌套展示未启用时仍按规则判断目录是否含嵌套子项） */
		const patterns = fileNesting?.patterns ?? {};
		if (Object.keys(patterns).length === 0) {
			return result;
		}
		/** 递归扫描已加载目录，标记含嵌套子项的目录 */
		const walk = (node: ExplorerNode) => {
			if (node.kind !== 'dir' || !node.children) {
				return;
			}
			if (nestSiblings(node.children, patterns).some((entry) => entry.nested.length > 0)) {
				result.add(node.rel);
			}
			node.children.forEach(walk);
		};
		model.getRoots().forEach(walk);
		return result;
	}, [model, version, fileNesting, sortOrder]);

	return useMemo(
		() => {
			// 模型为可变结构：version 变化作为重算信号
			void version;
			return model
				? flattenRows(model, {
						expanded,
						order: sortOrder,
						sortReverse,
						compactFolders,
						fileNesting,
						lexicographic,
						hasNestsOf: (rel: string) => nestedDirRels.has(rel),
						bypassNesting,
				  })
				: [];
		},
		[
			model,
			expanded,
			version,
			sortOrder,
			sortReverse,
			compactFolders,
			fileNesting,
			lexicographic,
			nestedDirRels,
			bypassNesting,
		],
	);
}
