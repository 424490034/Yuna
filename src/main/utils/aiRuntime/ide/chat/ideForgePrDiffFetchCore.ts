/**
 * forge PR diff 抓取核心：流式落盘 + 字节上限 + 文件级摘要回退 + worker 解析/写回。
 *
 * 行为：
 * - 有 streamToFile 能力时，`gh pr diff` stdout 直接落临时文件，超过 64MB 立即终止；
 * - 超限（或聚合接口超限后重组仍超限）降级为文件级摘要，只保留文件头与统计，避免 OOM；
 * - 解析与缓存行写回交给 diff worker；worker 不可用或写失败时同进程回退。
 */
import { mkdtemp, rm, stat } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import type { ForgeCli } from './ideForgeCliCore';
import type { ForgeDiffFile, ForgeDiffPayload, GhPrDiffFileEntry } from './ideForgeDiffParseCore';
import { buildSyntheticDiffSection, buildSyntheticDiffSummary } from './ideForgeDiffParseCore';
import { persistForgeViewRowAtPath } from './ideForgeCacheSqliteCore';
import { parseAndPersistForgeDiff, type ParseForgeDiffRequest } from './forgeDiffWorker/forgeDiffWorkerClient';
import {
	FORGE_DIFF_STREAM_MAX_BYTES,
	type ForgeDiffWorkerCacheWrite,
	type ForgeDiffWorkerSource,
} from './forgeDiffWorker/forgeDiffWorkerProtocol';

/** PR 文件级 diff 分页页大小（聚合 diff 超限的回退通道） */
export const PR_DIFF_FILES_PAGE_SIZE = 100;

/** PR 文件级 diff 分页页数上限（接口异常时防死循环） */
const PR_DIFF_FILES_MAX_PAGES = 100;

/** PR 文件级 diff 文件数上限（超出显式报错，防止拉爆内存） */
export const PR_DIFF_FILES_MAX = 3000;

/** 文件级摘要分页页数上限（10k 文件 PR 仍可用；仅拉头与统计，不保留 patch） */
const PR_DIFF_SUMMARY_MAX_PAGES = 200;

/** diff 正文超过字节上限（回退文件级摘要的内部控制信号） */
export class ForgeDiffTooLargeError extends Error {
	constructor(message = 'forge diff exceeds byte budget') {
		super(message);
		this.name = 'ForgeDiffTooLargeError';
	}
}

/** PR 文件级 API 请求（cli/repo/number/cwd 必填） */
export interface PrDiffFilesApiRequest {
	/** CLI 数据源 */
	cli: ForgeCli;
	/** 仓库引用（可带 host） */
	repo: string;
	/** PR 编号 */
	number: number;
	/** 工作目录 */
	cwd: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 是否保留 patch 正文（摘要模式 false，避免大 patch 累积进内存） */
	includePatch?: boolean;
	/** 是否执行文件数上限预检（摘要模式 false，允许 10k 文件 PR） */
	enforceFileCap?: boolean;
	/** 分页页数上限（摘要模式放宽） */
	maxPages?: number;
	/** 累积 patch 字符预算（超过抛 ForgeDiffTooLargeError，由调用方降级摘要） */
	maxChars?: number;
}

/**
 * 识别 gh pr diff 的聚合超限错误（HTTP 406 / 行数上限 / too_large）。
 * @param error 捕获到的错误
 * @returns 是否为聚合 diff 超限错误
 */
export function isPrDiffTooLargeError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return (
		/\bHTTP 406\b/.test(message) ||
		/exceeded the maximum number of lines/i.test(message) ||
		/\btoo_large\b/.test(message)
	);
}

/**
 * 分页拉取 PR 文件级 API 条目（带文件数上限预检，防上千文件拉爆内存）。
 * @param request 请求（CLI/仓库/编号/分页与 patch 选项）
 * @returns 文件级条目
 */
