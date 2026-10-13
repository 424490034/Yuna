/**
 * flattenRows — 可见行扁平化：模型树 → 虚拟列表行。
 *
 * 压缩目录在此层生成复合行（trail 链），语义：目录已加载且唯一子项是目录时
 * 合并显示 `a/b/c`（compactFolders 默认语义）；行展开态由链尾节点持有。
 */

import { sortSiblings, type ExplorerSortOrder } from './explorerSort';
import type { ExplorerModel, ExplorerNode } from './explorerModel';

/** 可见行（压缩目录在 flatten 层生成复合节点） */
export type ExplorerRow = {
	/** 列表 key（rootKey:rel；截断标记行追加 ::truncated 后缀） */
	key: string;
	/** 末段节点（压缩行取链尾） */
	node: ExplorerNode;
	/** 0 基缩进层级（链起点深度；子行深度 = 起点深度 + trail 长度） */
	depth: number;
	/** 压缩链（无压缩时为 [node]，渲染层前段用弱化色） */
	trail: ExplorerNode[];
	/** 截断提示行（DirListData.truncated 目录展开后的行尾标记） */
	isTruncationMarker: boolean;
};

/** 展开状态键格式（rootKey:rel，与行 key 一致） */
export type ExpandedSet = ReadonlySet<string>;

/** flatten 选项 */
export type FlattenOptions = {
	/** 展开的目录键集合（rootKey:rel 格式） */
	expanded: ExpandedSet;
	/** 同级排序模式 */
	order: ExplorerSortOrder;
};

/** 展开状态键（rootKey + rel 拼接） */
function expandKey(rootKey: string, rel: string): string {
	return `${rootKey}:${rel}`;
}

/** 目录是否可压缩：已加载且恰好一个子且该子为目录（根节点 rel='' 不参与） */
function isCompressable(node: ExplorerNode): boolean {
	if (node.kind !== 'dir' || !node.loaded || !node.children) {
		return false;
	}
	return node.children.length === 1 && node.children[0].kind === 'dir';
}

/** 沿压缩链推进：返回链数组（含起点），链尾为首个不可压缩节点 */
function buildTrail(start: ExplorerNode): ExplorerNode[] {
	const trail: ExplorerNode[] = [start];
	let current = start;
	while (isCompressable(current)) {
		current = current.children![0];
		trail.push(current);
	}
	return trail;
}

/**
 * 扁平化可见树：按展开状态与排序产出虚拟列表行。
 * @param model 资源管理器模型
 * @param opts 展开集合 + 排序模式
 */
export function flattenRows(model: ExplorerModel, opts: FlattenOptions): ExplorerRow[] {
	/** 产出行 */
	const rows: ExplorerRow[] = [];
	/** 递归遍历：node 为当前子树根，depth 为其缩进层级 */
	const walk = (node: ExplorerNode, depth: number): void => {
		// 根节点（rel=''）不压缩；其余目录按压缩规则合并链
		if (node.rel !== '' && isCompressable(node)) {
			const trail = buildTrail(node);
			const tail = trail[trail.length - 1];
			const key = expandKey(node.rootKey, tail.rel);
			rows.push({ key, node: tail, depth, trail, isTruncationMarker: false });
			// 链尾展开 → 渲染链尾子级（截断标记 + 排序递归）
			if (opts.expanded.has(key)) {
				walkChildren(tail, depth + trail.length);
			}
			return;
		}
		rows.push({ key: expandKey(node.rootKey, node.rel), node, depth, trail: [node], isTruncationMarker: false });
		if (node.kind === 'dir' && node.loaded && opts.expanded.has(expandKey(node.rootKey, node.rel))) {
			walkChildren(node, depth + 1);
		}
	};

	/** 渲染目录子级：排序后递归 + 截断标记行收尾 */
	const walkChildren = (dirNode: ExplorerNode, childDepth: number): void => {
		if (!dirNode.children) {
			return;
		}
		const sorted = sortSiblings(dirNode.children, opts.order);
		sorted.forEach((child) => walk(child, childDepth));
		// 截断标记行（IDE 约定差异：行尾提示目录列表被截断）
		if (model.isTruncated(dirNode.rootKey, dirNode.rel)) {
			rows.push({
				key: `${expandKey(dirNode.rootKey, dirNode.rel)}:truncated`,
				node: dirNode,
				depth: childDepth,
				trail: [dirNode],
				isTruncationMarker: true,
			});
		}
	};

	model.getRoots().forEach((root) => walk(root, 0));
	return rows;
}
