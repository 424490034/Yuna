/**
 * treeStatePersistence — 资源管理器树展开/折叠状态的跨会话持久化：
 * 仅保存展开键（rootKey:rel 复合键）集合，按工作区隔离，读写前统一过滤与容量截断。
 * 工作区标识显式传入时直接使用；缺省时按路径形态的根键推导，无法推导则不持久化。
 */

import { readLocal, writeLocal } from '../utils/localStore';

/** 持久化键前缀（完整键 = 前缀 + 规范化工作区标识） */
export const TREE_STATE_LS_KEY_PREFIX = 'yuna.explorer.treeState.';

/** 载荷版本号（结构变更时递增，旧版本读取直接丢弃） */
export const TREE_STATE_VERSION = 1;

/** 单个工作区最多保留的展开键数量（容量保护） */
export const MAX_TREE_STATE_KEYS = 2000;

/** 单个展开键长度上限（异常超长键直接丢弃） */
const MAX_KEY_LENGTH = 4096;

/** 持久化载荷 */
export interface PersistedTreeState {
	/** 版本号 */
	version: number;
	/** 展开键列表（rootKey:rel 复合键，含文件嵌套折叠标记键） */
	expanded: string[];
	/** 最近写入时间戳（毫秒） */
	updatedAt: number;
}

/** 规范化工作区标识（反斜杠转正斜杠、去尾分隔、转小写；空值返回空串） */
export function normalizeTreeWorkspaceKey(key: string | null | undefined): string {
	return (key ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 根键是否为路径形态（含目录分隔符或盘符；常量根键如 main 不满足） */
function isPathLikeRootKey(key: string): boolean {
	return key.includes('/') || /^[a-z]:/.test(key);
}

/** 派生工作区持久化标识：显式键优先；否则用路径形态的根键拼接；均无返回空串（不持久化） */
export function deriveTreeWorkspaceKey(
	persistKey: string | null | undefined,
	roots: readonly { rootKey: string }[],
): string {
	const explicit = normalizeTreeWorkspaceKey(persistKey);
	if (explicit) {
		return explicit;
	}
	// 主根键固定为常量（不随工作区变化），仅路径形态的参考根键能区分工作区
	const pathKeys = roots
		.map((r) => normalizeTreeWorkspaceKey(r.rootKey))
		.filter((k) => k.length > 0 && isPathLikeRootKey(k));
	return pathKeys.length > 0 ? pathKeys.join('|') : '';
}

/** 计算工作区对应的持久化键（空标识返回空串） */
export function treeStateStorageKey(workspaceKey: string): string {
	const normalized = normalizeTreeWorkspaceKey(workspaceKey);
	return normalized ? `${TREE_STATE_LS_KEY_PREFIX}${normalized}` : '';
}

/** 展开键合法性校验（非空、长度受限、含 rootKey 与 rel 之间的分隔冒号） */
export function isPersistedExpandedKey(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > MAX_KEY_LENGTH) {
		return false;
	}
	// rel 可为空（根键形如 "rootKey:"），rootKey 不可为空
	return value.indexOf(':') > 0;
}

/** 截断展开键列表（保留末尾=最近写入的最多 2000 个，限制单工作区持久化体积） */
export function truncateExpandedKeys(keys: readonly string[]): string[] {
	return keys.length > MAX_TREE_STATE_KEYS ? keys.slice(keys.length - MAX_TREE_STATE_KEYS) : keys.slice();
}

/** 过滤非法/重复展开键并按容量截断（读取与写入共用；超限时同样保留最近写入的末尾项） */
export function normalizeExpandedKeys(values: readonly unknown[]): string[] {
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
	return truncateExpandedKeys(out);
}

/** 解析持久化原始值（JSON 字符串 → 展开键数组；版本/结构非法返回空数组） */
export function parsePersistedTreeState(raw: unknown): string[] {
	if (typeof raw !== 'string' || raw.length === 0) {
		return [];
	}
	/** 反序列化结果 */
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return [];
	}
	if (!parsed || typeof parsed !== 'object') {
		return [];
	}
	const record = parsed as Partial<PersistedTreeState>;
	if (record.version !== TREE_STATE_VERSION || !Array.isArray(record.expanded)) {
		return [];
	}
	return normalizeExpandedKeys(record.expanded);
}

/** 序列化展开键集合（版本化 JSON；写入前统一过滤与截断） */
export function serializeTreeState(expanded: Iterable<string>, now: number = Date.now()): string {
	/** 持久化载荷 */
	const payload: PersistedTreeState = {
		version: TREE_STATE_VERSION,
		expanded: truncateExpandedKeys(normalizeExpandedKeys(Array.from(expanded))),
		updatedAt: now,
	};
	return JSON.stringify(payload);
}

/** 读取工作区展开键集合（无数据/损坏返回空集合） */
export function readPersistedTreeState(workspaceKey: string): ReadonlySet<string> {
	const storageKey = treeStateStorageKey(workspaceKey);
	if (!storageKey) {
		return new Set();
	}
	try {
		return new Set(parsePersistedTreeState(readLocal<unknown>(storageKey)));
	} catch {
		return new Set();
	}
}

/** 写入工作区展开键集合（空标识跳过；序列化失败静默忽略） */
export function writePersistedTreeState(workspaceKey: string, expanded: Iterable<string>, now?: number): void {
	const storageKey = treeStateStorageKey(workspaceKey);
	if (!storageKey) {
		return;
	}
	try {
		writeLocal(storageKey, serializeTreeState(expanded, now));
	} catch {
		// 持久化为尽力而为：写入异常不影响树交互
	}
}
