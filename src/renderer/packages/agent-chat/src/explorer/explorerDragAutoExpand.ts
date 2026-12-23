/**
 * explorerDragAutoExpand — 拖拽悬停自动展开的复原集合计算（纯函数）。
 *
 * 自动展开条目显式保存「根键 + 相对路径」，不从拼接键反解：
 * 根键本身可能含冒号（如盘符路径），取第一个冒号切分会得到错误根键。
 */

import { buildExpandedKey } from './flattenRows';

/** 自动展开条目（根键 + 相对路径） */
export type AutoExpandedEntry = {
	/** 条目所属根键 */
	rootKey: string;
	/** 相对根路径 */
	rel: string;
};

/**
 * 计算拖拽结束后需要重新折叠的目录。
 * @param autoExpanded 本次拖拽自动展开的条目
 * @param expanded 当前已展开的目录键集合（用于排除用户已手动折叠的目录）
 * @param preserveKeys 保留展开的目录键集合（投放目标及其祖先链，避免投放后目标被折叠）
 * @returns 需要折叠的条目（保持自动展开列表的遍历顺序）
 */
export function computeAutoCollapseKeys(
	autoExpanded: readonly AutoExpandedEntry[],
	expanded: ReadonlySet<string>,
	preserveKeys?: ReadonlySet<string>,
): AutoExpandedEntry[] {
	/** 需要折叠的条目 */
	const collapse: AutoExpandedEntry[] = [];
	for (const entry of autoExpanded) {
		/** 条目对应的展开键 */
		const key = buildExpandedKey(entry.rootKey, entry.rel);
		if (!expanded.has(key)) {
			continue;
		}
		if (preserveKeys?.has(key)) {
			continue;
		}
		collapse.push(entry);
	}
	return collapse;
}
