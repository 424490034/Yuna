/**
 * SCM 文件夹树工具：把扁平变更路径列表构建为嵌套目录树
 * （目录优先排序 + 单子目录链自动压缩），纯函数便于单测。
 */

/** 树节点：目录或文件（文件节点 children 恒为空数组） */
export interface ScmTreeNode {
	/** 完整工作区相对路径（压缩后为被压缩最深目录的完整路径，/ 归一） */
	rel: string;
	/** 展示名（压缩后为多级拼接，如 "src/foo/bar"） */
	name: string;
	/** 是否目录节点 */
	isDirectory: boolean;
	/** 子节点（文件节点为空数组） */
	children: ScmTreeNode[];
}

/** 目录展示名分隔符：与文件系统一致（Windows 显示反斜杠，与源码管理视图目录名一致） */
const DISPLAY_SEP = typeof navigator !== 'undefined' && /win/i.test(navigator.platform) ? '\\' : '/';

/** 同级排序：目录优先，其次按名称字典序（VS Code SCMTreeSorter 语义） */
function compareSibling(a: ScmTreeNode, b: ScmTreeNode): number {
	if (a.isDirectory !== b.isDirectory) {
		return a.isDirectory ? -1 : 1;
	}
	return a.name.localeCompare(b.name);
}

/** 归一化路径：反斜杠转正斜杠、去掉开头 ./，返回段数组 */
function normalizeSegments(rel: string): string[] {
	const norm = rel.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
	return norm ? norm.split('/') : [];
}

/** 把单个路径按段插入目录树（目录节点按需创建） */
function insertPath(root: ScmTreeNode[], segments: string[]): void {
	let dirs = root;
	let prefix = '';
	for (let i = 0; i < segments.length; i++) {
		const seg = segments[i]!;
		const rel = prefix ? `${prefix}/${seg}` : seg;
		const isLast = i === segments.length - 1;
		let node = dirs.find((d) => d.rel === rel);
		if (!node) {
			node = { rel, name: seg, isDirectory: !isLast, children: [] };
			dirs.push(node);
		}
		if (isLast) {
			// 叶子节点（文件）；与既有目录节点冲突时以文件为准
			node.isDirectory = false;
			node.name = seg;
			node.children = [];
		} else {
			node.isDirectory = true;
			dirs = node.children;
			prefix = rel;
		}
	}
}

/** 递归排序（目录优先 + 名称字典序） */
function sortTree(nodes: ScmTreeNode[]): void {
	nodes.sort(compareSibling);
	for (const node of nodes) {
		if (node.isDirectory) {
			sortTree(node.children);
		}
	}
}

/**
 * 压缩单子目录链：目录节点仅有唯一一个目录子节点时，
 * 把该子节点并入当前节点（名称用 / 拼接、路径取子节点路径、子节点接管其 children），
 * 直到子节点为文件/空目录/分支点。
 */
function compressTree(nodes: ScmTreeNode[]): ScmTreeNode[] {
	const out: ScmTreeNode[] = [];
	for (const node of nodes) {
		let cur = node;
		if (cur.isDirectory) {
			while (
				cur.children.length === 1 &&
				cur.children[0]!.isDirectory &&
				cur.children[0]!.children.length > 0
			) {
				const child = cur.children[0]!;
				cur = {
					rel: child.rel,
					name: `${cur.name}${DISPLAY_SEP}${child.name}`,
					isDirectory: true,
					children: child.children,
				};
			}
			cur.children = compressTree(cur.children);
		}
		out.push(cur);
	}
	return out;
}

/** 列表模式排序键（VS Code scm.defaultViewSortKey 语义：path/name/status） */
export type ScmPathSortKey = 'path' | 'name' | 'status';

/** 取路径最后一段（文件名），与列表展示名一致 */
function basename(rel: string): string {
	return rel.replace(/\\/g, '/').split('/').pop() ?? rel;
}

/**
 * 列表模式排序（VS Code SCMTreeSorter 列表语义）：
 * name 按文件名、status 按状态标签、path 按完整路径；前两者相同回落路径。
 * 返回新数组，不修改入参。
 */
export function sortScmPaths(
	paths: readonly string[],
	sortKey: ScmPathSortKey,
	getStatusLabel: (rel: string) => string,
): string[] {
	const out = [...paths];
	out.sort((a, b) => {
		if (sortKey === 'name') {
			// 按文件名比较；同名（不同目录）回落完整路径
			const byName = basename(a).localeCompare(basename(b));
			if (byName !== 0) {
				return byName;
			}
		} else if (sortKey === 'status') {
			// 按状态标签比较（VS Code 按 decorations.tooltip）；同状态回落完整路径
			const byStatus = getStatusLabel(a).localeCompare(getStatusLabel(b));
			if (byStatus !== 0) {
				return byStatus;
			}
		}
		return a.localeCompare(b);
	});
	return out;
}

/**
 * 把扁平变更路径列表构建为文件夹树。
 * compress 默认 true（VS Code compactFolders 默认开启）。
 */
export function buildScmTree(paths: readonly string[], compress = true): ScmTreeNode[] {
	const root: ScmTreeNode[] = [];
	for (const rel of paths) {
		const segments = normalizeSegments(rel);
		if (segments.length > 0) {
			insertPath(root, segments);
		}
	}
	sortTree(root);
	return compress ? compressTree(root) : root;
}
