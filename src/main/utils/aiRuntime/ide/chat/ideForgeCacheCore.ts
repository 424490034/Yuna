/**
 * forge 缓存核心：issue/pr/mr 渲染结果的跨会话 SQLite 缓存（better-sqlite3）。
 *
 * 语义（getOrFetchView）：
 * - 软 TTL 内直读缓存（fresh）；
 * - issue/pr 超软 TTL 同步刷新（refreshed），刷新失败降级缓存行（stale）；
 * - pr-diff/mr-diff 超软 TTL 返回缓存行（stale）并后台去重刷新；
 * - 超硬 TTL 视为 miss（惰性清扫落盘过期行）。
 * 行身份 = auth_key × repo × kind × number × include_comments：
 * - auth_key 由 gh/glab 消费的令牌环境变量与配置文件指纹派生，缓存命中
 *   绝不跨越账号/令牌边界；派生不到凭据材料（null）则绕过持久缓存恒实时抓取；
 * - repo 键剥默认实例前缀（github.com / gitlab.com 或对应默认 host 配置）。
 * source_url 记录行来源页面地址；TTL 经 settings.forgeCache 注入，缺省用模块常量。
 * schema 版本写库旁 index.json，旧库版本不符即整表重建（缓存可再生）。
 * 代次（generation）表供 pr://?at= 钉住：插入不覆盖，读取按 retained_at 计硬 TTL。
 * 打开/读写失败一律降级为无缓存（disabled），绝不阻断 CLI 实时调用。
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { app } from 'electron';

import {
	FORGE_CACHE_SCHEMA_SQL,
	defaultForgeHost,
	loadForgeSqlite3,
	normalizeForgeRepoKey,
	type ForgeSqliteDatabase,
} from './ideForgeCacheSqliteCore';

// info 纯 SQLite 核心同时被 diff worker 使用；此处保留同名导出以维持既有调用面。
export { normalizeForgeRepoKey } from './ideForgeCacheSqliteCore';

/** 缓存行类别：issue 视图 / PR 视图 / PR diff / MR diff */
export type ForgeCacheKind = 'issue' | 'pr' | 'pr-diff' | 'mr-diff';

/** 缓存命中状态：miss=未命中 / fresh=软内直读 / refreshed=同步刷新 / stale=降级缓存 / disabled=缓存关闭 */
export type ForgeCacheStatus = 'miss' | 'fresh' | 'refreshed' | 'stale' | 'disabled';

/** 凭据类别（决定参与指纹的令牌环境变量与配置文件） */
export type ForgeCredentialKind = 'github' | 'gitlab';

/** TTL 设置段（settings.forgeCache 注入） */
export interface ForgeCacheTtlSettings {
	/** 软 TTL（秒）：窗口内直读缓存 */
	softTtlSec?: number;
	/** 硬 TTL（秒）：超过即丢弃行 / 拒绝代次 */
	hardTtlSec?: number;
	/** 缓存开关（false 恒实时抓取） */
	enabled?: boolean;
}

/** 外层 settings 形状（只消费 forgeCache 段，不强依赖宿主设置类型） */
export interface ForgeCacheSettings {
	/** forge 缓存设置段 */
	forgeCache?: ForgeCacheTtlSettings;
}

/** 解析后的 TTL（毫秒） */
export interface ForgeCacheTtl {
	/** 软 TTL 毫秒 */
	softMs: number;
	/** 硬 TTL 毫秒 */
	hardMs: number;
	/** 是否启用缓存 */
	enabled: boolean;
}

