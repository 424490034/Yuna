/**
 * treeStateKeys — 展开键集合的合法性、容量与活动次序计算：
 * 过滤/去重/截断，以及按「最久未活动」淘汰所需的键时间表工具。
 */

import { EXPANDED_KEY_SEPARATOR } from './flattenRows';

/** 单个工作区最多保留的展开键数量（容量保护） */
export const MAX_TREE_STATE_KEYS = 2000;

/** 单个展开键长度上限（异常超长键直接丢弃） */
const MAX_KEY_LENGTH = 4096;

/** 展开键合法性校验（非空、长度受限、含 rootKey 与 rel 之间的分隔冒号） */
export function isPersistedExpandedKey(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > MAX_KEY_LENGTH) {
		return false;
	}
	// rel 可为空（根键形如 "rootKey:"），rootKey 不可为空
	return value.indexOf(EXPANDED_KEY_SEPARATOR) > 0;
}

/** 过滤非法/重复展开键（保持首次出现顺序，不截断） */
export function filterExpandedKeys(values: readonly unknown[]): string[] {
	/** 已收集键（去重） */
	const seen = new Set<string>();
	/** 过滤结果 */
	const out: string[] = [];
	for (const value of values) {
		if (!isPersistedExpandedKey(value) || seen.has(value)) {
			continue;
		}
		seen.add(value);
		out.push(value);
	}
	return out;
}

/** 截断展开键列表（保留末尾=最近写入的最多 2000 个，限制单工作区持久化体积） */
export function truncateExpandedKeys(keys: readonly string[]): string[] {
	return keys.length > MAX_TREE_STATE_KEYS ? keys.slice(keys.length - MAX_TREE_STATE_KEYS) : keys.slice();
}

/** 过滤非法/重复展开键并按容量截断（读取与写入共用；超限时同样保留最近写入的末尾项） */
export function normalizeExpandedKeys(values: readonly unknown[]): string[] {
	return truncateExpandedKeys(filterExpandedKeys(values));
}

/** 依据展开顺序推导活动时间（末尾=最近活动，逐键间隔 1 毫秒） */
export function seedTouchedAt(keys: readonly string[], base: number): Map<string, number> {
	/** 键 → 活动时间 */
	const map = new Map<string, number>();
	keys.forEach((key, index) => map.set(key, base - (keys.length - 1 - index)));
	return map;
}

/** 解析载荷中的活动时间表（仅保留合法键与有限数值） */
export function parseTouchedAt(value: unknown, keySet: ReadonlySet<string>): Map<string, number> {
	/** 键 → 活动时间 */
	const map = new Map<string, number>();
	if (!value || typeof value !== 'object') {
		return map;
	}
	for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
		if (keySet.has(key) && typeof raw === 'number' && Number.isFinite(raw)) {
			map.set(key, raw);
		}
	}
	return map;
}

/** 按最久未活动淘汰（超容量时保留活动时间最新的 MAX 个，输出按活动时间升序） */
export function evictLeastRecentlyActive(keys: readonly string[], touched: ReadonlyMap<string, number>): string[] {
	if (keys.length <= MAX_TREE_STATE_KEYS) {
		return keys.slice();
	}
	// 按活动时间升序（相同时间保持原顺序），尾部为最近活动
	const ordered = keys.slice().sort((a, b) => (touched.get(a) ?? 0) - (touched.get(b) ?? 0));
	return ordered.slice(ordered.length - MAX_TREE_STATE_KEYS);
}
