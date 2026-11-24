/**
 * workspaceIndexAdapter — 工作区文件索引键适配层。
 *
 * 统一「索引根键 + 相对路径键」的归一规则，调用方不再各自处理正/反斜杠与尾斜杠；
 * 索引数据仍由工作区文件索引单例持有，本层只做键归一与查询委托，避免多套键并行。
 */

import { getWorkspaceFileIndex } from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';
import { IGNORED_DIR_NAMES } from './workspaceGuardCore';
import type { PreparedQuery } from './fuzzyFileSearchCore';
import { createWorkspaceSearchIndex, type WorkspaceSearchIndex } from './workspaceSearchIndexCore';

/** 快速打开文件清单拉取上限（宽松上限：内存评分 5 万条路径可在数十 ms 内完成） */
export const WORKSPACE_SEARCH_MAX_FILES = 50000;

/** 归一索引根键（正斜杠 + 去尾斜杠，与索引单例所有权键形态一致） */
export function normalizeWorkspaceRootKey(root: string): string {
	return root.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 判定是否为绝对路径（Windows 盘符或 POSIX 根） */
function isAbsoluteLike(target: string): boolean {
	return target.startsWith('/') || /^[A-Za-z]:\//.test(target);
}

/**
 * 归一相对路径键（正斜杠 + 去 `./` 前缀）。
 * 绝对路径按根键剥离为相对；根外绝对路径原样返回（由调用方做越界守卫）。
 */
export function toWorkspaceRelativeKey(rootAbs: string, target: string): string {
	const normalized = target.replace(/\\/g, '/');
	if (!isAbsoluteLike(normalized)) {
		return normalized.replace(/^\.\//, '');
	}
	const rootKey = normalizeWorkspaceRootKey(rootAbs);
	if (normalized === rootKey) {
		return '';
	}
	const prefix = `${rootKey}/`;
	if (normalized.startsWith(prefix)) {
		return normalized.slice(prefix.length);
	}
	return normalized;
}

/** 工作区索引文件键（根键 + 相对键），供跨层去重/缓存统一使用 */
export function workspaceIndexFileKey(rootAbs: string, target: string): string {
	return `${normalizeWorkspaceRootKey(rootAbs)}\u0000${toWorkspaceRelativeKey(rootAbs, target)}`;
}

/** 列取工作区文件相对路径（委托索引单例，统一遍历选项，避免各消费方各扫全树） */
export function listWorkspaceIndexFiles(rootAbs: string): Promise<string[]> {
	return getWorkspaceFileIndex().list(rootAbs, {
		includeDotDirs: false,
		ignoreDirs: [...IGNORED_DIR_NAMES],
		maxFiles: WORKSPACE_SEARCH_MAX_FILES,
		followLinks: 'never',
		detail: 'minimal',
		order: 'path',
	});
}

/** 工作区索引状态（ready=已构建完成；building=构建中） */
export function getWorkspaceIndexStatus(rootAbs: string): 'ready' | 'building' {
	return getWorkspaceFileIndex().status(rootAbs);
}

/** 倒排候选索引每根缓存上限（LRU 淘汰，约束多根场景内存） */
const MAX_CACHED_SEARCH_INDEX_ROOTS = 8;

/** 根键 → 倒排候选索引（按最近使用排序，越靠后越新） */
const searchIndexCache = new Map<string, WorkspaceSearchIndex>();

/** 取根对应的倒排索引并刷新 LRU 位置 */
function acquireSearchIndex(rootAbs: string): WorkspaceSearchIndex {
	const key = normalizeWorkspaceRootKey(rootAbs);
	const existing = searchIndexCache.get(key);
	if (existing) {
		searchIndexCache.delete(key);
		searchIndexCache.set(key, existing);
		return existing;
	}
	const created = createWorkspaceSearchIndex();
	searchIndexCache.set(key, created);
	while (searchIndexCache.size > MAX_CACHED_SEARCH_INDEX_ROOTS) {
		const oldest = searchIndexCache.keys().next().value;
		if (oldest === undefined) {
			break;
		}
		searchIndexCache.delete(oldest);
	}
	return created;
}

/**
 * 文件名/路径搜索候选收窄：与最新索引清单增量同步后返回候选路径（保持清单原顺序）。
 * 返回 null 表示索引不可用/查询无法收窄，调用方回退全量扫描。
 */
export function narrowWorkspaceFileSearchCandidates(
	rootAbs: string,
	files: readonly string[],
	query: PreparedQuery,
): string[] | null {
	try {
		const index = acquireSearchIndex(rootAbs);
		index.sync(files);
		const candidates = index.narrow(query);
		if (candidates === null) {
			return null;
		}
		// 以集合回填清单顺序，保证候选集相对顺序与全量扫描一致（排序/截断语义不变）
		const candidateSet = new Set(candidates);
		return files.filter((file) => candidateSet.has(file));
	} catch {
		return null;
	}
}

/** 失效倒排候选索引（删除单根或清空全部；写/删文件后可选调用，搜索时亦会自行差量同步） */
export function invalidateWorkspaceFileSearchIndex(rootAbs?: string): void {
	if (rootAbs === undefined) {
		searchIndexCache.clear();
		return;
	}
	searchIndexCache.delete(normalizeWorkspaceRootKey(rootAbs));
}
