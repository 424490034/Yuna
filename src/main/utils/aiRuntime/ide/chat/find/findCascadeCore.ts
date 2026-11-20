/**
 * findCascadeCore — find 四阶段级联（词法先验 → 文件名判官 → 草图判官 → 完整片段验证）
 *
 * 词法层复用 findCore（与既有词法先验同算法），判官层由调用方注入
 * FindJudge（在线/本地 chat 模型 TextJudge）。任一步 judge 失败只降低 coverage，
 * 不抛出、不把「未判」当成「不存在」。
 */

import path from 'node:path';

import type { SearchSettings } from '../../../../../../shared/ide/searchSettings';
import {
	findIdf,
	findKeywords,
	findWindows,
	rankFindFiles,
	selectFindWindows,
	splitFindLines,
	type FindWindow,
} from '../tools/findCore';
import { grepIndex } from './findIndexCore';
import type { FindJudge } from './findJudgeRunner';
import {
	entryKey,
	nameBatch,
	passageBatch,
	passageKey,
	sketchBatch,
	type FindJudgeRequest,
	type FindSketchCard,
} from './findQuestionCore';
import {
	firstLineSnippet,
	mergeHeat,
	plainContent,
	sketch,
	type FindHeatRange,
} from './findPassagesCore';
import { readTextPrefix } from './findTextCore';
import { listFindFiles, type FindFileEntry } from './findTreeCore';

/** 每阶段并发请求数 */
const PARALLEL = 16;
/** 单批文件名判官条目数 */
const NAME_BATCH = 64;
/** 进入文件名判官的词法候选数 */
const CANDIDATES = 128;
/** 读取正文并做草图的文件数 */
const FILES = 20;
/** 单文件保留窗口数 */
const WINDOWS = 24;
/** 单窗口字节上限 */
const WINDOW_BYTES = 8_192;
/** 单草图字节上限 */
const SKETCH_BYTES = 384;
/** 验证阶段完整片段上限 */
const FULL_LIMIT = 40;
/** 草图判官通过线 */
const CUTOFF = 0.45;
/** 最终命中阈值 */
const THRESHOLD = 0.2;
/** 单文件读取上限 */
const READ_LIMIT = 4 * 1024 * 1024;
/** 草图批次 state 预算 */
const SKETCH_STATE_BYTES = 18_000;
/** 草图批次卡片上限 */
const SKETCH_CARDS_MAX = 48;
/** 验证批次 state 预算 */
const VERIFY_STATE_BYTES = 24_576;
/** 保留的失败消息数 */
const FAILURES_KEPT = 5;
/** 整体墙钟预算（原生 judge 为 20s；在线 chat 判官延迟更高，取 60s） */
const FIND_TIMEOUT_MS = 60_000;

/** 级联统计 */
export interface FindCascadeStats {
	listed: number;
	requests: number;
	failed: number;
	unanswered: number;
	judged: number;
	filesRead: number;
	fileBytes: number;
	windowsJudged: number;
	windowsPruned: number;
	mapCards: number;
	elapsedMs: number;
	failures: string[];
}

/** 级联命中 */
export interface FindCascadeHit {
	/** 工作区相对路径 */
	rel: string;
	/** 文件名判官得分 */
	nameScore?: number;
	/** 内容判官得分 */
	contentScore: number;
	/** 合并后的热区 */
	ranges: FindHeatRange[];
	/** 判官看到的行数 */
	linesSeen: number;
	/** 是否只看了部分文件 */
	truncated: boolean;
}

/** 覆盖度 */
export type FindCoverage = 'complete' | 'partial' | 'unavailable';

/** 截止时间切断验证时的进度（已验证片段数 / 待验证片段数） */
export interface FindTimeout {
	verified: number;
	passages: number;
}

/** 级联结果 */
export interface FindCascadeResult {
	hits: FindCascadeHit[];
	/** 命中总数（截断前） */
	totalHits: number;
	coverage: FindCoverage;
	threshold: number;
	keywords: string[];
	stats: FindCascadeStats;
	/** 截止时间切断验证时存在；命中为已验证部分 */
	timeout?: FindTimeout;
	text: string;
}

