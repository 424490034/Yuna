/**
 * forge 缓存核心：issue/pr/mr 渲染结果的跨会话 SQLite 缓存（better-sqlite3）。
 *
 * 语义（getOrFetchView）：
 * - 软 TTL 内直读缓存（fresh）；
 * - issue/pr 超软 TTL 同步刷新（refreshed），刷新失败降级缓存行（stale）；
 * - pr-diff/mr-diff 超软 TTL 返回缓存行（stale）并后台去重刷新；
 * - 超硬 TTL 视为 miss（惰性清扫落盘过期行）。
 * 代次（generation）表供 pr://?at= 钉住：插入不覆盖，读取按 retained_at 计硬 TTL。
 * 打开/读写失败一律降级为无缓存（disabled），绝不阻断 CLI 实时调用。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { app } from 'electron';

// info 类型-only 引用（运行时零加载）：原生绑定按 Electron ABI 编译，
// 在系统 Node 的 jest 下静态加载会 NODE_MODULE_VERSION 失配，
// 故实际 require 延迟到 openDb 内 try/catch（打不开即降级无缓存）。
import type BetterSqlite3 from 'better-sqlite3';

/** better-sqlite3 数据库实例类型 */
type ForgeSqliteDatabase = BetterSqlite3.Database;

/** 缓存行类别：issue 视图 / PR 视图 / PR diff / MR diff */
export type ForgeCacheKind = 'issue' | 'pr' | 'pr-diff' | 'mr-diff';

/** 缓存命中状态：miss=未命中 / fresh=软内直读 / refreshed=同步刷新 / stale=降级缓存 / disabled=缓存关闭 */
export type ForgeCacheStatus = 'miss' | 'fresh' | 'refreshed' | 'stale' | 'disabled';

/** 缓存查询选项（repo 为 forge 仓库/项目引用） */
export interface ForgeCacheLookupOptions<T> {
	/** 仓库引用（github: owner/repo；gitlab: host/group/project） */
	repo: string;
	/** 行类别 */
	kind: ForgeCacheKind;
	/** issue/PR 编号或 MR iid */
	number: number;
	/** 行是否含评论（视图行区分键） */
	includeComments: boolean;
	/** 实时抓取器（miss/刷新时调用） */
	fetchFresh: () => Promise<ForgeCacheFreshResult<T>>;
	/** 测试注入：覆盖当前时间 */
	now?: number;
}

/** 实时抓取结果 */
export interface ForgeCacheFreshResult<T> {
	/** 渲染正文（缓存直接复用） */
	rendered: string;
	/** 结构化负载（diff 文件清单等） */
	payload: T;
}

/** 缓存查询结果 */
export interface ForgeCacheLookupResult<T> extends ForgeCacheFreshResult<T> {
	/** 命中状态 */
	status: ForgeCacheStatus;
	/** 数据抓取时刻（毫秒时间戳） */
	fetchedAt: number;
}

/** 代次写入输入（pr://?at= 钉住快照） */
export interface ForgeRetainGenerationInput {
	/** 仓库引用 */
	repo: string;
	/** 行类别（当前仅 pr-diff） */
	kind: ForgeCacheKind;
	/** PR 编号 */
	number: number;
	/** 渲染正文 */
	rendered: string;
	/** 结构化负载 */
	payload: unknown;
	/** 抓取时刻（缺省 Date.now()） */
	fetchedAt?: number;
}

/** handler 可注入的缓存门面 */
export interface ForgeCacheApi {
	/** 缓存感知查询 */
	getOrFetchView<T>(options: ForgeCacheLookupOptions<T>): Promise<ForgeCacheLookupResult<T>>;
	/** 钉住一代 diff 快照，返回代次 id */
	retainGeneration(input: ForgeRetainGenerationInput): number | null;
	/** 读取钉住的代次快照；过期/缺失返回 null */
	getRetainedGeneration<T>(
		repo: string,
		kind: ForgeCacheKind,
		number: number,
		fetchedAt: number,
	): (ForgeCacheLookupResult<T> & { retainedAt: number }) | null;
}

/** 软 TTL（毫秒）：窗口内直读缓存 */
const SOFT_TTL_MS = 300 * 1000;

/** 硬 TTL（毫秒）：超过即丢弃行 / 拒绝代次 */
const HARD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 过期清扫节流间隔（毫秒） */
const SWEEP_INTERVAL_MS = 60 * 1000;

