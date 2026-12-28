/**
 * localStore — IDE 偏好读写（主进程 electron-store 为唯一真源）。
 *
 * 渲染层维护内存缓存以保持同步读取 API；启动时经 /ide/preferences/rpc 水合，
 * 写入按 key 防抖回写主进程，并通过广播在多窗口间同步。
 */
import {
	fetchPreferencesSnapshot,
	hasPreferencesBackend,
	pushPreferences,
	removePreferences,
} from './preferencesClient';
import { readLegacyPreferenceValues, removeLegacyPreferenceKeys } from './localStoreMigration';
import { dispatchPreferenceChange, subscribePreferenceChanges } from './preferenceChangeSync';

/** 回写防抖时长（ms） */
const WRITE_DEBOUNCE_MS = 300;

/** 失败重试间隔（ms） */
const WRITE_RETRY_MS = 2000;

/** 内存缓存 */
const cache = new Map<string, unknown>();

/** 是否已完成水合 */
let hydrated = false;

/** 水合进行中的 Promise（并发调用复用） */
let hydrationPromise: Promise<void> | null = null;

/** 待回写值 */
let pendingValues = new Map<string, unknown>();

/** 待删除键 */
let pendingRemoves = new Set<string>();

/** 回写定时器 */
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** 将待写变更合并回队列（回写失败重试用） */
function requeueFailedChanges(
	failedValues: Map<string, unknown>,
	failedRemoves: Set<string>,
): void {
	for (const [key, value] of failedValues) {
		if (!pendingRemoves.has(key)) {
			pendingValues.set(key, value);
		}
	}
	for (const key of failedRemoves) {
		if (!pendingValues.has(key)) {
			pendingRemoves.add(key);
		}
	}
}

/** 立即回写待处理变更（keepalive 用于页面卸载） */
export async function flushLocalStore(keepalive = false): Promise<void> {
	if (flushTimer !== null) {
		clearTimeout(flushTimer);
		flushTimer = null;
	}
	if (!hasPreferencesBackend()) {
		pendingValues = new Map();
		pendingRemoves = new Set();
		return;
	}
	const values = pendingValues;
	const removes = pendingRemoves;
	if (values.size === 0 && removes.size === 0) {
		return;
	}
	pendingValues = new Map();
	pendingRemoves = new Set();
	try {
		if (values.size > 0) {
			await pushPreferences(Object.fromEntries(values), keepalive);
		}
		if (removes.size > 0) {
			await removePreferences([...removes], keepalive);
		}
	} catch {
		requeueFailedChanges(values, removes);
		if (!keepalive) {
			scheduleFlush(WRITE_RETRY_MS);
		}
	}
}

/** 安排一次防抖回写 */
function scheduleFlush(delay = WRITE_DEBOUNCE_MS): void {
	if (flushTimer !== null) {
		clearTimeout(flushTimer);
	}
	flushTimer = setTimeout(() => {
		flushTimer = null;
		void flushLocalStore();
	}, delay);
}

/** 水合期间合并本地未回写变更（首帧用户操作优先于旧快照） */
function mergePendingInto(merged: Record<string, unknown>): void {
	for (const [key, value] of pendingValues) {
		merged[key] = value;
	}
	for (const key of pendingRemoves) {
		delete merged[key];
	}
}

/** 迁移历史 localStorage 缺失键到主进程 */
async function migrateLegacyPreferences(
	legacy: Record<string, unknown>,
	remote: Record<string, unknown> | null,
): Promise<boolean> {
	const migrationValues: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(legacy)) {
		if (!remote || !Object.prototype.hasOwnProperty.call(remote, key)) {
			migrationValues[key] = value;
		}
	}
	if (Object.keys(migrationValues).length === 0 || !hasPreferencesBackend()) {
		return false;
	}
	try {
		await pushPreferences(migrationValues);
		return true;
	} catch {
		return false;
	}
}

/**
 * 启动水合：拉取主进程快照 + 迁移历史 localStorage + 订阅跨窗口广播。
 * 非 Electron 环境退化为纯内存缓存（浏览器 mock 模式）。
 */
export function hydrateLocalStore(): Promise<void> {
	if (hydrated) {
		return Promise.resolve();
	}
	if (hydrationPromise) {
		return hydrationPromise;
	}
	hydrationPromise = (async () => {
		const legacy = readLegacyPreferenceValues();
		let remote: Record<string, unknown> | null = null;
		if (hasPreferencesBackend()) {
			try {
				remote = await fetchPreferencesSnapshot();
			} catch {
				remote = null;
			}
		}
		const migrationOk = await migrateLegacyPreferences(legacy, remote);
		const merged: Record<string, unknown> = { ...legacy, ...(remote ?? {}) };
		mergePendingInto(merged);
		cache.clear();
		for (const [key, value] of Object.entries(merged)) {
			cache.set(key, value);
		}
		// info 仅迁移成功或远端已有该键时删除历史键，失败保留待下次重试
		const removable: string[] = [];
		for (const key of Object.keys(legacy)) {
			if (migrationOk || (remote !== null && Object.prototype.hasOwnProperty.call(remote, key))) {
				removable.push(key);
			}
		}
		removeLegacyPreferenceKeys(removable);
		subscribePreferenceChanges(cache);
		hydrated = true;
		// info 异步水合完成后广播已装入的偏好，订阅中的 hook 自动从启动默认值切到真实值
		for (const [key, value] of Object.entries(merged)) {
			dispatchPreferenceChange(key, value);
		}
	})().finally(() => {
		hydrationPromise = null;
	});
	return hydrationPromise;
}

/** 偏好存储是否已完成首次水合 */
export function isLocalStoreHydrated(): boolean {
	return hydrated;
}

/** 本地存储读取（未写入时返回默认值） */
export function readLocal<T = string>(key: string, defaultValue?: T): T | undefined {
	if (cache.has(key)) {
		return cache.get(key) as T;
	}
	return defaultValue;
}

/** 本地存储写入（更新内存缓存并防抖回写主进程） */
export function writeLocal<T>(key: string, value: T): void {
	if (value === undefined) {
		removeLocal(key);
		return;
	}
	cache.set(key, value);
	pendingRemoves.delete(key);
	pendingValues.set(key, value);
	dispatchPreferenceChange(key, value);
	scheduleFlush();
}

/** 本地存储删除（更新内存缓存并防抖回写主进程） */
export function removeLocal(key: string): void {
	cache.delete(key);
	pendingValues.delete(key);
	pendingRemoves.add(key);
	dispatchPreferenceChange(key, undefined);
	scheduleFlush();
}

/** 重置内存状态（测试用） */
export function resetLocalStoreForTests(): void {
	cache.clear();
	hydrated = false;
	hydrationPromise = null;
	pendingValues = new Map();
	pendingRemoves = new Set();
	if (flushTimer !== null) {
		clearTimeout(flushTimer);
		flushTimer = null;
	}
}

// info 页面隐藏/卸载前尽量把待写变更送达主进程（keepalive 请求在文档销毁后仍可完成）
if (typeof window !== 'undefined') {
	window.addEventListener('pagehide', () => {
		void flushLocalStore(true);
	});
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			void flushLocalStore(true);
		}
	});
}