/** 级联选项 */
export interface FindCascadeOptions {
	root: string;
	query: string;
	extraKeywords: readonly string[];
	searchSettings: SearchSettings;
	/** 返回命中文件数上限（缺省不截断） */
	maxResults?: number;
	/** 命中阈值（0~1；缺省 0.2） */
	threshold?: number;
	scopePath?: string;
	/** 调用方取消：任意阶段中止都向上抛出 */
	signal?: AbortSignal;
	/**
	 * 单次调用的墙钟预算：仅切断验证阶段并返回已验证命中；
	 * 更早阶段命中预算时向上抛出。
	 */
	deadline?: AbortSignal;
	judge: FindJudge;
	onProgress?: (message: string) => void;
}

/** 文件计划（读取后的窗口） */
interface FilePlan {
	entry: FindFileEntry;
	total: number;
	truncated: boolean;
	passages: FindWindow[];
}

/** 数组分块 */
function chunks<T>(items: readonly T[], size: number): T[][] {
	const out: T[][] = [];
	for (let start = 0; start < items.length; start += size) {
		out.push(items.slice(start, start + size));
	}
	return out;
}

/** 中止检查 */
function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		throw signal.reason ?? new Error('aborted');
	}
}

/**
 * 让判官调用与中止信号赛跑：信号中止即拒绝，不再等待迟到的判官结果，
 * 避免返回后的统计被尚未结束的请求改写。
 * @param signal 合并后的中止信号
 * @param work 实际判官调用
 * @returns 判官结果
 */
function untilAborted<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
	throwIfAborted(signal);
	return new Promise<T>((resolve, reject) => {
		const onAbort = (): void => reject(signal.reason ?? new Error('aborted'));
		signal.addEventListener('abort', onAbort, { once: true });
		work().then(
			(value) => {
				signal.removeEventListener('abort', onAbort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener('abort', onAbort);
				reject(error);
			},
		);
	});
}

/** 解析 scopePath 为工作区相对路径（工作区外/空返回 undefined） */
function resolveScopeRel(root: string, scopePath?: string): string | undefined {
	if (!scopePath || !scopePath.trim()) {
		return undefined;
	}
	const raw = scopePath.trim();
	const abs = path.isAbsolute(raw) ? raw : path.resolve(root, raw);
	const rel = path.relative(root, abs).replace(/\\/g, '/');
	if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
		return undefined;
	}
	return rel;
}

/** 判定相对路径是否落在 scope 内（文件本身或目录前缀） */
function isInScope(rel: string, scopeRel?: string): boolean {
	if (!scopeRel) {
		return true;
	}
	return rel === scopeRel || rel.startsWith(`${scopeRel}/`);
}

/** 人类可读字节数 */
function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes}B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/** 并发调度：每个 worker 依次取任务，settle 在完成序回调 */
async function dispatch<J extends { request: FindJudgeRequest }>(
	jobs: readonly J[],
	judge: FindJudge,
	signal: AbortSignal,
	settle: (job: J, outcome: { ok: true; answers: Record<string, number> } | { ok: false; error: unknown }) => void,
): Promise<void> {
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < jobs.length) {
			throwIfAborted(signal);
			const job = jobs[next];
			next += 1;
			if (!job) {
				return;
			}
			try {
				const answers = await untilAborted(signal, () => judge.judge(job.request, signal));
				settle(job, { ok: true, answers });
			} catch (error) {
				// info 中止不是判官失败：向上抛出，让调用方区分取消/截止
				if (signal.aborted) {
					throw error;
				}
				settle(job, { ok: false, error });
			}
		}
	};
	// info 等待所有 worker 停下再抛：遗留判官结果不得在返回后改写统计
	const settled = await Promise.allSettled(
		Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker),
	);
	const stopped = settled.find((result) => result.status === 'rejected');
	if (stopped && stopped.status === 'rejected') {
		throw stopped.reason;
	}
}

/** 记录失败消息（去重、限长） */
function pushFailure(stats: FindCascadeStats, message: string): void {
	if (stats.failures.length < FAILURES_KEPT && !stats.failures.includes(message)) {
		stats.failures.push(message);
	}
}