/** 代次 id 毫秒冲突步进上限 */
const MAX_GENERATION_ID_STEPS = 1000;

/** 后台刷新去重键集合 */
const inflightRefreshes = new Set<string>();

/** 模块级连接与状态 */
let cachedDb: ForgeSqliteDatabase | null = null;
let openAttempted = false;
let invalidationEpoch = 0;
let lastSweepAt = 0;
let dbPathOverrideForTests: string | undefined;

/**
 * 测试用：重置连接/清扫/代次围栏状态并可指定临时库路径。
 * @param dbPath 临时库文件路径；undefined 恢复默认
 */
export function resetForgeCacheForTests(dbPath?: string): void {
	if (cachedDb) {
		try {
			cachedDb.close();
		} catch {
			// info 关闭失败非致命
		}
	}
	cachedDb = null;
	openAttempted = false;
	lastSweepAt = 0;
	invalidationEpoch += 1;
	inflightRefreshes.clear();
	dbPathOverrideForTests = dbPath;
}

/** 默认库路径：userData/forge-cache.sqlite */
function defaultDbPath(): string {
	return path.join(app.getPath('userData'), 'forge-cache.sqlite');
}

/**
 * 惰性加载 better-sqlite3 原生绑定（打不开即上抛，由 openDb 降级）。
 * @returns 构造器
 */
function loadBetterSqlite3(): typeof BetterSqlite3 {
	// eslint-disable-next-line @typescript-eslint/no-require-imports
	const mod = require('better-sqlite3') as { default?: typeof BetterSqlite3 } & typeof BetterSqlite3;
	// info CJS/ESM 互操作：default 导出与命名空间形态均兼容
	return mod.default ?? mod;
}

/** 确保父目录存在（私有权限；失败非致命） */
function ensureParentDir(filePath: string): void {
	try {
		fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
	} catch {
		// info 目录已存在或权限受限均不阻断
	}
}

/** 尽力收紧库文件权限（Windows 上忽略失败） */
function protectDbFiles(dbPath: string): void {
	for (const candidate of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
		try {
			fs.chmodSync(candidate, 0o600);
		} catch {
			// info ENOENT/平台不支持均忽略
		}
	}
}

/** 打开（或复用）进程级连接；失败返回 null 降级无缓存 */
function openDb(): ForgeSqliteDatabase | null {
	if (cachedDb) return cachedDb;
	if (openAttempted) return null;
	openAttempted = true;
	const dbPath = dbPathOverrideForTests ?? defaultDbPath();
	try {
		ensureParentDir(dbPath);
		const db = new (loadBetterSqlite3())(dbPath);
		db.exec('PRAGMA busy_timeout = 5000;');
		db.exec('PRAGMA journal_mode = WAL;');
		db.exec(`
			CREATE TABLE IF NOT EXISTS forge_view_cache (
				repo             TEXT    NOT NULL,
				kind             TEXT    NOT NULL CHECK (kind IN ('issue','pr','pr-diff','mr-diff')),
				number           INTEGER NOT NULL,
				include_comments INTEGER NOT NULL,
				fetched_at       INTEGER NOT NULL,
				payload          TEXT    NOT NULL,
				rendered         TEXT    NOT NULL,
				PRIMARY KEY (repo, kind, number, include_comments)
			);
			CREATE TABLE IF NOT EXISTS forge_view_cache_generation (
				repo        TEXT    NOT NULL,
				kind        TEXT    NOT NULL CHECK (kind IN ('pr-diff')),
				number      INTEGER NOT NULL,
				fetched_at  INTEGER NOT NULL,
				retained_at INTEGER NOT NULL,
				payload     TEXT    NOT NULL,
				rendered    TEXT    NOT NULL,
				PRIMARY KEY (repo, kind, number, fetched_at)
			);
			CREATE INDEX IF NOT EXISTS idx_forge_view_cache_fetched ON forge_view_cache(fetched_at);
			CREATE INDEX IF NOT EXISTS idx_forge_view_cache_generation_retained ON forge_view_cache_generation(retained_at);
		`);
		protectDbFiles(dbPath);
		cachedDb = db;
		return db;
	} catch {
		// info 库不可用（原生模块缺失/文件锁等）→ 降级无缓存
		return null;
	}
}

