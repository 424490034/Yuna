/**
 * forge PR diff 快照/单飞核心：同 PR 同一 head SHA 只抓取一次、只钉住一代快照。
 *
 * 设计：
 * - head SHA 由 `gh pr view --json headRefOid` 短 TTL memo + 单飞解析；
 * - diff 抓取按 `凭据|repo|number|headSha` 单飞（经缓存核心 dedupeKey），并发请求共享一次 fetch；
 * - 抓取完成后的代次钉住同样按 fetchedAt 单飞，避免并发请求重复写快照；
 * - head SHA 变化时（本进程已记录旧 SHA）主动失效旧行，保持“旧 diff 不冒充新 head”；
 * - head SHA 不可解析时退回按编号单飞，原有软/硬 TTL 与 stale 刷新语义不变。
 */
import {
	invalidateForgeViewRowForCache,
	normalizeForgeRepoKey,
	resolveForgeCacheAuthKey,
	type ForgeCacheApi,
	type ForgeCacheFetchContext,
	type ForgeCacheLookupResult,
	type ForgeCacheSettings,
	writeCachedRowSerialized,
} from './ideForgeCacheCore';
import type { ForgeCli } from './ideForgeCliCore';
import type { ForgeDiffFile } from './ideForgeDiffParseCore';
import { fetchAndPersistPrDiff } from './ideForgePrDiffFetchCore';

/** head SHA memo 有效期（毫秒；短窗口避免每次 diff 都多打一次 view） */
const HEAD_SHA_TTL_MS = 30_000;

/** 代次 id 内存复用上限（防止长会话无界增长） */
const RETAINED_ID_CACHE_MAX = 256;

/** 行 head SHA 映射上限（防止长会话浏览大量 PR 无界增长） */
const ROW_HEAD_SHA_CACHE_MAX = 512;

/** head SHA memo 条目 */
interface HeadShaMemoEntry {
	/** 解析到的 head SHA */
	sha: string;
	/** 解析时刻 */
	resolvedAt: number;
}

/** 行键 → 最近一次抓取对应的 head SHA */
interface RowHeadShaEntry {
	/** head SHA */
	sha: string;
	/** 抓取时刻（缓存行 fetchedAt） */
	fetchedAt: number;
}

/** head SHA memo（按 repo|number 键控） */
const headShaMemo = new Map<string, HeadShaMemoEntry>();

/** head SHA 单飞表 */
const headShaInflight = new Map<string, Promise<string | undefined>>();

/** 行键 → head SHA 映射 */
const rowHeadSha = new Map<string, RowHeadShaEntry>();

/** 代次 id 单飞表（按 repo|number|fetchedAt 键控） */
const retainInflight = new Map<string, Promise<number | null>>();

/** 代次 id 复用表 */
const retainedIds = new Map<string, number>();

/** head SHA 解析选项 */
export interface PrHeadShaOptions {
	/** CLI 数据源 */
	cli: ForgeCli;
	/** 仓库引用 */
	repo: string;
	/** PR 编号 */
	number: number;
	/** 工作目录 */
	cwd: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 当前时刻（测试注入） */
	now?: number;
}

/**
 * 解析 PR head SHA（短 TTL memo + 单飞；失败返回 undefined，不阻断 diff）。
 * @param options 解析选项
 * @returns head SHA；不可用 undefined
 */
export async function resolvePrHeadSha(options: PrHeadShaOptions): Promise<string | undefined> {
	const key = `${normalizeForgeRepoKey(options.repo)}|${options.number}`;
	const now = options.now ?? Date.now();
	const memo = headShaMemo.get(key);
	if (memo && now - memo.resolvedAt <= HEAD_SHA_TTL_MS) return memo.sha;
	const existing = headShaInflight.get(key);
	if (existing) return existing;
	const run = async (): Promise<string | undefined> => {
		try {
			const raw = await options.cli.run(
				['pr', 'view', String(options.number), '--repo', options.repo, '--json', 'headRefOid'],
				{ cwd: options.cwd, ...(options.signal ? { signal: options.signal } : {}) },
			);
			const parsed: unknown = JSON.parse(raw);
			const sha =
				parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof (parsed as Record<string, unknown>).headRefOid === 'string'
					? ((parsed as Record<string, unknown>).headRefOid as string)
					: undefined;
			if (sha) headShaMemo.set(key, { sha, resolvedAt: now });
			return sha;
		} catch {
			// info head SHA 不可用（旧版 gh/权限/网络）：退回按编号单飞
			return undefined;
		}
	};
	const promise = run().finally(() => {
		headShaInflight.delete(key);
	});
	headShaInflight.set(key, promise);
	return promise;
}

