/**
 * explorerSort — 同级排序与 watch 重拉 diff 合并（纯函数，模型不变式由 explorerModel 维护）。
 */

import { compareFileExtensionsDefault, compareFileNamesDefault } from './fileComparers';
import type { DirListData } from './types';
import type { ExplorerModel, ExplorerNode } from './explorerModel';

/** 排序模式（资源管理器同级排序；本期 UI 不提供切换入口） */
export type ExplorerSortOrder = 'default' | 'mixed' | 'filesFirst' | 'type' | 'modified';

/**
 * 同级排序：default=文件夹优先+文件名比较器（数字感知）；mixed=纯文件名序；
 * filesFirst=文件优先；type=文件夹优先+扩展名序；modified=文件夹优先+mtime 新在前。
 * @param children 待排序同级节点（不修改原数组）
 * @param order 排序模式
 * @param byModified modified 模式的 mtime 获取器（缺省读节点 mtimeMs）
 * @param reverse 是否反转排序方向（explorer.sortOrderReverse）
 */
export function sortSiblings(
	children: ExplorerNode[],
	order: ExplorerSortOrder,
	byModified?: (n: ExplorerNode) => number,
	reverse = false,
): ExplorerNode[] {
	const sorted = [...children];
	switch (order) {
		case 'mixed':
			// 不按目录分组，纯文件名序
			sorted.sort((a, b) => compareFileNamesDefault(a.name, b.name));
			break;
		case 'filesFirst':
			// 文件优先，其余按文件名序
			sorted.sort((a, b) => {
				if (a.kind === 'dir' && b.kind !== 'dir') {
					return 1;
				}
				if (b.kind === 'dir' && a.kind !== 'dir') {
					return -1;
				}
				return compareFileNamesDefault(a.name, b.name);
			});
			break;
		case 'type':
			// 文件夹优先；目录间按名，文件间按扩展名
			sorted.sort((a, b) => {
				if (a.kind === 'dir' && b.kind !== 'dir') {
					return -1;
				}
				if (b.kind === 'dir' && a.kind !== 'dir') {
					return 1;
				}
				if (a.kind === 'dir' && b.kind === 'dir') {
					return compareFileNamesDefault(a.name, b.name);
				}
				return compareFileExtensionsDefault(a.name, b.name);
			});
			break;
		case 'modified':
			// 文件夹优先；文件按 mtime 新在前，等值按名
			sorted.sort((a, b) => {
				if (a.kind === 'dir' && b.kind !== 'dir') {
					return -1;
				}
				if (b.kind === 'dir' && a.kind !== 'dir') {
					return 1;
				}
				const ma = byModified ? byModified(a) : a.mtimeMs;
				const mb = byModified ? byModified(b) : b.mtimeMs;
				if (ma !== mb) {
					return ma < mb ? 1 : -1;
				}
				return compareFileNamesDefault(a.name, b.name);
			});
			break;
		default:
			// default：文件夹优先 + 文件名序
			sorted.sort((a, b) => {
				if (a.kind === 'dir' && b.kind !== 'dir') {
					return -1;
				}
				if (b.kind === 'dir' && a.kind !== 'dir') {
					return 1;
				}
				return compareFileNamesDefault(a.name, b.name);
			});
	}
	if (reverse) {
		sorted.reverse();
	}
	return sorted;
}

/** diff 合并结果计数 */
export type MergeLoadedDirResult = { added: number; removed: number };

/**
 * watch 重拉后 diff 合并：复用 loadDir 的同名同 kind 引用复用语义，
 * 返回增/删子节点计数；目录展开状态由 expanded 集合持有（本函数不改 expanded）。
 * @param model 目标模型
 * @param rootKey 目标根
 * @param rel 目标目录 rel（根为 ''）
 * @param data 重拉结果
 */
export function mergeLoadedDir(
	model: ExplorerModel,
	rootKey: string,
	rel: string,
	data: DirListData,
): MergeLoadedDirResult {
	const dirNode = model.getNode(rootKey, rel);
	// 未加载/非目录：直接加载，无 diff 语义
	if (!dirNode || dirNode.kind !== 'dir' || !dirNode.loaded) {
		model.loadDir(rootKey, rel, data);
		return { added: 0, removed: 0 };
	}
	// 旧子集合（kind:name 键，kind 变化视为一删一增）
	const prevKeys = new Set((dirNode.children ?? []).map((c) => `${c.kind}:${c.name}`));
	model.loadDir(rootKey, rel, data);
	const nextNode = model.getNode(rootKey, rel);
	const nextKeys = new Set((nextNode?.children ?? []).map((c) => `${c.kind}:${c.name}`));
	let added = 0;
	let removed = 0;
	nextKeys.forEach((k) => {
		if (!prevKeys.has(k)) {
			added++;
		}
	});
	prevKeys.forEach((k) => {
		if (!nextKeys.has(k)) {
			removed++;
		}
	});
	return { added, removed };
}