/**
 * 行仓库键规范化：github.com 前缀剥离 + 小写（owner/repo 与 github.com/owner/repo 共享一行）。
 * @param repo 原始仓库引用
 * @returns 规范化键
 */
export function normalizeForgeRepoKey(repo: string): string {
	const lowered = repo.trim().toLowerCase();
	return lowered.startsWith('github.com/') ? lowered.slice('github.com/'.length) : lowered;
}

/** 清扫落盘过期行（软硬 TTL 中的硬 TTL 为准） */
function sweepIfDue(): void {
	const now = Date.now();
	if (now - lastSweepAt < SWEEP_INTERVAL_MS) return;
	const db = openDb();
	if (!db) return;
	lastSweepAt = now;
	try {
		const cutoff = now - HARD_TTL_MS;
		db.prepare('DELETE FROM forge_view_cache WHERE fetched_at < ?').run(cutoff);
		db.prepare('DELETE FROM forge_view_cache_generation WHERE retained_at < ?').run(cutoff);
	} catch {
		// info 清扫失败不阻断读取
	}
}

/** 读缓存行；坏负载视为 miss */
function getCachedRow<T>(
	db: ForgeSqliteDatabase,
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	includeComments: boolean,
): { fetchedAt: number; payload: T; rendered: string } | null {
	const row = db
		.prepare('SELECT fetched_at, payload, rendered FROM forge_view_cache WHERE repo = ? AND kind = ? AND number = ? AND include_comments = ?')
		.get(normalizeForgeRepoKey(repo), kind, number, includeComments ? 1 : 0) as
		| { fetched_at: number; payload: string; rendered: string }
		| undefined;
	if (!row) return null;
	try {
		return { fetchedAt: row.fetched_at, payload: JSON.parse(row.payload) as T, rendered: row.rendered };
	} catch {
		return null;
	}
}

/** 写缓存行（INSERT OR REPLACE；围栏 epoch 防写回突变前响应） */
function putCachedRow(
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	includeComments: boolean,
	fetchedAt: number,
	payload: unknown,
	rendered: string,
): void {
	const db = openDb();
	if (!db) return;
	try {
		db.prepare(
			'INSERT OR REPLACE INTO forge_view_cache (repo, kind, number, include_comments, fetched_at, payload, rendered) VALUES (?, ?, ?, ?, ?, ?, ?)',
		).run(normalizeForgeRepoKey(repo), kind, number, includeComments ? 1 : 0, fetchedAt, JSON.stringify(payload), rendered);
		protectDbFiles(dbPathOverrideForTests ?? defaultDbPath());
	} catch {
		// info 写失败降级（下次读视为 miss）
	}
}

/** 拉取并写回；epoch 围栏防突变竞态 */
async function fetchAndStore<T>(
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	includeComments: boolean,
	fetchFresh: () => Promise<ForgeCacheFreshResult<T>>,
	status: 'miss' | 'refreshed',
	now: number,
): Promise<ForgeCacheLookupResult<T>> {
	const epoch = invalidationEpoch;
	const fresh = await fetchFresh();
	if (epoch === invalidationEpoch) putCachedRow(repo, kind, number, includeComments, now, fresh.payload, fresh.rendered);
	return { ...fresh, status, fetchedAt: now };
}

/** 后台刷新（同一行并发去重；错误只吞不抛） */
function scheduleBackgroundRefresh<T>(
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	includeComments: boolean,
	fetchFresh: () => Promise<ForgeCacheFreshResult<T>>,
): void {
	const key = `${normalizeForgeRepoKey(repo)}|${kind}|${number}|${includeComments ? 1 : 0}`;
	if (inflightRefreshes.has(key)) return;
	inflightRefreshes.add(key);
	queueMicrotask(() => {
		fetchAndStore(repo, kind, number, includeComments, fetchFresh, 'refreshed', Date.now()).catch(() => undefined).finally(() => {
			inflightRefreshes.delete(key);
		});
	});
}

/**
 * 缓存感知查询（软 TTL 直读 / diff 后台刷新 / 视图同步刷新 / 硬 TTL 丢弃）。
 * @param options 查询选项
 * @returns 查询结果（含命中状态与抓取时刻）
 */