/**
 * 缓存行键（用于 head SHA 变化检测）。
 * @param authKey 凭据指纹键
 * @param repo 仓库引用
 * @param number PR 编号
 * @returns 行键
 */
function rowKeyOf(authKey: string, repo: string, number: number): string {
	return `${authKey}|${normalizeForgeRepoKey(repo)}|pr-diff|${number}`;
}

/**
 * 钉住一代快照（同 fetchedAt 单飞；成功后内存复用 id，避免重复写库）。
 * @param cache 缓存门面
 * @param input 钉住输入
 * @returns 代次 id；不可用 null
 */
async function retainSnapshotOnce(
	cache: ForgeCacheApi,
	input: {
		repo: string;
		number: number;
		authKey: string;
		headSha?: string;
		rendered: string;
		payload: ForgeDiffFile[];
		fetchedAt: number;
	},
): Promise<number | null> {
	const key = `${input.authKey}|${normalizeForgeRepoKey(input.repo)}|${input.number}|${input.headSha ?? ''}|${input.fetchedAt}`;
	const cachedId = retainedIds.get(key);
	if (cachedId !== undefined) return cachedId;
	const existing = retainInflight.get(key);
	if (existing) return existing;
	const run = async (): Promise<number | null> => {
		const id = cache.retainGeneration({
			repo: input.repo,
			kind: 'pr-diff',
			number: input.number,
			rendered: input.rendered,
			payload: input.payload,
			fetchedAt: input.fetchedAt,
		});
		if (id !== null) {
			if (retainedIds.size >= RETAINED_ID_CACHE_MAX) retainedIds.clear();
			retainedIds.set(key, id);
		}
		return id;
	};
	const promise = run().finally(() => {
		retainInflight.delete(key);
	});
	retainInflight.set(key, promise);
	return promise;
}

/** PR diff 查询选项 */
export interface ResolvePrDiffViewOptions {
	/** 缓存门面 */
	cache: ForgeCacheApi;
	/** CLI 数据源 */
	cli: ForgeCli;
	/** 仓库引用 */
	repo: string;
	/** PR 编号 */
	number: number;
	/** 工作目录 */
	cwd: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** TTL 设置注入 */
	settings?: ForgeCacheSettings;
	/** 当前时刻（测试注入） */
	now?: number;
}

/** PR diff 查询结果 */
export interface PrDiffViewResult {
	/** 缓存查询结果 */
	lookup: ForgeCacheLookupResult<ForgeDiffFile[]>;
	/** 解析到的 head SHA（不可用 undefined） */
	headSha?: string;
	/** 可钉住快照的查询串（?at=<id>；未钉住 undefined） */
	snapshotQuery?: string;
}

/**
 * 查询 PR diff（head SHA 单飞 + 代次单飞 + 缓存 TTL/stale 语义）。
 * @param options 查询选项
 * @returns 查询结果
 */
