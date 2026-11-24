/**
 * workspaceIndexAdapter — 工作区文件索引键适配层。
 *
 * 统一「索引根键 + 相对路径键」的归一规则，调用方不再各自处理正/反斜杠与尾斜杠；
 * 索引数据仍由工作区文件索引单例持有，本层只做键归一与查询委托，避免多套键并行。
 */

import { getWorkspaceFileIndex } from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';
import { IGNORED_DIR_NAMES } from './workspaceGuardCore';
import type { PreparedQuery } from './fuzzyFileSearchCore';
import {
	createWorkspaceSearchIndex,
	resolveWorkspaceSearchIndexOptions,
	type WorkspaceSearchIndex,
	type WorkspaceSearchIndexOptions,
} from './workspaceSearchIndexCore';
import {
	computeSearchIndexFileFingerprint,
	computeSearchIndexOptionsHash,
	createDefaultWorkspaceSearchIndexStore,
	type WorkspaceSearchIndexStore,
} from './workspaceSearchIndexStore';

/** 快速打开文件清单拉取上限（宽松上限：内存评分 5 万条路径可在数十 ms 内完成） */
export const WORKSPACE_SEARCH_MAX_FILES = 50000;

/** 归一索引根键（正斜杠 + 去尾斜杠，与索引单例所有权键形态一致） */
export function normalizeWorkspaceRootKey(root: string): string {
	return root.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 判定是否为绝对路径（Windows 盘符或 POSIX 根） */
function isAbsoluteLike(target: string): boolean {
	return target.startsWith('/') || /^[A-Za-z]:\//.test(target);
}

/**
 * 归一相对路径键（正斜杠 + 去 `./` 前缀）。
 * 绝对路径按根键剥离为相对；根外绝对路径原样返回（由调用方做越界守卫）。
 */
export function toWorkspaceRelativeKey(rootAbs: string, target: string): string {
	const normalized = target.replace(/\\/g, '/');
	if (!isAbsoluteLike(normalized)) {
		return normalized.replace(/^\.\//, '');
	}
	const rootKey = normalizeWorkspaceRootKey(rootAbs);
	if (normalized === rootKey) {
		return '';
	}
	const prefix = `${rootKey}/`;
	if (normalized.startsWith(prefix)) {
		return normalized.slice(prefix.length);
	}
	return normalized;
}

/** 工作区索引文件键（根键 + 相对键），供跨层去重/缓存统一使用 */
export function workspaceIndexFileKey(rootAbs: string, target: string): string {
	return `${normalizeWorkspaceRootKey(rootAbs)}\u0000${toWorkspaceRelativeKey(rootAbs, target)}`;
}

/** 列取工作区文件相对路径（委托索引单例，统一遍历选项，避免各消费方各扫全树） */
export async function listWorkspaceIndexFiles(rootAbs: string): Promise<string[]> {
	const files = await getWorkspaceFileIndex().list(rootAbs, {
		includeDotDirs: false,
		ignoreDirs: [...IGNORED_DIR_NAMES],
		maxFiles: WORKSPACE_SEARCH_MAX_FILES,
		followLinks: 'never',
		detail: 'minimal',
		order: 'path',
	});
	// info 清单到手后先预热倒排快照：命中则首查直接复用位图；未命中/损坏由查询重建并回写
	await warmWorkspaceSearchIndex(rootAbs, files);
	return files;
}

/** 工作区索引状态（ready=已构建完成；building=构建中） */
export function getWorkspaceIndexStatus(rootAbs: string): 'ready' | 'building' {
	return getWorkspaceFileIndex().status(rootAbs);
}

/** 倒排候选索引每根缓存上限（LRU 淘汰，约束多根场景内存） */
const MAX_CACHED_SEARCH_INDEX_ROOTS = 8;

/** 根键 → 倒排候选索引（按最近使用排序，越靠后越新） */
const searchIndexCache = new Map<string, WorkspaceSearchIndex>();

/** 倒排快照持久化存储（undefined=未创建，null=目录不可用退化为纯内存） */
let searchIndexStore: WorkspaceSearchIndexStore | null | undefined;

/** 正在预热加载的根（避免同一根并发重复读盘） */
const searchIndexWarmInFlight = new Map<string, Promise<void>>();

/** 读取环境变量数值（非法/未设置返回 undefined，回退核心缺省值） */
function envNumber(name: string): number | undefined {
	const raw = process.env[name];
	if (!raw) {
		return undefined;
	}
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** 从环境变量组装自适应阈值（大目录部署可调，缺省值由核心模块定义） */
function resolveSearchIndexOptions(): WorkspaceSearchIndexOptions {
	return {
		maxFiles: envNumber('YUNA_SEARCH_INDEX_MAX_FILES'),
		highFrequencyRatio: envNumber('YUNA_SEARCH_INDEX_HIGH_FREQUENCY_RATIO'),
		oversizedRatio: envNumber('YUNA_SEARCH_INDEX_OVERSIZED_RATIO'),
		oversizedMinFiles: envNumber('YUNA_SEARCH_INDEX_OVERSIZED_MIN_FILES'),
		compactHoleThreshold: envNumber('YUNA_SEARCH_INDEX_COMPACT_HOLE_THRESHOLD'),
		compactRatio: envNumber('YUNA_SEARCH_INDEX_COMPACT_RATIO'),
		rebuildChurnRatio: envNumber('YUNA_SEARCH_INDEX_REBUILD_CHURN_RATIO'),
	};
}

/** 取生效选项与对应指纹哈希（选项变更即换快照文件名，旧快照自然失效） */
function resolveEffectiveSearchIndexOptions(): { options: WorkspaceSearchIndexOptions; hash: string } {
	const resolved = resolveWorkspaceSearchIndexOptions(resolveSearchIndexOptions());
	return { options: resolved, hash: computeSearchIndexOptionsHash(resolved) };
}

/** 取持久化存储（首次创建后清理过期快照，失败静默） */
function acquireSearchIndexStore(): WorkspaceSearchIndexStore | null {
	if (searchIndexStore === undefined) {
		searchIndexStore = createDefaultWorkspaceSearchIndexStore();
		if (searchIndexStore) {
			void searchIndexStore.prune().catch(() => {});
		}
	}
	return searchIndexStore;
}

/** 取根对应的倒排索引并刷新 LRU 位置 */
function acquireSearchIndex(rootAbs: string): WorkspaceSearchIndex {
	const key = normalizeWorkspaceRootKey(rootAbs);
	const existing = searchIndexCache.get(key);
	if (existing) {
		searchIndexCache.delete(key);
		searchIndexCache.set(key, existing);
		return existing;
	}
	const created = createWorkspaceSearchIndex(resolveWorkspaceSearchIndexOptions(resolveSearchIndexOptions()));
	searchIndexCache.set(key, created);
	while (searchIndexCache.size > MAX_CACHED_SEARCH_INDEX_ROOTS) {
		const oldest = searchIndexCache.keys().next().value;
		if (oldest === undefined) {
			break;
		}
		searchIndexCache.delete(oldest);
	}
	return created;
}

/** 落盘当前索引快照（异步合并写入，不阻塞查询） */
function scheduleSearchIndexPersist(rootAbs: string, index: WorkspaceSearchIndex, files: readonly string[]): void {
	const store = acquireSearchIndexStore();
	if (!store) {
		return;
	}
	const effective = resolveEffectiveSearchIndexOptions();
	store.scheduleSave({
		root: rootAbs,
		optionsHash: effective.hash,
		fingerprint: () => computeSearchIndexFileFingerprint(files),
		snapshot: () => index.snapshot(),
	});
}

/** 预热加载：指纹命中则恢复位图，避免启动后首查全量重建；未命中由查询重建并回写 */
async function runSearchIndexWarm(rootAbs: string, files: readonly string[]): Promise<void> {
	const store = acquireSearchIndexStore();
	if (!store) {
		return;
	}
	const cached = searchIndexCache.get(normalizeWorkspaceRootKey(rootAbs));
	if (cached && (cached.size() > 0 || cached.degraded())) {
		return;
	}
	const effective = resolveEffectiveSearchIndexOptions();
	const result = await store.load({
		root: rootAbs,
		optionsHash: effective.hash,
		fingerprint: computeSearchIndexFileFingerprint(files),
	});
	if (result.status !== 'warm' || !result.snapshot) {
		return;
	}
	// info 读盘期间查询可能已完成内存构建，此时不覆盖以免丢弃更新的清单
	const target = acquireSearchIndex(rootAbs);
	if (target.size() > 0 || target.degraded()) {
		return;
	}
	if (target.restore(result.snapshot)) {
		// info 使索引记录当前清单顺序，避免快照内位序与清单位序不同被误判为变化而重复落盘
		target.sync(files);
	}
}

/**
 * 预热倒排候选索引：按根去重并发加载持久化快照。
 * 不可用/指纹不符/损坏时静默跳过，查询路径会自动回退内存构建。
 */
export function warmWorkspaceSearchIndex(rootAbs: string, files: readonly string[]): Promise<void> {
	const key = normalizeWorkspaceRootKey(rootAbs);
	const inFlight = searchIndexWarmInFlight.get(key);
	if (inFlight) {
		return inFlight;
	}
	const task = runSearchIndexWarm(rootAbs, files)
		.catch(() => {})
		.finally(() => {
			searchIndexWarmInFlight.delete(key);
		});
	searchIndexWarmInFlight.set(key, task);
	return task;
}

/** 倒排索引诊断快照（观测/测试用；未创建返回 null） */
export function getWorkspaceSearchIndexDiagnostics(rootAbs: string): { size: number; degraded: boolean } | null {
	const index = searchIndexCache.get(normalizeWorkspaceRootKey(rootAbs));
	if (!index) {
		return null;
	}
	return { size: index.size(), degraded: index.degraded() };
}

/** 测试注入持久化存储（传 null 关闭持久化；仅测试使用） */
export function setWorkspaceSearchIndexStoreForTest(store: WorkspaceSearchIndexStore | null): void {
	searchIndexStore = store;
}

/** 候选收窄结果：candidates=null 表示回退全量；oversized 提示启用有界评分 */
export interface WorkspaceSearchCandidatePool {
	/** 候选相对路径（保持清单原顺序）；null 表示索引不可用或无法收窄 */
	candidates: string[] | null;
	/** 候选过大/高频字符，建议上层启用前缀/后缀/长度/采样有界评分 */
	oversized: boolean;
	/** 候选数量（回退时为 0） */
	candidateCount: number;
	/** 参与判定的文件总数 */
	totalCount: number;
}

/**
 * 文件名/路径搜索候选收窄：与最新索引清单增量同步后返回候选路径（保持清单原顺序）。
 * candidates=null 表示索引不可用/查询无法收窄，调用方回退全量扫描。
 */
export function narrowWorkspaceFileSearchCandidates(
	rootAbs: string,
	files: readonly string[],
	query: PreparedQuery,
): WorkspaceSearchCandidatePool {
	try {
		const index = acquireSearchIndex(rootAbs);
		const changed = index.sync(files);
		if (changed) {
			// info 清单实际变化才调度落盘，未变化查询零额外开销
			scheduleSearchIndexPersist(rootAbs, index, files);
		}
		const result = index.narrow(query);
		if (!result.paths) {
			return {
				candidates: null,
				oversized: result.oversized,
				candidateCount: result.candidateCount,
				totalCount: files.length,
			};
		}
		// 以集合回填清单顺序，保证候选集相对顺序与全量扫描一致（排序/截断语义不变）
		const candidateSet = new Set(result.paths);
		const candidates = files.filter((file) => candidateSet.has(file));
		return { candidates, oversized: false, candidateCount: candidates.length, totalCount: files.length };
	} catch {
		return { candidates: null, oversized: false, candidateCount: 0, totalCount: files.length };
	}
}

/** 失效倒排候选索引（删除单根或清空全部；写/删文件后可选调用，搜索时亦会自行差量同步） */
export function invalidateWorkspaceFileSearchIndex(rootAbs?: string): void {
	if (rootAbs === undefined) {
		searchIndexCache.clear();
		return;
	}
	searchIndexCache.delete(normalizeWorkspaceRootKey(rootAbs));
}