export async function getOrFetchView<T>(options: ForgeCacheLookupOptions<T>): Promise<ForgeCacheLookupResult<T>> {
	const now = options.now ?? Date.now();
	const db = openDb();
	if (!db) {
		const fresh = await options.fetchFresh();
		return { ...fresh, status: 'disabled', fetchedAt: now };
	}
	sweepIfDue();
	const cached = getCachedRow<T>(db, options.repo, options.kind, options.number, options.includeComments);
	if (cached) {
		const age = now - cached.fetchedAt;
		if (age > HARD_TTL_MS) {
			invalidateForgeRow(options.repo, options.kind, options.number, options.includeComments);
		} else if (age <= SOFT_TTL_MS) {
			return { ...cached, status: 'fresh', fetchedAt: cached.fetchedAt };
		} else if (options.kind === 'pr-diff' || options.kind === 'mr-diff') {
			scheduleBackgroundRefresh(options.repo, options.kind, options.number, options.includeComments, options.fetchFresh);
			return { ...cached, status: 'stale', fetchedAt: cached.fetchedAt };
		} else {
			try {
				return await fetchAndStore(
					options.repo,
					options.kind,
					options.number,
					options.includeComments,
					options.fetchFresh,
					'refreshed',
					now,
				);
			} catch {
				return { ...cached, status: 'stale', fetchedAt: cached.fetchedAt };
			}
		}
	}
	return fetchAndStore(options.repo, options.kind, options.number, options.includeComments, options.fetchFresh, 'miss', now);
}

/** 删除单行（含代次围栏推进） */
function invalidateForgeRow(repo: string, kind: ForgeCacheKind, number: number, includeComments?: boolean): void {
	invalidationEpoch += 1;
	const db = openDb();
	if (!db) return;
	try {
		if (includeComments === undefined) {
			db.prepare('DELETE FROM forge_view_cache WHERE repo = ? AND kind = ? AND number = ?').run(normalizeForgeRepoKey(repo), kind, number);
		} else {
			db.prepare('DELETE FROM forge_view_cache WHERE repo = ? AND kind = ? AND number = ? AND include_comments = ?').run(
				normalizeForgeRepoKey(repo),
				kind,
				number,
				includeComments ? 1 : 0,
			);
		}
	} catch {
		// info 删除失败忽略
	}
}

/**
 * 按编号失效全部行（bash 写操作入口；仓库未知时按编号过度失效优于陈旧）。
 * @param number issue/PR 编号
 */
export function invalidateForgeCacheForNumber(number: number): void {
	invalidationEpoch += 1;
	const db = openDb();
	if (!db) return;
	try {
		db.prepare('DELETE FROM forge_view_cache WHERE number = ?').run(number);
	} catch {
		// info 删除失败忽略
	}
}

/**
 * 按仓库失效全部行（仓库未知 = 全表清空；写后过度失效优于陈旧）。
 * @param repo 仓库引用；undefined 清空全部
 */
export function invalidateForgeCacheForRepo(repo?: string): void {
	invalidationEpoch += 1;
	const db = openDb();
	if (!db) return;
	try {
		if (repo === undefined) {
			db.prepare('DELETE FROM forge_view_cache').run();
		} else {
			db.prepare('DELETE FROM forge_view_cache WHERE repo = ?').run(normalizeForgeRepoKey(repo));
		}
	} catch {
		// info 删除失败忽略
	}
}

/**
 * 失效仓库的 PR 元数据与 diff 行（git push 后入口；issue 行保留）。
 * @param repo 仓库引用
 */
export function invalidateForgePullRequestsForRepo(repo: string): void {
	invalidationEpoch += 1;
	const db = openDb();
	if (!db) return;
	try {
		db.prepare("DELETE FROM forge_view_cache WHERE repo = ? AND kind IN ('pr', 'pr-diff')").run(normalizeForgeRepoKey(repo));
	} catch {
		// info 删除失败忽略
	}
}

/** SQLite 约束冲突判定（代次 id 步进用） */
function isConstraintError(err: unknown): boolean {
	if (!(err instanceof Error)) return false;
	const code = (err as { code?: string }).code;
	return code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || code === 'SQLITE_CONSTRAINT' || err.message.includes('UNIQUE constraint failed');
}

/**
 * 钉住一代 diff 快照（插入不覆盖；同内容刷新保留时钟；同毫秒异内容步进 id）。
 * @param input 快照输入
 * @returns 代次 id；库不可用返回 null
 */
