/**
 * explorerModel — 资源管理器多根树模型（纯同步数据结构，IO 编排归 hook）。
 *
 * 多根工作区结构：roots 为虚拟顶层，每根一个 folder 节点；
 * 目录懒加载缓存（loadDir 建子节点），watch 重拉由 getLoadedDirs 提供清单。
 */

import type { DirEntry, DirListData } from './types';

/** 树节点（多根模型；roots 为虚拟顶层，每根一个 folder 节点） */
export type ExplorerNode = {
	/** 相对根路径（根节点为 ''） */
	rel: string;
	name: string;
	kind: 'file' | 'dir';
	rootKey: string;
	parent: ExplorerNode | null;
	/** 子节点列表；null = 未加载 */
	children: ExplorerNode[] | null;
	loaded: boolean;
	/** 命中 .gitignore（仅展示置灰，不从树中移除） */
	ignored: boolean;
	/** 修改时间（排序 modified 用；未请求元数据时为 0） */
	mtimeMs: number;
	/** 软链接条目（目录与文件均覆盖） */
	symlink?: boolean;
};

/** 根清单项（rootKey 唯一标识根，label 为显示名） */
export type ExplorerRootSpec = { rootKey: string; label: string };

/** 模型：纯同步数据结构，IO 编排归 hook */
export type ExplorerModel = {
	getRoots: () => ExplorerNode[];
	setRoots: (roots: ExplorerRootSpec[]) => void;
	getNode: (rootKey: string, rel: string) => ExplorerNode | null;
	/** 建子节点：自动沿 rel 建立缺失的目录链，再按 data.entries 挂子 */
	loadDir: (rootKey: string, rel: string, data: DirListData) => void;
	isLoaded: (node: ExplorerNode) => boolean;
	/** watch 重拉清单（全部已加载目录，含根 rel=''） */
	getLoadedDirs: () => { rootKey: string; rel: string }[];
	isTruncated: (rootKey: string, rel: string) => boolean;
	/** 截断目录的实际条目总数（未截断返回 0） */
	truncatedTotal: (rootKey: string, rel: string) => number;
};

/** 路径分隔符（统一 '/'，与 DirEntry.rel 产出一致） */
const SEP = '/';

/** 由 rel 计算路径段数组（根 rel='' 返回空数组） */
function pathSegments(rel: string): string[] {
	if (!rel) {
		return [];
	}
	return rel.split(SEP).filter(Boolean);
}

/** 创建目录节点 */
function createDirNode(rootKey: string, rel: string, name: string, parent: ExplorerNode | null): ExplorerNode {
	return { rel, name, kind: 'dir', rootKey, parent, children: null, loaded: false, ignored: false, mtimeMs: 0 };
}

/** 由 DirEntry 创建子节点（目录未加载、文件视为终态已加载） */
function createChildNode(rootKey: string, parentRel: string, entry: DirEntry, parent: ExplorerNode): ExplorerNode {
	return {
		rel: entry.rel,
		name: entry.name,
		kind: entry.isDirectory ? 'dir' : 'file',
		rootKey,
		parent,
		children: null,
		loaded: !entry.isDirectory,
		ignored: entry.ignored === true,
		mtimeMs: entry.mtimeMs ?? 0,
		symlink: entry.symlink === true,
	};
}

/** 截断标记 map 的键（rootKey 与 rel 拼接） */
function truncKey(rootKey: string, rel: string): string {
	return `${rootKey}\u0000${rel}`;
}

/**
 * 创建多根资源管理器模型。
 * @param roots 初始根清单
 */