/** 实时抓取上下文（抓取器落库与单飞键需要） */
export interface ForgeCacheFetchContext {
	/** 是否允许落库（缓存关闭/库不可用时 false，抓取器不得写回） */
	enabled: boolean;
	/** 凭据指纹键；null 表示绕过持久缓存 */
	authKey: string | null;
	/** 缓存库路径；无可用路径时 null */
	dbPath: string | null;
	/** 仓库引用 */
	repo: string;
	/** 行类别 */
	kind: ForgeCacheKind;
	/** issue/PR 编号或 MR iid */
	number: number;
	/** 行是否含评论 */
	includeComments: boolean;
	/** 本次抓取的落库时刻（与结果 fetchedAt 一致） */
	now: number;
}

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
	/** 实时抓取器（miss/刷新时调用；上下文含落库所需键） */
	fetchFresh: (context: ForgeCacheFetchContext) => Promise<ForgeCacheFreshResult<T>>;
	/** 凭据指纹键；undefined 按仓库与行类别派生，null 绕过持久缓存 */
	authKey?: string | null;
	/** TTL 设置注入（缺省用模块常量） */
	settings?: ForgeCacheSettings;
	/** 测试注入：覆盖当前时间 */
	now?: number;
	/** 写回策略：cache=主进程写回（默认）；caller=抓取器自行落库（diff worker） */
	persist?: 'cache' | 'caller';
	/** 单飞去重键（同键并发抓取共享一次 fetch；缺省按行键去重） */
	dedupeKey?: string;
}