export function retainCachedGeneration(input: ForgeRetainGenerationInput): number | null {
	const db = openDb();
	if (!db) return null;
	const repo = normalizeForgeRepoKey(input.repo);
	const payloadJson = JSON.stringify(input.payload);
	let fetchedAt = input.fetchedAt ?? Date.now();
	const retainedAt = Date.now();
	try {
		for (let step = 0; step < MAX_GENERATION_ID_STEPS; step += 1) {
			const existing = db
				.prepare('SELECT payload, rendered FROM forge_view_cache_generation WHERE repo = ? AND kind = ? AND number = ? AND fetched_at = ?')
				.get(repo, input.kind, input.number, fetchedAt) as { payload: string; rendered: string } | undefined;
			if (existing) {
				if (existing.payload === payloadJson && existing.rendered === input.rendered) {
					db.prepare('UPDATE forge_view_cache_generation SET retained_at = ? WHERE repo = ? AND kind = ? AND number = ? AND fetched_at = ?').run(
						retainedAt,
						repo,
						input.kind,
						input.number,
						fetchedAt,
					);
					return fetchedAt;
				}
				fetchedAt += 1;
				continue;
			}
			try {
				db.prepare(
					'INSERT INTO forge_view_cache_generation (repo, kind, number, fetched_at, retained_at, payload, rendered) VALUES (?, ?, ?, ?, ?, ?, ?)',
				).run(repo, input.kind, input.number, fetchedAt, retainedAt, payloadJson, input.rendered);
				protectDbFiles(dbPathOverrideForTests ?? defaultDbPath());
				return fetchedAt;
			} catch (err) {
				if (!isConstraintError(err)) throw err;
				fetchedAt += 1;
			}
		}
		return null;
	} catch {
		return null;
	}
}

/**
 * 读取钉住代次（retained_at 计硬 TTL；过期删除并返回 null）。
 * @param repo 仓库引用
 * @param kind 行类别
 * @param number PR 编号
 * @param fetchedAt 代次 id
 * @returns 代次快照；不可用 null
 */
export function getRetainedGeneration<T>(
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	fetchedAt: number,
): (ForgeCacheLookupResult<T> & { retainedAt: number }) | null {
	sweepIfDue();
	const db = openDb();
	if (!db) return null;
	const normalized = normalizeForgeRepoKey(repo);
	const row = db
		.prepare('SELECT fetched_at, retained_at, payload, rendered FROM forge_view_cache_generation WHERE repo = ? AND kind = ? AND number = ? AND fetched_at = ?')
		.get(normalized, kind, number, fetchedAt) as
		| { fetched_at: number; retained_at: number; payload: string; rendered: string }
		| undefined;
	if (!row) return null;
	if (Date.now() - row.retained_at > HARD_TTL_MS) {
		try {
			db.prepare('DELETE FROM forge_view_cache_generation WHERE repo = ? AND kind = ? AND number = ? AND fetched_at = ?').run(
				normalized,
				kind,
				number,
				fetchedAt,
			);
		} catch {
			// info 删除失败忽略
		}
		return null;
	}
	try {
		return {
			rendered: row.rendered,
			payload: JSON.parse(row.payload) as T,
			status: 'fresh',
			fetchedAt: row.fetched_at,
			retainedAt: row.retained_at,
		};
	} catch {
		return null;
	}
}

/**
 * 新鲜度注记（协议 handler notes[] 用）。
 * @param status 命中状态
 * @param fetchedAtMs 抓取时刻
 * @param now 当前时刻（测试注入）
 * @returns 注记文案
 */
export function formatFreshnessNote(status: ForgeCacheStatus, fetchedAtMs: number, now: number = Date.now()): string {
	if (status === 'miss' || status === 'refreshed') return 'Fetched live';
	if (status === 'disabled') return 'Cache disabled; fetched live';
	const ageSec = Math.max(0, Math.round((now - fetchedAtMs) / 1000));
	const human =
		ageSec < 60
			? `${ageSec}s ago`
			: ageSec < 3600
				? `${Math.round(ageSec / 60)}m ago`
				: `${Math.round(ageSec / 3600)}h ago`;
	if (status === 'stale') return `WARNING: showing cached content from ${human}; live refresh failed or is still running`;
	return `Cached: ${human}`;
}

/** 默认门面单例（连接惰性；失败恒降级 disabled） */
export const defaultForgeCache: ForgeCacheApi = {
	getOrFetchView,
	retainGeneration: retainCachedGeneration,
	getRetainedGeneration,
};
