/**
 * explorerStickyHeader — 粘性目录表头纯函数：按滚动偏移推导当前首个可见行的最近祖先行。
 * 仅返回完整滚出视口的直接父链中最近一层，供渲染层固定展示 1 行。
 */

import type { ExplorerRow } from './flattenRows';

/** 粘性表头（index 为行索引，点击定位复用） */
export type ExplorerStickyHeader = {
	/** 祖先行的扁平索引 */
	index: number;
	/** 祖先行 key */
	key: string;
	/** 祖先行显示名（压缩链按 `a/b` 拼接） */
	label: string;
	/** 祖先行缩进层级 */
	depth: number;
};

/**
 * 推导粘性表头。
 * @param args 可见行 + 滚动偏移 + 行高
 */
export function resolveStickyHeader(args: {
	rows: ExplorerRow[];
	scrollOffset: number;
	rowHeight: number;
}): ExplorerStickyHeader | null {
	const { rows, rowHeight } = args;
	if (rows.length === 0 || rowHeight <= 0) {
		return null;
	}
	// 首个可见行索引（滚动偏移越界时夹到有效区间）
	const first = Math.min(rows.length - 1, Math.max(0, Math.floor(args.scrollOffset / rowHeight)));
	const row = rows[first];
	// 顶级根行无祖先可固定
	if (!row || row.depth === 0) {
		return null;
	}
	/** 最近祖先行索引（-1=未命中） */
	let ancestorIndex = -1;
	// 向上回溯取首个深度更小的行即为最近祖先
	for (let i = first - 1; i >= 0; i -= 1) {
		if (rows[i].depth < row.depth) {
			ancestorIndex = i;
			break;
		}
	}
	if (ancestorIndex < 0) {
		return null;
	}
	const ancestor = rows[ancestorIndex];
	return {
		index: ancestorIndex,
		key: ancestor.key,
		label: ancestor.trail.map((n) => n.name).join('/'),
		depth: ancestor.depth,
	};
}