/** 实时抓取结果 */
export interface ForgeCacheFreshResult<T> {
	/** 渲染正文（缓存直接复用） */
	rendered: string;
	/** 结构化负载（diff 文件清单等） */
	payload: T;
	/** 行来源页面地址（issue/PR 详情页 URL） */
	sourceUrl?: string;
	/** 降级说明（如超大 diff 回退文件级摘要；仅实时抓取返回） */
	degraded?: string;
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
	/** 凭据指纹键；undefined 派生，null 拒绝写入 */
	authKey?: string | null;
	/** 行来源页面地址 */
	sourceUrl?: string;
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
		authKey?: string | null,
		settings?: ForgeCacheSettings,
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

/** 缓存库 schema 版本（结构变更时递增；旧库 index.json 版本不符即整表重建） */
export const FORGE_CACHE_SCHEMA_VERSION = 2;

/** 参与凭据指纹的令牌环境变量（与 CLI 实际读取的一致） */
const FORGE_TOKEN_ENV_VARS: Record<ForgeCredentialKind, readonly string[]> = {
	github: ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'],
	gitlab: ['GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN'],
};

/** 凭据指纹 memo 条目（env 签名或配置 mtime 变化即重算） */
interface ForgeAuthKeyMemoEntry {
	/** 令牌环境变量签名 */
	envSig: string;
	/** 配置文件路径 */
	configPath: string;
	/** 配置文件修改时刻（毫秒）；-1 表示不存在 */
	configMtimeMs: number;
	/** 派生结果；null 表示无凭据材料 */
	value: string | null;
}

/** 凭据派生注入（测试用） */
export interface ForgeAuthKeyDeps {
	/** 环境变量表（缺省 process.env） */
	env?: Record<string, string | undefined>;
	/** 凭据配置文件路径（缺省按 CLI 搜索顺序解析） */
	configPath?: string;
}

/** 凭据指纹 memo（按 forge|host|configPath 键控） */
const forgeAuthKeyMemo = new Map<string, ForgeAuthKeyMemoEntry>();

/** 后台刷新去重键集合 */
const inflightRefreshes = new Set<string>();

/** 前台抓取单飞去重表（同键并发共享一次 fetch） */
const inflightFetches = new Map<string, Promise<unknown>>();

/** 模块级连接与状态 */
let cachedDb: ForgeSqliteDatabase | null = null;
let openAttempted = false;
let invalidationEpoch = 0;
let lastSweepAt = 0;
let dbPathOverrideForTests: string | undefined;

/**
 * 测试用：重置连接/清扫/代次围栏/凭据指纹状态并可指定临时库路径。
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
	inflightFetches.clear();
	forgeAuthKeyMemo.clear();
	dbPathOverrideForTests = dbPath;
}

/** 测试用：清空凭据指纹 memo（环境变量变更后强制重算） */
export function resetForgeCacheAuthKeyForTests(): void {
	forgeAuthKeyMemo.clear();
}

/**
 * gh hosts.yml 路径（GH_CONFIG_DIR 优先，其次 XDG 与默认配置目录）。
 * @param env 环境变量表
 * @returns hosts.yml 路径
 */
export function resolveGhHostsPath(env: Record<string, string | undefined>): string {
	const override = env.GH_CONFIG_DIR;
	if (override) return path.join(override, 'hosts.yml');
	const xdg = env.XDG_CONFIG_HOME;
	if (xdg) return path.join(xdg, 'gh', 'hosts.yml');
	return path.join(os.homedir(), '.config', 'gh', 'hosts.yml');
}

/**
 * glab config.yml 路径（GLAB_CONFIG_DIR 优先，其次旧路径与 XDG/平台配置目录）。
 * @param env 环境变量表
 * @returns config.yml 路径
 */
export function resolveGlabConfigPath(env: Record<string, string | undefined>): string {
	const override = env.GLAB_CONFIG_DIR;
	if (override) return path.join(override, 'config.yml');
	const home = os.homedir();
	const candidates = [path.join(home, '.config', 'glab-cli', 'config.yml')];
	const xdg = env.XDG_CONFIG_HOME;
	if (xdg) {
		candidates.push(path.join(xdg, 'glab-cli', 'config.yml'));
	} else if (process.platform === 'darwin') {
		candidates.push(path.join(home, 'Library', 'Application Support', 'glab-cli', 'config.yml'));
	} else if (process.platform === 'win32') {
		const localAppData = env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
		candidates.push(path.join(localAppData, 'glab-cli', 'config.yml'));
	}
	for (const candidate of candidates) {
		try {
			if (fs.existsSync(candidate)) return candidate;
		} catch {
			// info 存在性探测失败继续候选
		}
	}
	return candidates[0] ?? path.join(home, '.config', 'glab-cli', 'config.yml');
}

/**
 * 派生缓存凭据指纹键（只落哈希，绝不落令牌与配置原文）。
 * 无任何凭据材料（无令牌环境变量且配置文件不可读）返回 null，调用方据此绕过持久缓存。
 * @param forge 凭据类别
 * @param host 目标实例 host（缺省取该 forge 默认 host）
 * @param deps 环境与配置路径注入（测试用）
 * @returns 指纹键；无凭据材料 null
 */
export function resolveForgeCacheAuthKey(
	forge: ForgeCredentialKind,
	host?: string,
	deps?: ForgeAuthKeyDeps,
): string | null {
	const env = deps?.env ?? process.env;
	const target = host ?? defaultForgeHost(forge, env);
	const configPath =
		deps?.configPath ?? (forge === 'github' ? resolveGhHostsPath(env) : resolveGlabConfigPath(env));
	// info env 签名决定是否重算（缓存热路径上只做几次 env 读取 + 一次 stat）
	let envSig = '';
	for (const name of FORGE_TOKEN_ENV_VARS[forge]) {
		const value = env[name];
		if (value) envSig += `${name}=${value.length}:${value}\0`;
	}
	let configMtimeMs = -1;
	try {
		configMtimeMs = fs.statSync(configPath, { throwIfNoEntry: false })?.mtimeMs ?? -1;
	} catch {
		configMtimeMs = -1;
	}
	const memoKey = `${forge}|${target}|${configPath}`;
	const memo = forgeAuthKeyMemo.get(memoKey);
	if (memo && memo.envSig === envSig && memo.configMtimeMs === configMtimeMs) return memo.value;
	const parts: string[] = [`host:${target}`];
	let hasCredentialMaterial = false;
	for (const name of FORGE_TOKEN_ENV_VARS[forge]) {
		const value = env[name];
		if (!value) continue;
		hasCredentialMaterial = true;
		parts.push(`${name}:${value}`);
	}
	try {
		const contents = fs.readFileSync(configPath, 'utf8');
		hasCredentialMaterial = true;
		parts.push(`${forge}-config:${contents}`);
	} catch {
		// info 配置缺失不构成凭据材料
	}
	const value = hasCredentialMaterial
		? `${target}:${createHash('sha256').update(parts.join('|')).digest('base64url').slice(0, 24)}`
		: null;
	forgeAuthKeyMemo.set(memoKey, { envSig, configPath, configMtimeMs, value });
	return value;
}

/**
 * 按仓库与行类别派生凭据指纹键（mr-diff 走 glab，其余走 gh）。
 * @param repo 仓库引用
 * @param kind 行类别
 * @returns 指纹键；无凭据材料 null
 */
function deriveAuthKeyForRepo(repo: string, kind: ForgeCacheKind): string | null {
	const forge: ForgeCredentialKind = kind === 'mr-diff' ? 'gitlab' : 'github';
	const first = repo.trim().toLowerCase().split('/')[0] ?? '';
	return resolveForgeCacheAuthKey(forge, first.includes('.') ? first : undefined);
}

/**
 * TTL 解析：settings.forgeCache 覆盖，缺省用模块常量。
 * @param settings 外层 settings（可缺省）
 * @returns 解析后的 TTL
 */
export function resolveForgeCacheTtl(settings?: ForgeCacheSettings): ForgeCacheTtl {
	const raw = settings?.forgeCache;
	return {
		softMs: Math.max(0, raw?.softTtlSec ?? SOFT_TTL_MS / 1000) * 1000,
		hardMs: Math.max(0, raw?.hardTtlSec ?? HARD_TTL_MS / 1000) * 1000,
		enabled: raw?.enabled ?? true,
	};
}

/** schema 版本标记文件（库旁 sidecar index.json） */
function schemaIndexFile(dbPath: string): string {
	return `${dbPath}.index.json`;
}

/**
 * 读缓存库 schema 版本。
 * @param dbPath 库文件路径
 * @returns 版本号；标记缺失或不可解析返回 undefined
 */
export function readForgeCacheSchemaVersion(dbPath: string): number | undefined {
	try {
		const parsed = JSON.parse(fs.readFileSync(schemaIndexFile(dbPath), 'utf8')) as { version?: unknown };
		return typeof parsed.version === 'number' ? parsed.version : undefined;
	} catch {
		return undefined;
	}
}

/** 写 schema 版本标记（失败不阻断建库） */
function writeForgeCacheSchemaVersion(dbPath: string): void {
	try {
		fs.writeFileSync(schemaIndexFile(dbPath), JSON.stringify({ version: FORGE_CACHE_SCHEMA_VERSION }), {
			mode: 0o600,
		});
	} catch {
		// info 标记写失败不阻断（下次打开按版本不符重建）
	}
}

/** 默认库路径：userData/forge-cache.sqlite */
function defaultDbPath(): string {
	return path.join(app.getPath('userData'), 'forge-cache.sqlite');
}

/**
 * 当前生效的库路径（测试覆盖优先；宿主 app 不可用时返回 null）。
 * @returns 库文件路径；不可解析 null
 */
export function resolveForgeCacheDbPath(): string | null {
	if (dbPathOverrideForTests) return dbPathOverrideForTests;
	try {
		return defaultDbPath();
	} catch {
		// info 非 Electron 主进程宿主（如纯 Node 测试）降级无库路径
		return null;
	}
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
		// info 建库前记录文件是否已存在（新库直接走新 schema）
		const existedBefore = fs.existsSync(dbPath);
		const db = new (loadForgeSqlite3())(dbPath);
		db.exec('PRAGMA busy_timeout = 5000;');
		db.exec('PRAGMA journal_mode = WAL;');
		// info 旧库版本不符即整表重建：缓存可再生，重建优于原地 ALTER
		if (existedBefore && readForgeCacheSchemaVersion(dbPath) !== FORGE_CACHE_SCHEMA_VERSION) {
			db.exec('DROP TABLE IF EXISTS forge_view_cache; DROP TABLE IF EXISTS forge_view_cache_generation;');
		}
		db.exec(FORGE_CACHE_SCHEMA_SQL);
		writeForgeCacheSchemaVersion(dbPath);
		protectDbFiles(dbPath);
		cachedDb = db;
		return db;
	} catch {
		// info 库不可用（原生模块缺失/文件锁等）→ 降级无缓存
		return null;
	}
}

