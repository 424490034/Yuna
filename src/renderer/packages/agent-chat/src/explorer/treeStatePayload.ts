/**
 * treeStatePayload — 展开态持久化载荷编解码：
 * 版本校验（失效即清理）、活动时间表维护（最久未活动淘汰）与序列化。
 */

import { readLocal, removeLocal, writeLocal } from '../utils/localStore';
import {
	evictLeastRecentlyActive,
	filterExpandedKeys,
	normalizeExpandedKeys,
	parseTouchedAt,
	seedTouchedAt,
} from './treeStateKeys';

/** 载荷版本号（结构变更时递增） */
export const TREE_STATE_VERSION = 2;

/** 兼容读取的上一版载荷版本（无活动时间表，按展开顺序推导活动次序） */
export const TREE_STATE_VERSION_PREVIOUS = 1;

/** 持久化载荷 */
export interface PersistedTreeState {
	/** 版本号 */
	version: number;
	/** 展开键列表（rootKey:rel 复合键，含文件嵌套折叠标记键；按活动时间升序） */
	expanded: string[];
	/** 最近写入时间戳（毫秒） */
	updatedAt: number;
	/** 每个展开键的最近活动时间（毫秒；无区分信息时省略） */
	touchedAt?: Record<string, number>;
}

/** 解析结果（current=当前版本，legacy=旧格式可兼容，stale-version=版本失效需清理） */
type ParsedTreePayload =
	| { status: 'current'; keys: string[]; touchedAt: Map<string, number>; updatedAt: number }
	| { status: 'legacy'; keys: string[]; updatedAt: number }
	| { status: 'stale-version' }
	| { status: 'invalid' };

/** 活动时间缓存（按存储键；写入时继承上次活动时间，跨会话由载荷补齐） */
const touchedAtCache = new Map<string, ReadonlyMap<string, number>>();

/** 有限数值或回退值 */
function finiteOr(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 解析原始载荷（区分当前版本/旧格式/版本失效/结构非法） */
function parseTreePayload(raw: unknown): ParsedTreePayload {
	if (typeof raw !== 'string' || raw.length === 0) {
		return { status: 'invalid' };
	}
	/** 反序列化结果 */
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { status: 'invalid' };
	}
	// 最早格式：无版本包裹的展开键数组
	if (Array.isArray(parsed)) {
		return { status: 'legacy', keys: normalizeExpandedKeys(parsed), updatedAt: 0 };
	}
	if (!parsed || typeof parsed !== 'object') {
		return { status: 'invalid' };
	}
	const record = parsed as Partial<PersistedTreeState>;
	if (typeof record.version !== 'number') {
		return { status: 'invalid' };
	}
	if (record.version === TREE_STATE_VERSION_PREVIOUS) {
		if (!Array.isArray(record.expanded)) {
			return { status: 'invalid' };
		}
		return { status: 'legacy', keys: normalizeExpandedKeys(record.expanded), updatedAt: finiteOr(record.updatedAt, 0) };
	}
	if (record.version !== TREE_STATE_VERSION) {
		return { status: 'stale-version' };
	}
	if (!Array.isArray(record.expanded)) {
		return { status: 'invalid' };
	}
	/** 当前版本展开键 */
	const keys = normalizeExpandedKeys(record.expanded);
	return {
		status: 'current',
		keys,
		touchedAt: parseTouchedAt(record.touchedAt, new Set(keys)),
		updatedAt: finiteOr(record.updatedAt, 0),
	};
}

/** 构建持久化载荷与保留键的活动时间表 */
function buildPersistedState(
	expanded: Iterable<string>,
	now: number,
	prior?: ReadonlyMap<string, number>,
): { raw: string; touchedAt: Map<string, number> } {
	/** 过滤后的候选键（保持输入顺序） */
	const keys = filterExpandedKeys(Array.from(expanded));
	/** 键 → 活动时间（已知时间保留，新键记为当前写入时间） */
	const touched = new Map<string, number>();
	keys.forEach((key) => touched.set(key, prior?.get(key) ?? now));
	/** 容量超限后保留的键 */
	const retained = evictLeastRecentlyActive(keys, touched);
	/** 保留键的活动时间表 */
	const retainedTouched = new Map<string, number>();
	/** 是否存在与本次写入时间不同的活动时间（无差异时不落盘，减少载荷体积） */
	let hasHistory = false;
	for (const key of retained) {
		const value = touched.get(key) ?? now;
		retainedTouched.set(key, value);
		hasHistory = hasHistory || value !== now;
	}
	/** 持久化载荷 */
	const payload: PersistedTreeState = { version: TREE_STATE_VERSION, expanded: retained, updatedAt: now };
	if (hasHistory) {
		payload.touchedAt = Object.fromEntries(retainedTouched);
	}
	return { raw: JSON.stringify(payload), touchedAt: retainedTouched };
}

