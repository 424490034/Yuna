/**
 * explorerFindHistory — 资源管理器查找历史（localStore 持久化 + 纯逻辑规整）：
 * 最多保留 10 条、去重、最新在前。
 */

import { readLocal, writeLocal } from '../utils/localStore';

/** localStore 持久化键 */
export const FIND_HISTORY_LS_KEY = 'yuna.explorer.findHistory';

/** 历史条数上限 */
export const FIND_HISTORY_MAX = 10;

/**
 * 规整历史值：过滤非字符串/空串、trim、去重并截断到上限。
 * @param raw 持久化原值
 */
export function normalizeFindHistory(raw: unknown): string[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const result: string[] = [];
	const seen = new Set<string>();
	for (const item of raw) {
		if (typeof item !== 'string') {
			continue;
		}
		const value = item.trim();
		if (!value || seen.has(value)) {
			continue;
		}
		seen.add(value);
		result.push(value);
		if (result.length >= FIND_HISTORY_MAX) {
			break;
		}
	}
	return result;
}

/**
 * 将新搜索词合并到历史列表头部（去重后截断）。
 * @param prev 现有历史
 * @param query 新搜索词
 */
export function pushFindHistory(prev: readonly string[], query: string): string[] {
	const value = query.trim();
	if (!value) {
		return normalizeFindHistory(prev);
	}
	return [value, ...prev.filter((item) => item !== value)].slice(0, FIND_HISTORY_MAX);
}

/** 读取查找历史（非法值规整为空数组） */
export function readFindHistory(): string[] {
	return normalizeFindHistory(readLocal<unknown>(FIND_HISTORY_LS_KEY));
}

/**
 * 记录一次查找搜索词并写回持久化。
 * @param query 搜索词
 * @returns 更新后的历史列表
 */
export function recordFindHistory(query: string): string[] {
	const next = pushFindHistory(readFindHistory(), query);
	writeLocal(FIND_HISTORY_LS_KEY, next);
	return next;
}