/** 清扫落盘过期行（按解析后的硬 TTL 为准） */
function sweepIfDue(hardTtlMs: number): void {
	const now = Date.now();
	if (now - lastSweepAt < SWEEP_INTERVAL_MS) return;
	const db = openDb();
	if (!db) return;
	lastSweepAt = now;
	try {
		const cutoff = now - hardTtlMs;
		db.prepare('DELETE FROM forge_view_cache WHERE fetched_at < ?').run(cutoff);
		db.prepare('DELETE FROM forge_view_cache_generation WHERE retained_at < ?').run(cutoff);
	} catch {
		// info 清扫失败不阻断读取
	}
}

/** 读缓存行（按 auth_key 隔离）；坏负载视为 miss */
function getCachedRow<T>(
	db: ForgeSqliteDatabase,
	authKey: string,
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	includeComments: boolean,
): { fetchedAt: number; payload: T; rendered: string; sourceUrl?: string } | null {
	const row = db
		.prepare(
			'SELECT fetched_at, payload, rendered, source_url FROM forge_view_cache WHERE auth_key = ? AND repo = ? AND kind = ? AND number = ? AND include_comments = ?',
		)
		.get(authKey, normalizeForgeRepoKey(repo), kind, number, includeComments ? 1 : 0) as
		| { fetched_at: number; payload: string; rendered: string; source_url: string | null }
		| undefined;
	if (!row) return null;
	try {
		const payload = JSON.parse(row.payload) as T;
		return {
			fetchedAt: row.fetched_at,
			payload,
			rendered: row.rendered,
			...(row.source_url ? { sourceUrl: row.source_url } : {}),
		};
	} catch {
		return null;
	}
}