export function createExplorerModel(roots: ExplorerRootSpec[]): ExplorerModel {
	/** rootKey → 根节点映射 */
	const rootMap = new Map<string, ExplorerNode>();
	/** 目录截断标记集合 */
	const truncatedDirs = new Set<string>();
	/** 截断目录的实际条目总数（与截断标记同步维护） */
	const truncatedTotals = new Map<string, number>();

	/** 建立根节点并登记（保留已有状态由 setRoots 控制，此处为纯新建） */
	function ensureRoot(spec: ExplorerRootSpec): ExplorerNode {
		const existing = rootMap.get(spec.rootKey);
		if (existing) {
			return existing;
		}
		const node = createDirNode(spec.rootKey, '', spec.label, null);
		rootMap.set(spec.rootKey, node);
		return node;
	}

	// 初始化根
	roots.forEach(ensureRoot);

	/** 沿 rel 建立目录链，返回末段节点（rel='' 返回根） */
	function ensureDirPath(rootKey: string, rel: string): ExplorerNode | null {
		const root = rootMap.get(rootKey);
		if (!root) {
			return null;
		}
		let current = root;
		const segments = pathSegments(rel);
		const prefixRel: string[] = [];
		for (const seg of segments) {
			prefixRel.push(seg);
			const segRel = prefixRel.join(SEP);
			let child = current.children?.find((c) => c.name === seg && c.kind === 'dir');
			if (!child) {
				// 缺失链段补建（保持父 children 有值以挂链）
				if (current.children === null) {
					current.children = [];
				}
				child = createDirNode(rootKey, segRel, seg, current);
				current.children.push(child);
			}
			current = child;
		}
		return current;
	}

	const model: ExplorerModel = {
		getRoots: () => Array.from(rootMap.values()),

		setRoots(nextRoots) {
			// 保留同名根（沿用加载状态），移除未在新清单中的根
			const nextKeys = new Set(nextRoots.map((r) => r.rootKey));
			for (const key of Array.from(rootMap.keys())) {
				if (!nextKeys.has(key)) {
					rootMap.delete(key);
				}
			}
			// info 按新清单顺序重建插入位：Map 迭代序=插入序，仅改 name 不会跟随根拖拽重排
			const rebuilt = new Map();
			for (const spec of nextRoots) {
				const existing = rootMap.get(spec.rootKey);
				if (existing) {
					existing.name = spec.label;
					rebuilt.set(spec.rootKey, existing);
				} else {
					const node = createDirNode(spec.rootKey, '', spec.label, null);
					rebuilt.set(spec.rootKey, node);
				}
			}
			rootMap.clear();
			for (const [key, node] of rebuilt) {
				rootMap.set(key, node);
			}
		},

		getNode(rootKey, rel) {
			const root = rootMap.get(rootKey);
			if (!root) {
				return null;
			}
			let current: ExplorerNode | null = root;
			for (const seg of pathSegments(rel)) {
				if (!current || current.children === null) {
					return null;
				}
				current = current.children.find((c) => c.name === seg) ?? null;
			}
			return current;
		},

		loadDir(rootKey, rel, data) {
			const dirNode = ensureDirPath(rootKey, rel);
			if (!dirNode || dirNode.kind !== 'dir') {
				return;
			}
			// 按 entries 顺序重建子节点列表（同名同 kind 节点复用引用）
			const prevChildren = dirNode.children ?? [];
			const nextChildren: ExplorerNode[] = [];
			for (const entry of data.entries) {
				const prev = prevChildren.find((c) => c.name === entry.name && c.kind === (entry.isDirectory ? 'dir' : 'file'));
				if (prev) {
					prev.rel = entry.rel;
					prev.ignored = entry.ignored === true;
					prev.mtimeMs = entry.mtimeMs ?? 0;
					prev.symlink = entry.symlink === true;
					nextChildren.push(prev);
				} else {
					nextChildren.push(createChildNode(rootKey, rel, entry, dirNode));
				}
			}
			dirNode.children = nextChildren;
			dirNode.loaded = true;
			// 记录/清除截断标记
			const key = truncKey(rootKey, rel);
			if (data.truncated) {
				truncatedDirs.add(key);
				truncatedTotals.set(key, data.total);
			} else {
				truncatedDirs.delete(key);
				truncatedTotals.delete(key);
			}
		},

		isLoaded: (node) => node.loaded,

		truncatedTotal(rootKey, rel) {
			return truncatedTotals.get(truncKey(rootKey, rel)) ?? 0;
		},

		getLoadedDirs() {
			/** 收集结果 */
			const result: { rootKey: string; rel: string }[] = [];
			/** 先序遍历收集已加载目录 */
			const walk = (node: ExplorerNode) => {
				if (node.kind === 'dir' && node.loaded) {
					result.push({ rootKey: node.rootKey, rel: node.rel });
				}
				if (node.children) {
					node.children.forEach(walk);
				}
			};
			rootMap.forEach(walk);
			return result;
		},

		isTruncated(rootKey, rel) {
			return truncatedDirs.has(truncKey(rootKey, rel));
		},
	};

	return model;
}

/** 同级排序与 watch diff 合并的实现位于 explorerSort.ts，此处 re-export 维持单一 import 域 */
export { sortSiblings, mergeLoadedDir } from './explorerSort';
export type { ExplorerSortOrder, MergeLoadedDirResult } from './explorerSort';
