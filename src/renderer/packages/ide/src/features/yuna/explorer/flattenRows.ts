/**
 * flattenRows — 可见行扁平化：模型树 → 虚拟列表行。
 *
 * 压缩目录在此层生成复合行（trail 链），语义：目录已加载且唯一子项是目录时
 * 合并显示 `a/b/c`（compactFolders 默认语义）；行展开态由链尾节点持有。
 * 文件嵌套（explorer.fileNesting）在子级排序后按规则把相关文件挂到父文件行下。
 */

import { sortSiblings, type ExplorerSortOrder, type HasNestsOf } from './explorerSort';
import { nestSiblings } from './explorerFileNesting';
import type { ExplorerSortLexicographic } from './fileComparers';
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
	/** 文件嵌套子项数（>0 时文件行渲染展开箭头） */
	nestedCount: number;
	/** 文件嵌套子项相对路径（拖拽整组携带用；无嵌套时缺省） */
	nestedRels?: string[];
};

/** 展开状态键格式（rootKey:rel，与行 key 一致） */
export type ExpandedSet = ReadonlySet<string>;

/** 文件嵌套默认展开时的「已折叠」标记前缀（与展开键共用同一集合） */
export const NEST_COLLAPSED_PREFIX = '\u0001nest-collapsed\u0001';

/** 文件嵌套折叠标记键 */
export function nestCollapsedKey(rowKey: string): string {
	return `${NEST_COLLAPSED_PREFIX}${rowKey}`;
}

/** flatten 选项 */
export type FlattenOptions = {
	/** 展开的目录键集合（rootKey:rel 格式） */
	expanded: ExpandedSet;
	/** 同级排序模式 */
	order: ExplorerSortOrder;
	/** 是否压缩单链目录（explorer.compactFolders，缺省 true） */
	compactFolders?: boolean;
	/** 是否反转同级排序（explorer.sortOrderReverse） */
	sortReverse?: boolean;
	/** 文件嵌套配置（缺省关闭） */
	fileNesting?: { enabled: boolean; expand: boolean; patterns: Record<string, string> };
	/** 字典序选项（缺省 default） */
	lexicographic?: ExplorerSortLexicographic;
	/** 目录是否含嵌套子项的判定器（foldersNestsFiles 模式用） */
	hasNestsOf?: HasNestsOf;
	/** 过滤时平铺：为 true 时不套用文件嵌套（缺省 false，保持既有调用行为） */
	bypassNesting?: boolean;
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
 * @param opts 展开集合 + 排序模式 + 压缩/嵌套配置
 */
export function flattenRows(model: ExplorerModel, opts: FlattenOptions): ExplorerRow[] {
	/** 产出行 */
	const rows: ExplorerRow[] = [];
	/** 是否启用目录压缩（缺省开启） */
	const compact = opts.compactFolders !== false;

	/** 递归遍历：node 为当前子树根，depth 为其缩进层级 */
	const walk = (node: ExplorerNode, depth: number): void => {
		// 根节点（rel=''）不压缩；其余目录按压缩规则合并链
		if (compact && node.rel !== '' && isCompressable(node)) {
			const trail = buildTrail(node);
			const tail = trail[trail.length - 1];
			const key = expandKey(node.rootKey, tail.rel);
			rows.push({ key, node: tail, depth, trail, isTruncationMarker: false, nestedCount: 0 });
			// 链尾展开 → 渲染链尾子级（截断标记 + 排序递归）
			if (opts.expanded.has(key)) {
				walkChildren(tail, depth + trail.length);
			}
			return;
		}
		rows.push({
			key: expandKey(node.rootKey, node.rel),
			node,
			depth,
			trail: [node],
			isTruncationMarker: false,
			nestedCount: 0,
		});
		if (node.kind === 'dir' && node.loaded && opts.expanded.has(expandKey(node.rootKey, node.rel))) {
			walkChildren(node, depth + 1);
		}
	};

	/** 渲染目录子级：排序后递归 + 截断标记行收尾 */
	const walkChildren = (dirNode: ExplorerNode, childDepth: number): void => {
		if (!dirNode.children) {
			return;
		}
		const sorted = sortSiblings(
			dirNode.children,
			opts.order,
			undefined,
			opts.sortReverse === true,
			opts.hasNestsOf,
			opts.lexicographic,
		);
		/** 嵌套配置（过滤时平铺：不套用文件嵌套） */
		const nesting = opts.bypassNesting === true ? undefined : opts.fileNesting;
		/** 顶层项（node + 其下嵌套文件） */
		const entries = nesting?.enabled ? nestSiblings(sorted, nesting.patterns) : sorted.map((node) => ({ node, nested: [] }));
		entries.forEach((entry) => {
			walk(entry.node, childDepth);
			if (entry.nested.length === 0) {
				return;
			}
			// 父文件行补记嵌套数（渲染展开箭头）
			const parentRow = rows[rows.length - 1];
			if (parentRow && parentRow.node === entry.node) {
				parentRow.nestedCount = entry.nested.length;
				parentRow.nestedRels = entry.nested.map((nestedNode) => nestedNode.rel);
			}
			const key = expandKey(entry.node.rootKey, entry.node.rel);
			// 嵌套可见性：expand=true 默认展开（可折叠标记覆盖），否则按展开集合
			const nestedExpanded =
				nesting?.expand === true ? !opts.expanded.has(nestCollapsedKey(key)) : opts.expanded.has(key);
			if (nestedExpanded) {
				entry.nested.forEach((nestedNode) => walk(nestedNode, childDepth + 1));
			}
		});
		// 截断标记行（IDE 约定差异：行尾提示目录列表被截断）
		if (model.isTruncated(dirNode.rootKey, dirNode.rel)) {
			rows.push({
				key: `${expandKey(dirNode.rootKey, dirNode.rel)}:truncated`,
				node: dirNode,
				depth: childDepth,
				trail: [dirNode],
				isTruncationMarker: true,
				nestedCount: 0,
			});
		}
	};

	model.getRoots().forEach((root) => walk(root, 0));
	return rows;
}