/** 为候选补齐文件大小（只 stat 前 128 个候选） */
async function withSizes(
	root: string,
	candidates: ReadonlyArray<{ rel: string; score: number }>,
): Promise<Array<FindFileEntry & { score: number }>> {
	const fs = await import('node:fs/promises');
	return Promise.all(
		candidates.map(async (candidate) => {
			const abs = path.resolve(root, candidate.rel);
			let size = 0;
			try {
				size = (await fs.stat(abs)).size;
			} catch {
				size = 0;
			}
			return { rel: candidate.rel, path: abs, size, score: candidate.score };
		}),
	);
}

/** 渲染模型可见报告（与 find 工具输出同结构） */
function renderCascadeText(args: {
	query: string;
	hits: readonly FindCascadeHit[];
	coverage: FindCoverage;
	stats: FindCascadeStats;
	threshold: number;
	timeout?: FindTimeout;
	totalHits?: number;
}): string {
	const out: string[] = [];
	const where = '';
	if (args.coverage === 'unavailable') {
		out.push(
			`find unavailable for "${args.query}"${where}: all judge requests failed, nothing was judged. This is not evidence of absence; use grep.`,
		);
	} else if (args.hits.length === 0) {
		out.push(`no hits for "${args.query}"${where} (τ ${args.threshold.toFixed(2)})`);
	} else {
		out.push(
			`${args.hits.length} hit(s) for "${args.query}"${where} (τ ${args.threshold.toFixed(2)}), strongest first`,
		);
	}
	if (args.timeout) {
		out.push(
			`partial: timed out with ${args.timeout.verified} of ${args.timeout.passages} passages verified; unverified files may still match. Narrow the query or raise the timeout.`,
		);
	}
	if (args.coverage === 'partial') {
		out.push(
			`partial: ${args.stats.failed} of ${args.stats.requests} judge requests failed; unjudged files may still match`,
		);
	}
	if (args.hits.length > 0) {
		out.push('');
	}
	for (const hit of args.hits) {
		out.push(
			`${hit.rel}  ${hit.contentScore.toFixed(2)}  ${hit.linesSeen} lines judged${hit.truncated ? ', partial' : ''}`,
		);
		for (const range of hit.ranges) {
			const span = range.start === range.end ? String(range.start) : `${range.start}-${range.end}`;
			out.push(`  ${hit.rel}:${span}  ${range.p.toFixed(2)}  ${range.snippet}`);
		}
	}
	// 命中被截断时在页脚统计前给出结果数提示
	if (args.totalHits !== undefined && args.totalHits > args.hits.length) {
		out.push('', `(showing first ${args.hits.length} hits of ${args.totalHits}; narrow the query or raise max_results)`);
	}
	out.push(
		'',
		`listed ${args.stats.listed} · judged ${args.stats.judged} · read ${args.stats.filesRead} files (${formatBytes(args.stats.fileBytes)}) · ${args.stats.requests} requests${args.stats.unanswered > 0 ? ` · ${args.stats.unanswered} unanswered` : ''} · ${args.stats.elapsedMs}ms`,
	);
	if (args.stats.failures.length > 0) {
		out.push('failures:', ...args.stats.failures.map((failure) => `  ${failure}`));
	}
	return out.join('\n');
}

/**
 * 运行 find 级联。
 * @param options 级联选项（judge 必须存在；失败由请求级 catch 降级）
 */
