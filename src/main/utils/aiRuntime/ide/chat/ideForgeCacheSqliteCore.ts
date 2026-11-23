/**
 * forge 缓存 SQLite 纯写入核心（无 Electron 依赖）。
 *
 * 主进程缓存核心与 diff worker 共用同一套 schema / 行写入语句：
 * - worker 只做 INSERT OR REPLACE（表由主进程先建好），失败由调用方回退主进程写；
 * - 仓库键归一与默认实例 host 解析同样纯函数化，保证两侧键一致。
 */
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';

// info 类型-only 引用（运行时零加载）：原生绑定按 Electron ABI 编译，
// 系统 Node 的 jest 下静态加载会 NODE_MODULE_VERSION 失配，故实际 require 延迟到函数内。
import type BetterSqlite3 from 'better-sqlite3';

/** 本模块的 CJS require（原生模块惰性加载用） */
const sqliteRequire = createRequire(__filename);

/** better-sqlite3 数据库实例类型 */
export type ForgeSqliteDatabase = BetterSqlite3.Database;

/** 凭据类别（默认实例 host 解析用） */
export type ForgeCredentialKind = 'github' | 'gitlab';

/** 当前 schema 建表语句（新库直接建；旧库重建后同样使用） */
export const FORGE_CACHE_SCHEMA_SQL = `
	CREATE TABLE IF NOT EXISTS forge_view_cache (
		auth_key        TEXT    NOT NULL,
		repo             TEXT    NOT NULL,
		kind             TEXT    NOT NULL CHECK (kind IN ('issue','pr','pr-diff','mr-diff')),
		number           INTEGER NOT NULL,
		include_comments INTEGER NOT NULL,
		fetched_at       INTEGER NOT NULL,
		payload          TEXT    NOT NULL,
		rendered         TEXT    NOT NULL,
		source_url       TEXT,
		PRIMARY KEY (auth_key, repo, kind, number, include_comments)
	);
	CREATE TABLE IF NOT EXISTS forge_view_cache_generation (
		auth_key        TEXT    NOT NULL,
		repo             TEXT    NOT NULL,
		kind             TEXT    NOT NULL CHECK (kind IN ('pr-diff')),
		number           INTEGER NOT NULL,
		fetched_at       INTEGER NOT NULL,
		retained_at      INTEGER NOT NULL,
		payload          TEXT    NOT NULL,
		rendered         TEXT    NOT NULL,
		source_url       TEXT,
		PRIMARY KEY (auth_key, repo, kind, number, fetched_at)
	);
	CREATE INDEX IF NOT EXISTS idx_forge_view_cache_fetched ON forge_view_cache(fetched_at);
	CREATE INDEX IF NOT EXISTS idx_forge_view_cache_generation_retained ON forge_view_cache_generation(retained_at);
`;

/** 缓存行写入输入（与主进程 putCachedRow 同形） */
export interface ForgeCacheRowWriteInput {
	/** 凭据指纹键 */
	authKey: string;
	/** 仓库引用 */
	repo: string;
	/** 行类别 */
	kind: string;
	/** issue/PR 编号或 MR iid */
	number: number;
	/** 行是否含评论 */
	includeComments: boolean;
	/** 抓取时刻 */
	fetchedAt: number;
	/** 已序列化负载 */
	payloadJson: string;
	/** 渲染正文 */
	rendered: string;
	/** 行来源页面地址 */
	sourceUrl?: string;
}

/**
 * host 字面量归一（补 scheme、取 host、小写）。
 * @param value 原始候选（域名或 URL）
 * @returns 归一 host；无法解析返回 undefined
 */
export function normalizeHostLike(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	if (!trimmed) return undefined;
	try {
		return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).host.toLowerCase();
	} catch {
		return undefined;
	}
}

/**
 * 该 forge 的默认实例 host（仓库键不含 host 时使用）。
 * @param forge 凭据类别
 * @param env 环境变量表
 * @returns 默认 host
 */
export function defaultForgeHost(forge: ForgeCredentialKind, env: Record<string, string | undefined>): string {
	if (forge === 'github') return normalizeHostLike(env.GH_HOST) || 'github.com';
	return normalizeHostLike(env.GITLAB_HOST) || 'gitlab.com';
}

/**
 * 行仓库键规范化：默认实例前缀剥离 + 小写（github.com/owner/repo 与 owner/repo
 * 共享一行）；非默认实例的 host 前缀保留，避免跨实例串行。
 * @param repo 原始仓库引用
 * @returns 规范化键
 */
export function normalizeForgeRepoKey(repo: string): string {
	const lowered = repo.trim().toLowerCase();
	const first = lowered.split('/')[0] ?? '';
	if (!first.includes('.')) return lowered;
	const isDefaultInstance =
		first === defaultForgeHost('github', process.env) || first === defaultForgeHost('gitlab', process.env);
	return isDefaultInstance ? lowered.slice(first.length + 1) : lowered;
}

/**
 * 惰性加载 better-sqlite3 原生绑定（打不开即上抛，由调用方降级）。
 * @returns 构造器
 */
export function loadForgeSqlite3(): typeof BetterSqlite3 {
	const mod = sqliteRequire('better-sqlite3') as { default?: typeof BetterSqlite3 } & typeof BetterSqlite3;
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

/**
 * 打开用于 worker 写回的库连接（表缺失时补建；失败返回 null）。
 * @param dbPath 库文件路径
 * @returns 库实例；不可用 null
 */
export function openForgeSqliteForWrite(dbPath: string): ForgeSqliteDatabase | null {
	try {
		ensureParentDir(dbPath);
		const db = new (loadForgeSqlite3())(dbPath);
		db.exec('PRAGMA busy_timeout = 5000;');
		db.exec('PRAGMA journal_mode = WAL;');
		db.exec(FORGE_CACHE_SCHEMA_SQL);
		return db;
	} catch {
		// info 原生模块缺失/文件锁等 → 由调用方回退主进程写
		return null;
	}
}

/**
 * 写入实时缓存行（INSERT OR REPLACE；失败返回 false）。
 * @param db 库实例
 * @param input 行输入
 * @returns 是否写入成功
 */
export function writeForgeViewRow(db: ForgeSqliteDatabase, input: ForgeCacheRowWriteInput): boolean {
	try {
		db.prepare(
			'INSERT OR REPLACE INTO forge_view_cache (auth_key, repo, kind, number, include_comments, fetched_at, payload, rendered, source_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
		).run(
			input.authKey,
			normalizeForgeRepoKey(input.repo),
			input.kind,
			input.number,
			input.includeComments ? 1 : 0,
			input.fetchedAt,
			input.payloadJson,
			input.rendered,
			input.sourceUrl ?? null,
		);
		return true;
	} catch {
		return false;
	}
}

/**
 * 一次性完成“打开库 + 写行 + 关库”（worker 线程专用，短生命周期）。
 * @param dbPath 库文件路径
 * @param input 行输入
 * @returns 是否写入成功
 */
export function persistForgeViewRowAtPath(dbPath: string, input: ForgeCacheRowWriteInput): boolean {
	const db = openForgeSqliteForWrite(dbPath);
	if (!db) return false;
	try {
		return writeForgeViewRow(db, input);
	} finally {
		try {
			db.close();
		} catch {
			// info 关闭失败忽略
		}
	}
}