/** 由已解析载荷生成活动时间表（旧格式按展开顺序推导） */
function touchedAtOf(
	parsed: Exclude<ParsedTreePayload, { status: 'stale-version' | 'invalid' }>,
	base: number,
): Map<string, number> {
	/** 顺序基准活动时间 */
	const seeded = seedTouchedAt(parsed.keys, base);
	if (parsed.status === 'current') {
		for (const [key, value] of parsed.touchedAt) {
			seeded.set(key, value);
		}
	}
	return seeded;
}

/** 清理失效持久化数据（版本不符时读取即清理） */
function clearTreeStateByStorageKey(storageKey: string): void {
	touchedAtCache.delete(storageKey);
	try {
		removeLocal(storageKey);
	} catch {
		// 清理失败不阻断读取
	}
}

/** 读取写入前的活动时间表（内存缓存优先，其次按已落盘载荷推导） */
function loadTouchedAt(storageKey: string, now: number): ReadonlyMap<string, number> | undefined {
	/** 缓存命中 */
	const cached = touchedAtCache.get(storageKey);
	if (cached) {
		return cached;
	}
	/** 已落盘载荷 */
	let raw: unknown;
	try {
		raw = readLocal<unknown>(storageKey);
	} catch {
		return undefined;
	}
	const parsed = parseTreePayload(raw);
	if (parsed.status === 'stale-version') {
		clearTreeStateByStorageKey(storageKey);
		return undefined;
	}
	if (parsed.status === 'invalid') {
		return undefined;
	}
	/** 活动时间基准（旧格式无时间信息时用本次写入时间做顺序基准） */
	const base = parsed.updatedAt > 0 ? parsed.updatedAt : now;
	const seeded = touchedAtOf(parsed, base);
	touchedAtCache.set(storageKey, seeded);
	return seeded;
}

/** 解析持久化原始值（JSON 字符串 → 展开键数组；版本/结构非法返回空数组） */
export function parsePersistedTreeState(raw: unknown): string[] {
	const parsed = parseTreePayload(raw);
	return parsed.status === 'current' || parsed.status === 'legacy' ? parsed.keys : [];
}

/** 序列化展开键集合（版本化 JSON；写入前统一过滤、按活动时间淘汰与截断） */
export function serializeTreeState(
	expanded: Iterable<string>,
	now: number = Date.now(),
	priorTouchedAt?: ReadonlyMap<string, number>,
): string {
	return buildPersistedState(expanded, now, priorTouchedAt).raw;
}

/** 读取存储键对应的展开键集合（版本失效则清理后返回空集合） */
export function readTreeStateByStorageKey(storageKey: string): ReadonlySet<string> {
	if (!storageKey) {
		return new Set();
	}
	/** 原始载荷 */
	let raw: unknown;
	try {
		raw = readLocal<unknown>(storageKey);
	} catch {
		return new Set();
	}
	const parsed = parseTreePayload(raw);
	if (parsed.status === 'stale-version') {
		clearTreeStateByStorageKey(storageKey);
		return new Set();
	}
	if (parsed.status === 'invalid') {
		touchedAtCache.delete(storageKey);
		return new Set();
	}
	touchedAtCache.set(storageKey, touchedAtOf(parsed, parsed.updatedAt));
	return new Set(parsed.keys);
}

/** 写入存储键对应的展开键集合（空存储键跳过；序列化失败静默忽略） */
export function writeTreeStateByStorageKey(storageKey: string, expanded: Iterable<string>, now?: number): void {
	if (!storageKey) {
		return;
	}
	/** 写入时间戳 */
	const stamp = now ?? Date.now();
	try {
		/** 写入前活动时间表（继承上次活动，新键记为本次） */
		const prior = loadTouchedAt(storageKey, stamp);
		const { raw, touchedAt } = buildPersistedState(expanded, stamp, prior);
		writeLocal(storageKey, raw);
		touchedAtCache.set(storageKey, touchedAt);
	} catch {
		// 持久化为尽力而为：写入异常不影响树交互
	}
}