export async function runFindCascade(options: FindCascadeOptions): Promise<FindCascadeResult> {
	const startedAt = Date.now();
	const timeout = AbortSignal.timeout(FIND_TIMEOUT_MS);
	const deadline = options.deadline ?? timeout;
	const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
	const threshold = options.threshold ?? THRESHOLD;
	const stats: FindCascadeStats = {
		listed: 0,
		requests: 0,
		failed: 0,
		unanswered: 0,
		judged: 0,
		filesRead: 0,
		fileBytes: 0,
		windowsJudged: 0,
		windowsPruned: 0,
		mapCards: 0,
		elapsedMs: 0,
		failures: [],
	};
	// info 在线 chat 判官（text）逐行回答且有网络延迟：缩小批次/候选/读取窗口，
	// info 保持四阶段结构不变；native judge 仍走默认常量。
	const isTextJudge = options.judge.kind === 'text';
	const nameBatchSize = isTextJudge ? 8 : NAME_BATCH;
	const candidateLimit = isTextJudge ? 48 : CANDIDATES;
	const filesLimit = isTextJudge ? 8 : FILES;
	const windowsLimit = isTextJudge ? 8 : WINDOWS;
	const sketchCardsMax = isTextJudge ? 8 : SKETCH_CARDS_MAX;
	const keywords = findKeywords(options.query, options.extraKeywords);
	const scopeRel = resolveScopeRel(options.root, options.scopePath);
	const entries = (await listFindFiles(options.root)).filter((entry) => isInScope(entry.rel, scopeRel));
	stats.listed = entries.length;
	const index = await grepIndex(options.root, keywords, options.searchSettings, signal);
	const scopedCounts = new Map(
		[...index.perFileKw].filter(([rel]) => isInScope(rel, scopeRel)),
	);
	const filesScanned = Math.max(index.filesScanned, scopedCounts.size);
	const weights = findIdf({ keywords, perFileCounts: scopedCounts, filesScanned });
	const scored = rankFindFiles({
		keywords,
		perFileCounts: scopedCounts,
		filesScanned,
		limit: entries.length,
	});
	const scoredRels = new Set(scored.map((candidate) => candidate.rel));
	const fillers = entries.filter((entry) => !scoredRels.has(entry.rel));
	const candidates = [...scored, ...fillers.map((entry) => ({ rel: entry.rel, score: 0 }))].slice(
		0,
		candidateLimit,
	);
	const sized = await withSizes(options.root, candidates);
	const entryByRel = new Map(entries.map((entry) => [entry.rel, entry]));

	// Wave 1: 文件名判官
	const nameScore = new Map<string, number | undefined>();
	const nameJobs = chunks(sized, nameBatchSize).map((batch) => ({
		batch,
		request: nameBatch(
			path.basename(options.root),
			options.query,
			batch.map((entry, indexKey) => ({ ...entry, index: indexKey })),
		),
	}));
	options.onProgress?.(`filename ranking 0/${sized.length}`);
	let named = 0;
	await dispatch(nameJobs, options.judge, signal, (job, outcome) => {
		stats.requests += 1;
		named += job.batch.length;
		if (!outcome.ok) {
			stats.failed += 1;
			pushFailure(stats, `filenames: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}`);
		} else if (Object.keys(outcome.answers).length === 0) {
			// info 整批 0 回答视为失败：文本判官不按格式作答时不把“未判”当负例
			stats.failed += 1;
			pushFailure(stats, 'filenames: judge returned no parseable answers');
		} else {
			job.batch.forEach((entry, key) => {
				const score = outcome.answers[entryKey(key)];
				nameScore.set(entry.rel, score);
				if (score === undefined) {
					stats.unanswered += 1;
				} else {
					stats.judged += 1;
				}
			});
		}
		options.onProgress?.(`filename ranking ${named}/${sized.length}`);
	});

	// 选文件：前 2 个词法候选恒读，其余按文件名判官分再按词法分
	const selected: Array<{ rel: string; score: number }> = sized.slice(0, Math.min(filesLimit, 2));
	const sortedByJudge = [...sized].sort(
		(a, b) => (nameScore.get(b.rel) ?? 0) - (nameScore.get(a.rel) ?? 0) || b.score - a.score,
	);
	for (const candidate of sortedByJudge) {
		if (selected.length >= filesLimit) {
			break;
		}
		if (!selected.some((entry) => entry.rel === candidate.rel)) {
			selected.push(candidate);
		}
	}
	options.onProgress?.(`reading ${selected.length} files`);
	const plans = (
		await Promise.all(
			selected.map(async (candidate): Promise<FilePlan | undefined> => {
				try {
					const entry = entryByRel.get(candidate.rel) ?? {
						rel: candidate.rel,
						path: path.resolve(options.root, candidate.rel),
						size: 0,
					};
					const read = await readTextPrefix({ absPath: entry.path, maxBytes: READ_LIMIT });
					if (!read) {
						return undefined;
					}
					const passages = selectFindWindows({
						windows: findWindows({
							text: read.text,
							windowBytes: WINDOW_BYTES,
							keywords,
							weights,
						}),
						limit: windowsLimit,
					});
					if (passages.length === 0) {
						return undefined;
					}
					return {
						entry,
						total: splitFindLines(read.text).length,
						truncated: read.truncated,
						passages,
					};
				} catch (error) {
					pushFailure(stats, `read ${candidate.rel}: ${error instanceof Error ? error.message : String(error)}`);
					return undefined;
				}
			}),
		)
	).filter((plan): plan is FilePlan => plan !== undefined);

	// Wave 2: 草图判官
	const cards: Array<{ plan: number; passage: number }> = [];
	plans.forEach((plan, planIndex) => {
		plan.passages.forEach((_, passageIndex) => cards.push({ plan: planIndex, passage: passageIndex }));
	});
	const sketchBatchSize = Math.min(
		sketchCardsMax,
		Math.max(1, Math.floor(SKETCH_STATE_BYTES / SKETCH_BYTES)),
	);
	const sketchJobs = chunks(cards, sketchBatchSize).map((batch) => {
		const sketchCards: FindSketchCard[] = batch.map(({ plan, passage }) => {
			const target = plans[plan]?.passages[passage];
			return {
				fileKey: `f${plan}`,
				rel: plans[plan]?.entry.rel ?? '',
				sketch: target ? sketch(target, keywords, weights, SKETCH_BYTES) : '',
			};
		});
		return { batch, request: sketchBatch(options.query, sketchCards) };
	});
	stats.mapCards += cards.length;
	options.onProgress?.(`scoring ${cards.length} passage sketches across ${plans.length} files`);
	const sketchCandidates: Array<{ plan: number; passage: number; score: number }> = [];
	await dispatch(sketchJobs, options.judge, signal, (job, outcome) => {
		stats.requests += 1;
		if (!outcome.ok) {
			stats.failed += 1;
			pushFailure(stats, `sketches: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}`);
		} else if (Object.keys(outcome.answers).length === 0) {
			stats.failed += 1;
			pushFailure(stats, 'sketches: judge returned no parseable answers');
		}
		job.batch.forEach(({ plan, passage }, key) => {
			const score = outcome.ok ? outcome.answers[passageKey(key)] : undefined;
			if (score === undefined && outcome.ok) {
				stats.unanswered += 1;
			}
			// info text 判官未答即跳过（不能把未判当正例）；native 失败视为未知，不否定
			if (score === undefined && isTextJudge) {
				return;
			}
			sketchCandidates.push({ plan, passage, score: score ?? 1 });
		});
	});
	sketchCandidates.sort(
		(a, b) =>
			b.score - a.score ||
			(plans[b.plan]?.passages[b.passage]?.score ?? 0) - (plans[a.plan]?.passages[a.passage]?.score ?? 0) ||
			(plans[a.plan]?.entry.rel ?? '').localeCompare(plans[b.plan]?.entry.rel ?? '') ||
			(plans[a.plan]?.passages[a.passage]?.start ?? 0) - (plans[b.plan]?.passages[b.passage]?.start ?? 0),
	);
	const survivors = sketchCandidates.filter((candidate) => candidate.score >= CUTOFF).slice(0, FULL_LIMIT);
	stats.windowsPruned += cards.length - survivors.length;
	const chosen = new Map<number, number[]>();
	for (const { plan, passage } of survivors) {
		const list = chosen.get(plan);
		if (list) {
			list.push(passage);
		} else {
			chosen.set(plan, [passage]);
		}
	}

	// Wave 3: 完整片段验证
	const verifyJobs: Array<{ plan: number; passages: FindWindow[]; request: FindJudgeRequest }> = [];
	for (const planIndex of [...chosen.keys()].sort((a, b) => a - b)) {
		const plan = plans[planIndex];
		if (!plan) {
			continue;
		}
		const passageIndexes = (chosen.get(planIndex) ?? []).sort((a, b) => a - b);
		const verifyBatchSize = Math.max(1, Math.floor(VERIFY_STATE_BYTES / WINDOW_BYTES));
		for (const group of chunks(passageIndexes, verifyBatchSize)) {
			const passages = group
				.map((passageIndex) => plan.passages[passageIndex])
				.filter((passage): passage is FindWindow => passage !== undefined);
			verifyJobs.push({ plan: planIndex, passages, request: passageBatch(options.query, plan.entry.rel, passages) });
		}
	}
	options.onProgress?.(`verifying ${survivors.length} passages in ${chosen.size} files`);
	const results = new Map<number, { score: number; heat: FindHeatRange[]; lines: number; bytes: number }>();
	// 截止时间切断验证时保留已验证命中；调用方取消或更早阶段中止仍向上抛出
	let timeoutInfo: FindTimeout | undefined;
	try {
		await dispatch(verifyJobs, options.judge, signal, (job, outcome) => {
			stats.requests += 1;
			if (!outcome.ok) {
				stats.failed += 1;
				pushFailure(stats, `verification: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}`);
				return;
			}
			if (Object.keys(outcome.answers).length === 0) {
				stats.failed += 1;
				pushFailure(stats, 'verification: judge returned no parseable answers');
				return;
			}
			let entry = results.get(job.plan);
			if (!entry) {
				entry = { score: 0, heat: [], lines: 0, bytes: 0 };
				results.set(job.plan, entry);
			}
			job.passages.forEach((passage, key) => {
				const score = outcome.answers[passageKey(key)];
				if (score === undefined) {
					stats.unanswered += 1;
					return;
				}
				const text = plainContent(passage);
				entry.score = Math.max(entry.score, score);
				entry.heat.push({
					start: passage.start,
					end: passage.end,
					p: score,
					snippet: firstLineSnippet(passage),
				});
				entry.lines += passage.end - passage.start + 1;
				entry.bytes += Buffer.byteLength(text);
				stats.windowsJudged += 1;
			});
		});
	} catch (error) {
		if (!deadline.aborted || options.signal?.aborted) {
			throw error;
		}
		timeoutInfo = { verified: stats.windowsJudged, passages: survivors.length };
	}

	const hits: FindCascadeHit[] = [];
	for (const [planIndex, entry] of results) {
		const plan = plans[planIndex];
		if (!plan) {
			continue;
		}
		stats.filesRead += 1;
		stats.fileBytes += entry.bytes;
		if (entry.score < threshold) {
			continue;
		}
		hits.push({
			rel: plan.entry.rel,
			nameScore: nameScore.get(plan.entry.rel),
			contentScore: entry.score,
			ranges: mergeHeat(entry.heat, threshold),
			linesSeen: entry.lines,
			truncated: plan.truncated || entry.lines < plan.total,
		});
	}
	stats.filesRead += plans.length - results.size;
	stats.elapsedMs = Date.now() - startedAt;
	hits.sort((a, b) => b.contentScore - a.contentScore);
	// 截断前命中总数（供调用方判断结果数截断）
	const totalHits = hits.length;
	// 按 max_results 截断展示命中（缺省不截断）
	const shownHits =
		options.maxResults === undefined
			? hits
			: hits.slice(0, Math.max(0, Math.floor(options.maxResults)));
	const coverage: FindCoverage =
		stats.failed === 0 && !timeoutInfo
			? 'complete'
			: stats.failed === stats.requests && !timeoutInfo
				? 'unavailable'
				: 'partial';
	const text = renderCascadeText({
		query: options.query,
		hits: shownHits,
		coverage,
		stats,
		threshold,
		...(timeoutInfo ? { timeout: timeoutInfo } : {}),
		totalHits,
	});
	return {
		hits: shownHits,
		totalHits,
		coverage,
		threshold,
		keywords,
		stats,
		...(timeoutInfo ? { timeout: timeoutInfo } : {}),
		text,
	};
}

/** 导出常量供测试/设置展示 */
export const FIND_CASCADE_LIMITS = {
	CANDIDATES,
	FILES,
	PARALLEL,
	FIND_TIMEOUT_MS,
	THRESHOLD,
	CUTOFF,
} as const;