export async function resolvePrDiffView(options: ResolvePrDiffViewOptions): Promise<PrDiffViewResult> {
	const headSha = await resolvePrHeadSha({
		cli: options.cli,
		repo: options.repo,
		number: options.number,
		cwd: options.cwd,
		...(options.signal ? { signal: options.signal } : {}),
		...(options.now !== undefined ? { now: options.now } : {}),
	});
	// info 与缓存核心同口径派生凭据键（用于 head 变化检测与显式传入）
	const first = options.repo.trim().toLowerCase().split('/')[0] ?? '';
	const authKey = resolveForgeCacheAuthKey('github', first.includes('.') ? first : undefined);
	// info 本进程已记录旧 head：先失效旧行，避免旧 diff 冒充新 head
	if (headSha && authKey) {
		const rowKey = rowKeyOf(authKey, options.repo, options.number);
		const previous = rowHeadSha.get(rowKey);
		if (previous && previous.sha !== headSha) {
			invalidateForgeViewRowForCache(options.repo, 'pr-diff', options.number, false);
			rowHeadSha.delete(rowKey);
		}
	}
	// info 显式 head SHA 键（含凭据维度，绝不跨账号共享 diff 抓取/写回）
	const dedupeKey =
		headSha && authKey
			? `pr-diff|${authKey}|${normalizeForgeRepoKey(options.repo)}|${options.number}|${headSha}`
			: undefined;
	const lookup = await options.cache.getOrFetchView<ForgeDiffFile[]>({
		repo: options.repo,
		kind: 'pr-diff',
		number: options.number,
		includeComments: false,
		authKey,
		persist: 'caller',
		...(dedupeKey ? { dedupeKey } : {}),
		...(options.settings ? { settings: options.settings } : {}),
		...(options.now !== undefined ? { now: options.now } : {}),
		fetchFresh: async (fetchContext?: ForgeCacheFetchContext) => {
			// info 测试注入的缓存门面可能不传上下文：按无缓存路径处理
			const context: ForgeCacheFetchContext = fetchContext ?? {
				enabled: false,
				authKey: null,
				dbPath: null,
				repo: options.repo,
				kind: 'pr-diff',
				number: options.number,
				includeComments: false,
				now: options.now ?? Date.now(),
			};
			const result = await fetchAndPersistPrDiff({
				cli: options.cli,
				cwd: options.cwd,
				repo: options.repo,
				number: options.number,
				...(options.signal ? { signal: options.signal } : {}),
				...(context.enabled && context.authKey && context.dbPath
					? {
							cacheTarget: {
								dbPath: context.dbPath,
								authKey: context.authKey,
								repo: options.repo,
								number: options.number,
								fetchedAt: context.now,
							},
						}
					: {}),
				// info 主进程连接兜底写回（worker 写失败或同进程解析时）
				inlinePersist: (payloadJson, rendered) => {
					const authKey = context.authKey;
					if (!context.enabled || !authKey) return false;
					return writeCachedRowSerialized({
						authKey,
						repo: options.repo,
						kind: 'pr-diff',
						number: options.number,
						includeComments: false,
						fetchedAt: context.now,
						payloadJson,
						rendered,
					});
				},
			});
			// info 记录本次抓取对应的 head SHA，供下次 head 变化时主动失效
			const contextAuthKey = context.authKey;
			if (headSha && contextAuthKey && context.enabled) {
				if (rowHeadSha.size >= ROW_HEAD_SHA_CACHE_MAX) rowHeadSha.clear();
				rowHeadSha.set(rowKeyOf(contextAuthKey, options.repo, options.number), {
					sha: headSha,
					fetchedAt: context.now,
				});
			}
			return {
				rendered: result.rendered,
				payload: result.files,
				...(result.degraded ? { degraded: result.degraded } : {}),
			};
		},
	});
	// info miss/refreshed 才钉住；fresh/stale 沿用既有代次
	let snapshotQuery: string | undefined;
	if (lookup.status === 'miss' || lookup.status === 'refreshed') {
		// info 无凭据材料时缓存核心会返回 null（不落代次）；此处不拦截，保持既有代次语义
		const retained = await retainSnapshotOnce(options.cache, {
			repo: options.repo,
			number: options.number,
			authKey: authKey ?? 'none',
			...(headSha ? { headSha } : {}),
			rendered: lookup.rendered,
			payload: lookup.payload,
			fetchedAt: lookup.fetchedAt,
		});
		if (retained !== null) snapshotQuery = `?at=${retained}`;
	}
	return { lookup, ...(headSha ? { headSha } : {}), ...(snapshotQuery ? { snapshotQuery } : {}) };
}

/** 清空 head SHA/代次单飞状态（测试用） */
export function resetForgePrDiffCoreForTests(): void {
	headShaMemo.clear();
	headShaInflight.clear();
	rowHeadSha.clear();
	retainInflight.clear();
	retainedIds.clear();
}

/** 读取行键对应 head SHA 映射（测试/诊断用） */
export function getRowHeadShaForTests(repo: string, number: number, authKey: string): RowHeadShaEntry | undefined {
	return rowHeadSha.get(rowKeyOf(authKey, repo, number));
}