export async function fetchPrDiffFileEntries(request: PrDiffFilesApiRequest): Promise<GhPrDiffFileEntry[]> {
	const { cli, repo, number } = request;
	const first = repo.trim().split('/')[0] ?? '';
	const hasHost = first.includes('.');
	const host = hasHost ? first : undefined;
	const slug = hasHost ? repo.slice(repo.indexOf('/') + 1) : repo;
	/** 执行 gh api GET 并解析 JSON */
	const runApi = async (apiPath: string, extra: readonly string[]): Promise<unknown> => {
		const args = ['api', ...(host ? ['--hostname', host] : []), '--method', 'GET', apiPath, ...extra];
		return JSON.parse(
			await cli.run(args, {
				cwd: request.cwd,
				...(request.signal ? { signal: request.signal } : {}),
			}),
		) as unknown;
	};
	// info 文件数上限预检（摘要模式跳过）：完整重组防上千文件拉爆内存
	if (request.enforceFileCap !== false) {
		const pull = await runApi(`/repos/${slug}/pulls/${number}`, []);
		const changedFiles =
			pull && typeof pull === 'object' && !Array.isArray(pull) && typeof (pull as Record<string, unknown>).changed_files === 'number'
				? ((pull as Record<string, unknown>).changed_files as number)
				: 0;
		if (changedFiles > PR_DIFF_FILES_MAX) {
			throw new Error(
				`pull request changes ${changedFiles} files, exceeding the ${PR_DIFF_FILES_MAX}-file limit for the per-file diff API`,
			);
		}
	}
	const entries: GhPrDiffFileEntry[] = [];
	const maxPages = request.maxPages ?? PR_DIFF_FILES_MAX_PAGES;
	let patchChars = 0;
	// info 摘要模式让 gh 侧只投影文件头与统计：超大 patch 不进入主进程响应体
	const jqArgs =
		request.includePatch === false
			? ['--jq', '[.[] | {filename, previous_filename, status, additions, deletions}]']
			: [];
	for (let page = 1; page <= maxPages; page += 1) {
		const parsed = await runApi(`/repos/${slug}/pulls/${number}/files`, [
			'-F',
			`per_page=${PR_DIFF_FILES_PAGE_SIZE}`,
			'-F',
			`page=${page}`,
			...jqArgs,
		]);
		if (!Array.isArray(parsed)) throw new Error('gh api pull files returned an unexpected JSON payload');
		for (const raw of parsed) {
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
			const entry = raw as GhPrDiffFileEntry;
			// info 摘要模式丢弃 patch：只保留头与统计，避免大 patch 累积进主进程内存
			if (request.includePatch === false) {
				delete entry.patch;
			} else {
				patchChars += entry.patch?.length ?? 0;
				// info 完整重组超过字节预算：尽早中止，交由调用方降级摘要而非继续累积
				if (request.maxChars !== undefined && patchChars > request.maxChars) {
					throw new ForgeDiffTooLargeError();
				}
			}
			entries.push(entry);
		}
		// info 按原始页长度翻页：坏项被过滤也不提前截断后续分页
		if (parsed.length < PR_DIFF_FILES_PAGE_SIZE) break;
	}
	return entries;
}

/**
 * 分页拉取文件级接口并重组 unified diff（聚合 diff 超限的回退通道）。
 * @param request 请求
 * @returns 重组后的 unified diff 文本
 */
export async function fetchPrDiffViaFilesApi(
	request: Omit<PrDiffFilesApiRequest, 'includePatch' | 'enforceFileCap' | 'maxPages'>,
): Promise<string> {
	const entries = await fetchPrDiffFileEntries(request);
	const sections: string[] = [];
	for (const entry of entries) {
		const section = buildSyntheticDiffSection(entry);
		if (section) sections.push(section);
	}
	// info 尾部换行与聚合输出一致，保证按 diff --git 切分的边界相同
	return sections.length > 0 ? `${sections.join('\n')}\n` : '';
}

/**
 * 文件级摘要（超大 diff 回退：只保留文件头与统计，不含 patch 正文）。
 * @param request 请求
 * @returns 摘要载荷
 */
export async function fetchPrDiffSummaryViaFilesApi(
	request: Omit<PrDiffFilesApiRequest, 'includePatch' | 'enforceFileCap' | 'maxPages'>,
): Promise<ForgeDiffPayload> {
	const entries = await fetchPrDiffFileEntries({
		...request,
		includePatch: false,
		enforceFileCap: false,
		maxPages: PR_DIFF_SUMMARY_MAX_PAGES,
	});
	return buildSyntheticDiffSummary(entries);
}

/** 缓存行落库目标（由缓存核心在抓取上下文给出） */
export interface PrDiffCacheTarget {
	/** 缓存库路径 */
	dbPath: string;
	/** 凭据指纹键 */
	authKey: string;
	/** 仓库引用 */
	repo: string;
	/** PR 编号 */
	number: number;
	/** 抓取时刻 */
	fetchedAt: number;
	/** 行来源页面地址 */
	sourceUrl?: string;
}

/** 抓取并解析选项 */
export interface FetchAndPersistPrDiffOptions {
	/** CLI 数据源 */
	cli: ForgeCli;
	/** 工作目录 */
	cwd: string;
	/** 仓库引用 */
	repo: string;
	/** PR 编号 */
	number: number;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 缓存行落库目标（缺省不落库） */
	cacheTarget?: PrDiffCacheTarget;
	/** 同进程写回（主进程连接优先；缺省 worker 客户端新开连接写） */
	inlinePersist?: ParseForgeDiffRequest['inlinePersist'];
	/** 字节上限覆盖（测试用；缺省 64MB） */
	maxBytes?: number;
}

/** 抓取并解析结果 */
export interface FetchAndPersistPrDiffResult {
	/** unified diff 正文（摘要回退时为摘要文本） */
	rendered: string;
	/** 文件切片清单 */
	files: ForgeDiffFile[];
	/** 降级说明（超大 diff 回退文件级摘要时给出） */
	degraded?: string;
}