/**
 * 写已序列化缓存行（worker 回传的 payloadJson 直接落库，避免主线程重复 stringify）。
 * @param input 行输入
 * @returns 是否写入成功（库不可用/写失败 false）
 */
export function writeCachedRowSerialized(input: {
	authKey: string;
	repo: string;
	kind: ForgeCacheKind;
	number: number;
	includeComments: boolean;
	fetchedAt: number;
	payloadJson: string;
	rendered: string;
	sourceUrl?: string;
}): boolean {
	const db = openDb();
	if (!db) return false;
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
		protectDbFiles(dbPathOverrideForTests ?? defaultDbPath());
		return true;
	} catch {
		// info 写失败降级（下次读视为 miss）
		return false;
	}
}

/** 写缓存行（序列化后写；围栏 epoch 由调用方判定） */
function putCachedRow(
	authKey: string,
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	includeComments: boolean,
	fetchedAt: number,
	payload: unknown,
	rendered: string,
	sourceUrl: string | undefined,
): void {
	writeCachedRowSerialized({
		authKey,
		repo,
		kind,
		number,
		includeComments,
		fetchedAt,
		payloadJson: JSON.stringify(payload),
		rendered,
		...(sourceUrl ? { sourceUrl } : {}),
	});
}

/** 单飞键（dedupeKey 优先，否则按行键） */
function resolveFetchDedupeKey(
	options: ForgeCacheLookupOptions<unknown>,
	authKey: string,
): string {
	if (options.dedupeKey) return `custom|${options.dedupeKey}`;
	return `row|${authKey}|${normalizeForgeRepoKey(options.repo)}|${options.kind}|${options.number}|${options.includeComments ? 1 : 0}`;
}

/** 拉取写回请求（内部参数合并，避免长参数列表） */
interface FetchAndStoreRequest<T> {
	/** 查询选项 */
	options: ForgeCacheLookupOptions<T>;
	/** 凭据指纹键 */
	authKey: string;
	/** 命中状态 */
	status: 'miss' | 'refreshed';
	/** 抓取时刻 */
	now: number;
	/** 单飞键 */
	dedupeKey: string;
}

/**
 * 拉取并写回；epoch 围栏防突变竞态。
 * persist=caller 时由抓取器落库（如 diff worker），主线程仅在 epoch 变化时兜底失效。
 */
