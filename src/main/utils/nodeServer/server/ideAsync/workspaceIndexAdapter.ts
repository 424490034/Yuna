/**
 * workspaceIndexAdapter — 工作区文件索引键适配层。
 *
 * 统一「索引根键 + 相对路径键」的归一规则，调用方不再各自处理正/反斜杠与尾斜杠；
 * 索引数据仍由工作区文件索引单例持有，本层只做键归一与查询委托，避免多套键并行。
 */

import { getWorkspaceFileIndex } from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';
import { IGNORED_DIR_NAMES } from './workspaceGuardCore';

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