/**
 * 转换缓存行落库描述（无目标时 undefined）。
 * @param target 缓存行目标
 * @returns worker 写回描述
 */
function toCacheWrite(target: PrDiffCacheTarget | undefined): ForgeDiffWorkerCacheWrite | undefined {
	if (!target) return undefined;
	return {
		dbPath: target.dbPath,
		authKey: target.authKey,
		repo: target.repo,
		kind: 'pr-diff',
		number: target.number,
		includeComments: false,
		fetchedAt: target.fetchedAt,
		...(target.sourceUrl ? { sourceUrl: target.sourceUrl } : {}),
	};
}

/**
 * 抓取 PR diff，超过字节上限时回退文件级摘要（不保留超大正文）。
 * @param options 抓取选项
 * @returns 抓取并解析结果
 */
export async function fetchAndPersistPrDiff(
	options: FetchAndPersistPrDiffOptions,
): Promise<FetchAndPersistPrDiffResult> {
	const maxBytes = options.maxBytes ?? FORGE_DIFF_STREAM_MAX_BYTES;
	const cliOptions = { cwd: options.cwd, ...(options.signal ? { signal: options.signal } : {}) };
	const cacheWrite = toCacheWrite(options.cacheTarget);
	const args = ['pr', 'diff', String(options.number), '--repo', options.repo];
	/** 摘要回退结果 */
	const summary = async (): Promise<FetchAndPersistPrDiffResult> => {
		const payload = await fetchPrDiffSummaryViaFilesApi({
			cli: options.cli,
			repo: options.repo,
			number: options.number,
			cwd: options.cwd,
			...(options.signal ? { signal: options.signal } : {}),
		});
		const rendered = payload.lines.join('\n');
		if (cacheWrite) {
			const payloadJson = JSON.stringify(payload.files);
			const persist = options.inlinePersist;
			if (persist) {
				persist(payloadJson, rendered, cacheWrite);
			} else {
				// info 无注入时直接新开连接写回（摘要本身很小，开销可控）
				persistForgeViewRowAtPath(cacheWrite.dbPath, {
					authKey: cacheWrite.authKey,
					repo: cacheWrite.repo,
					kind: cacheWrite.kind,
					number: cacheWrite.number,
					includeComments: cacheWrite.includeComments,
					fetchedAt: cacheWrite.fetchedAt,
					payloadJson,
					rendered,
					...(cacheWrite.sourceUrl ? { sourceUrl: cacheWrite.sourceUrl } : {}),
				});
			}
		}
		return {
			rendered,
			files: payload.files,
			degraded: `Diff exceeded ${maxBytes} bytes; showing file-level summary (patches omitted).`,
		};
	};
	/** 解析文本来源（worker 大文本/同进程小文本） */
	const parseSource = async (source: ForgeDiffWorkerSource): Promise<FetchAndPersistPrDiffResult> => {
		const outcome = await parseAndPersistForgeDiff({
			source,
			...(cacheWrite ? { cacheWrite } : {}),
			...(options.inlinePersist ? { inlinePersist: options.inlinePersist } : {}),
		});
		return { rendered: outcome.rendered, files: outcome.files };
	};
	// info 流式落盘：stdout 不进主进程内存，超限即降级摘要
	if (typeof options.cli.streamToFile === 'function') {
		const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-forge-diff-'));
		const filePath = path.join(dir, 'pr.patch');
		try {
			const streamed = await options.cli.streamToFile(args, { ...cliOptions, filePath, maxBytes });
			if (streamed.truncated) return await summary();
			const size = (await stat(filePath)).size;
			if (size > maxBytes) return await summary();
			return await parseSource({ kind: 'file', filePath });
		} finally {
			await rm(dir, { recursive: true, force: true }).catch(() => undefined);
		}
	}
	// info 无流式能力（测试替身/旧宿主）：一次性抓取，超限同样降级摘要
	let unified: string;
	try {
		unified = await options.cli.run(args, cliOptions);
	} catch (error) {
		// info 聚合 diff 超限（大 PR）：降级为文件级 API 重组，其余错误原样上抛
		if (!isPrDiffTooLargeError(error)) throw error;
		try {
			unified = await fetchPrDiffViaFilesApi({
				cli: options.cli,
				repo: options.repo,
				number: options.number,
				cwd: options.cwd,
				...(options.signal ? { signal: options.signal } : {}),
				maxChars: maxBytes,
			});
		} catch (fallbackError) {
			// info 文件级重组仍超预算：直接降级文件级摘要（不再把大 patch 拼进内存）
			if (fallbackError instanceof ForgeDiffTooLargeError) return await summary();
			throw fallbackError;
		}
	}
	if (Buffer.byteLength(unified, 'utf8') > maxBytes) return await summary();
	return await parseSource({ kind: 'text', text: unified });
}