async function fetchAndStore<T>(request: FetchAndStoreRequest<T>): Promise<ForgeCacheLookupResult<T>> {
	const { options, authKey, status, now, dedupeKey } = request;
	const epoch = invalidationEpoch;
	const context: ForgeCacheFetchContext = {
		enabled: true,
		authKey,
		dbPath: resolveForgeCacheDbPath(),
		repo: options.repo,
		kind: options.kind,
		number: options.number,
		includeComments: options.includeComments,
		now,
	};
	const run = async (): Promise<ForgeCacheLookupResult<T>> => {
		const fresh = await options.fetchFresh(context);
		if (epoch !== invalidationEpoch) {
			// info 抓取期间发生失效：caller 已落库时删除该行，保持“失效后不写回”语义
			if (options.persist === 'caller') {
				invalidateForgeRow(options.repo, options.kind, options.number, options.includeComments);
			}
		} else if (options.persist !== 'caller') {
			putCachedRow(authKey, options.repo, options.kind, options.number, options.includeComments, now, fresh.payload, fresh.rendered, fresh.sourceUrl);
		}
		return { ...fresh, status, fetchedAt: now };
	};
	// info 同键并发共享一次抓取（含 diff 的 head SHA 键）
	const existing = inflightFetches.get(dedupeKey);
	if (existing) return existing as Promise<ForgeCacheLookupResult<T>>;
	const promise = run().finally(() => {
		inflightFetches.delete(dedupeKey);
	});
	inflightFetches.set(dedupeKey, promise);
	return promise;
}

