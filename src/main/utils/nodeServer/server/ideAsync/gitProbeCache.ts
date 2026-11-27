/**
 * git 仓库探测缓存：TTL 内复用 rev-parse 探测结果，
 * 写命令完成后主动失效（状态已变化，下次读取必须重新探测）。
 */

import path from 'node:path';

/** 探测缓存 TTL（毫秒）：避免每次面板刷新都起 rev-parse 子进程 */
export const GIT_PROBE_CACHE_TTL_MS = 5000;

/** 缓存条目 */
interface CachedProbe<T> {
	/** 过期时间戳（毫秒） */
	expiresAt: number;
	/** 探测结果 */
	result: T;
}

/** 缓存表（键为规范化仓库根路径） */
const probeCache = new Map<string, CachedProbe<unknown>>();

/** 规范化缓存键（绝对路径 + 小写，跨平台一致） */
function cacheKey(root: string): string {
	return path.resolve(root).toLowerCase();
}

/**
 * 读取未过期的探测结果。
 * @param root 探测根路径
 * @param now 当前时间（便于测试注入）
 * @returns 未过期结果；缺失或过期返回 null
 */
export function readGitProbeCache<T>(root: string, now = Date.now()): T | null {
	const cached = probeCache.get(cacheKey(root));
	if (!cached || cached.expiresAt <= now) {
		return null;
	}
	return cached.result as T;
}

/**
 * 写入探测结果。
 * @param root 探测根路径
 * @param result 探测结果
 * @param now 当前时间（便于测试注入）
 */
export function writeGitProbeCache<T>(root: string, result: T, now = Date.now()): void {
	probeCache.set(cacheKey(root), { expiresAt: now + GIT_PROBE_CACHE_TTL_MS, result });
}

/**
 * 失效探测缓存：清除目标根及其下所有工作区根的缓存。
 * 写命令通常在仓库顶层执行，而探测可能以仓库内子目录为根，故按目录前缀一并失效。
 * @param root 发生状态变化的根路径
 */
export function invalidateGitProbeCache(root: string): void {
	const target = cacheKey(root);
	const prefix = `${target}${path.sep}`;
	for (const key of probeCache.keys()) {
		if (key === target || key.startsWith(prefix)) {
			probeCache.delete(key);
		}
	}
}

/** 清空全部探测缓存（测试用） */
export function clearGitProbeCache(): void {
	probeCache.clear();
}