/** 后台刷新（同一行并发去重；错误只吞不抛） */
function scheduleBackgroundRefresh<T>(options: ForgeCacheLookupOptions<T>, authKey: string): void {
	const key = resolveFetchDedupeKey(options, authKey);
	if (inflightRefreshes.has(key)) return;
	inflightRefreshes.add(key);
	queueMicrotask(() => {
		fetchAndStore({ options, authKey, status: 'refreshed', now: Date.now(), dedupeKey: key })
			.catch(() => undefined)
			.finally(() => {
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
	const ttl = resolveForgeCacheTtl(options.settings);
	const now = options.now ?? Date.now();
	const authKey = options.authKey === undefined ? deriveAuthKeyForRepo(options.repo, options.kind) : options.authKey;
	const dedupeKey = resolveFetchDedupeKey(options, authKey ?? 'none');
	/** 无缓存路径的实时抓取上下文（不落库） */
	const disabledContext: ForgeCacheFetchContext = {
		enabled: false,
		authKey,
		dbPath: resolveForgeCacheDbPath(),
		repo: options.repo,
		kind: options.kind,
		number: options.number,
		includeComments: options.includeComments,
		now,
	};
	// info 缓存关闭或无凭据材料：恒实时抓取，绝不跨账号复用行
	if (!ttl.enabled || authKey === null) {
		const fresh = await options.fetchFresh(disabledContext);
		return { ...fresh, status: 'disabled', fetchedAt: now };
	}
	sweepIfDue(ttl.hardMs);
	const db = openDb();
	if (!db) {
		const fresh = await options.fetchFresh(disabledContext);
		return { ...fresh, status: 'disabled', fetchedAt: now };
	}
	const cached = getCachedRow<T>(db, authKey, options.repo, options.kind, options.number, options.includeComments);
	if (cached) {
		const age = now - cached.fetchedAt;
		if (age > ttl.hardMs) {
			invalidateForgeRow(options.repo, options.kind, options.number, options.includeComments);
		} else if (age <= ttl.softMs) {
			return { ...cached, status: 'fresh', fetchedAt: cached.fetchedAt };
		} else if (options.kind === 'pr-diff' || options.kind === 'mr-diff') {
			scheduleBackgroundRefresh(options, authKey);
			return { ...cached, status: 'stale', fetchedAt: cached.fetchedAt };
		} else {
			try {
				return await fetchAndStore({ options, authKey, status: 'refreshed', now, dedupeKey });
			} catch {
				return { ...cached, status: 'stale', fetchedAt: cached.fetchedAt };
			}
		}
	}
	return fetchAndStore({ options, authKey, status: 'miss', now, dedupeKey });
}

/** 删除单行（含代次围栏推进；跨 auth_key 过度失效优于陈旧） */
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
 * 失效单行（head SHA 变化/外部失效入口；推进围栏 epoch）。
 * @param repo 仓库引用
 * @param kind 行类别
 * @param number issue/PR 编号或 MR iid
 * @param includeComments 行是否含评论
 */
export function invalidateForgeViewRowForCache(
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	includeComments: boolean,
): void {
	invalidateForgeRow(repo, kind, number, includeComments);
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
 * @returns 代次 id；库不可用或无凭据材料返回 null
 */
export function retainCachedGeneration(input: ForgeRetainGenerationInput): number | null {
	const db = openDb();
	if (!db) return null;
	const authKey = input.authKey === undefined ? deriveAuthKeyForRepo(input.repo, input.kind) : input.authKey;
	if (authKey === null) return null;
	const repo = normalizeForgeRepoKey(input.repo);
	const payloadJson = JSON.stringify(input.payload);
	let fetchedAt = input.fetchedAt ?? Date.now();
	const retainedAt = Date.now();
	try {
		for (let step = 0; step < MAX_GENERATION_ID_STEPS; step += 1) {
			const existing = db
				.prepare('SELECT payload, rendered FROM forge_view_cache_generation WHERE auth_key = ? AND repo = ? AND kind = ? AND number = ? AND fetched_at = ?')
				.get(authKey, repo, input.kind, input.number, fetchedAt) as { payload: string; rendered: string } | undefined;
			if (existing) {
				if (existing.payload === payloadJson && existing.rendered === input.rendered) {
					db.prepare('UPDATE forge_view_cache_generation SET retained_at = ? WHERE auth_key = ? AND repo = ? AND kind = ? AND number = ? AND fetched_at = ?').run(
						retainedAt,
						authKey,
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
					'INSERT INTO forge_view_cache_generation (auth_key, repo, kind, number, fetched_at, retained_at, payload, rendered, source_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
				).run(authKey, repo, input.kind, input.number, fetchedAt, retainedAt, payloadJson, input.rendered, input.sourceUrl ?? null);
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
 * @param authKey 凭据指纹键；undefined 派生，null 恒 null
 * @param settings TTL 设置注入
 * @returns 代次快照；不可用 null
 */
export function getRetainedGeneration<T>(
	repo: string,
	kind: ForgeCacheKind,
	number: number,
	fetchedAt: number,
	authKey?: string | null,
	settings?: ForgeCacheSettings,
): (ForgeCacheLookupResult<T> & { retainedAt: number }) | null {
	const ttl = resolveForgeCacheTtl(settings);
	const key = authKey === undefined ? deriveAuthKeyForRepo(repo, kind) : authKey;
	if (!ttl.enabled || key === null) return null;
	sweepIfDue(ttl.hardMs);
	const db = openDb();
	if (!db) return null;
	const normalized = normalizeForgeRepoKey(repo);
	const row = db
		.prepare('SELECT fetched_at, retained_at, payload, rendered, source_url FROM forge_view_cache_generation WHERE auth_key = ? AND repo = ? AND kind = ? AND number = ? AND fetched_at = ?')
		.get(key, normalized, kind, number, fetchedAt) as
		| { fetched_at: number; retained_at: number; payload: string; rendered: string; source_url: string | null }
		| undefined;
	if (!row) return null;
	if (Date.now() - row.retained_at > ttl.hardMs) {
		try {
			db.prepare('DELETE FROM forge_view_cache_generation WHERE auth_key = ? AND repo = ? AND kind = ? AND number = ? AND fetched_at = ?').run(
				key,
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
		const payload = JSON.parse(row.payload) as T;
		return {
			rendered: row.rendered,
			payload,
			...(row.source_url ? { sourceUrl: row.source_url } : {}),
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
