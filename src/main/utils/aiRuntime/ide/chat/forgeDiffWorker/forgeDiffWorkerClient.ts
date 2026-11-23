/**
 * forgeDiffWorkerClient — forge diff 解析/缓存写入 worker 客户端。
 *
 * 设计：
 * - 大 diff（默认 ≥160k 字符或文件来源）才切到独立线程，避免小 diff 承受线程启动开销；
 * - worker 内解析并写回缓存行，主线程只接收文件切片；
 * - 入口产物缺失/线程失败/写入失败时回退同进程解析 + 主进程连接写回，保证功能可用；
 * - 首次线程失败后标记不可用，避免反复拉起崩溃线程。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';

import { parseUnifiedDiffFiles, type ForgeDiffFile } from '../ideForgeDiffParseCore';
import { persistForgeViewRowAtPath } from '../ideForgeCacheSqliteCore';
import {
	FORGE_DIFF_WORKER_ENTRY_FILE,
	FORGE_DIFF_WORKER_THRESHOLD_CHARS,
	type ForgeDiffWorkerCacheWrite,
	type ForgeDiffWorkerData,
	type ForgeDiffWorkerMessage,
	type ForgeDiffWorkerSource,
} from './forgeDiffWorkerProtocol';

// info 解析请求：来源 + 可选缓存写回 + 同进程写回注入（测试/主进程连接）
export interface ParseForgeDiffRequest {
	/** diff 来源 */
	source: ForgeDiffWorkerSource;
	/** 可选：worker 内写回的缓存行 */
	cacheWrite?: ForgeDiffWorkerCacheWrite;
	/** 同进程写回（主进程连接优先；缺省新开连接写） */
	inlinePersist?: (payloadJson: string, rendered: string, cacheWrite: ForgeDiffWorkerCacheWrite) => boolean;
	/** 测试/调用方覆盖 worker 阈值 */
	thresholdChars?: number;
}

/** 解析结果 */
export interface ParseForgeDiffOutcome {
	/** 文件切片清单 */
	files: ForgeDiffFile[];
	/** 缓存行是否已写入（无 cacheWrite 时 false） */
	wrote: boolean;
	/** 是否由 worker 完成解析 */
	usedWorker: boolean;
	/** 解析对应的 unified diff 原文（供渲染与快照） */
	rendered: string;
}

/** 测试注入的 worker 入口路径（null 恢复默认产物解析） */
let workerEntryOverride: string | null = null;

/** worker 是否已判定不可用（首次失败后回退同进程） */
let workerUnavailable = false;

/** 测试注入的同进程写回（null 恢复默认） */
let inlinePersistOverride: ParseForgeDiffRequest['inlinePersist'] | null = null;

/**
 * 解析 worker 入口产物（主进程 bundle 同目录或上一级）。
 * @returns 入口路径；不存在时返回 null
 */
export function resolveForgeDiffWorkerEntryPath(): string | null {
	// info 测试注入优先：直接使用指定入口（存在即用）
	if (workerEntryOverride && existsSync(workerEntryOverride)) {
		return workerEntryOverride;
	}
	const direct = path.join(__dirname, FORGE_DIFF_WORKER_ENTRY_FILE);
	if (existsSync(direct)) {
		return direct;
	}
	const parent = path.join(__dirname, '..', FORGE_DIFF_WORKER_ENTRY_FILE);
	return existsSync(parent) ? parent : null;
}

/**
 * 读取来源文本（文件来源一次性读取；调用方保证已落盘）。
 * @param source diff 来源
 * @returns unified diff 文本
 */
function readSource(source: ForgeDiffWorkerSource): string {
	if (source.kind === 'text') return source.text;
	return readFileSync(source.filePath, 'utf8');
}

/**
 * 来源字符/字节规模（用于阈值判定；文件来源取 stat 大小）。
 * @param source diff 来源
 * @returns 规模值；不可探测时 0
 */
function sourceSize(source: ForgeDiffWorkerSource): number {
	if (source.kind === 'text') return source.text.length;
	try {
		return statSync(source.filePath).size;
	} catch {
		return 0;
	}
}

/** 线程内解析并写回 */
function runOnWorker(entry: string, data: ForgeDiffWorkerData): Promise<ForgeDiffWorkerMessage> {
	return new Promise<ForgeDiffWorkerMessage>((resolve, reject) => {
		const worker = new Worker(entry, { workerData: data });
		/** 是否已结算 */
		let settled = false;
		/** 结算并终止线程 */
		const settle = (fn: () => void): void => {
			if (settled) return;
			settled = true;
			void worker.terminate().catch(() => undefined);
			fn();
		};
		worker.once('message', (message: ForgeDiffWorkerMessage) => settle(() => resolve(message)));
		worker.once('error', (error) => settle(() => reject(error)));
		worker.once('exit', (code) => {
			if (!settled) settle(() => reject(new Error(`forge diff worker 退出，code=${code}`)));
		});
	});
}

/** 同进程写回请求 */
interface PersistInlineRequest {
	/** 缓存行描述 */
	cacheWrite: ForgeDiffWorkerCacheWrite;
	/** 已序列化负载 */
	payloadJson: string;
	/** 渲染正文 */
	rendered: string;
	/** 注入写回（主进程连接优先；缺省新开连接写） */
	injected: ParseForgeDiffRequest['inlinePersist'];
}

/**
 * 同进程写回（注入优先；缺省新开连接写）。
 * @param request 写回请求
 * @returns 是否写入成功
 */
function persistInline(request: PersistInlineRequest): boolean {
	const { cacheWrite, payloadJson, rendered, injected } = request;
	const persist = injected ?? inlinePersistOverride;
	if (persist) return persist(payloadJson, rendered, cacheWrite);
	return persistForgeViewRowAtPath(cacheWrite.dbPath, {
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

/**
 * 解析 diff（大对象走 worker 并写回；否则同进程解析 + 写回）。
 * @param request 解析请求
 * @returns 解析结果
 */
export async function parseAndPersistForgeDiff(request: ParseForgeDiffRequest): Promise<ParseForgeDiffOutcome> {
	const threshold = request.thresholdChars ?? FORGE_DIFF_WORKER_THRESHOLD_CHARS;
	const size = sourceSize(request.source);
	/** 同进程解析 + 写回 */
	const inline = (): ParseForgeDiffOutcome => {
		const rendered = readSource(request.source);
		const files = parseUnifiedDiffFiles(rendered);
		let wrote = false;
		if (request.cacheWrite) {
			wrote = persistInline({
				cacheWrite: request.cacheWrite,
				payloadJson: JSON.stringify(files),
				rendered,
				injected: request.inlinePersist,
			});
		}
		return { files, wrote, usedWorker: false, rendered };
	};
	// info 小 diff 或线程已判定不可用：直接同进程
	if (size < threshold || workerUnavailable) {
		return inline();
	}
	const entry = resolveForgeDiffWorkerEntryPath();
	if (!entry) {
		return inline();
	}
	try {
		const message = await runOnWorker(entry, {
			source: request.source,
			...(request.cacheWrite ? { cacheWrite: request.cacheWrite } : {}),
		});
		if (!message.ok) throw new Error(message.error);
		const rendered = readSource(request.source);
		let wrote = message.wrote;
		// info worker 写回失败（原生模块/锁竞争）：同进程写回兜底
		if (request.cacheWrite && !wrote) {
			wrote = persistInline({
				cacheWrite: request.cacheWrite,
				payloadJson: JSON.stringify(message.files),
				rendered,
				injected: request.inlinePersist,
			});
		}
		return { files: message.files, wrote, usedWorker: true, rendered };
	} catch {
		// info 线程失败（产物损坏/模块缺失）后永久回退同进程，避免反复拉起崩溃线程
		workerUnavailable = true;
		return inline();
	}
}

/** 测试注入 worker 入口（null 恢复默认产物解析） */
export function overrideForgeDiffWorkerEntryForTest(entry: string | null): void {
	workerEntryOverride = entry;
	workerUnavailable = false;
}

/** 测试注入同进程写回（null 恢复默认新开连接写） */
export function overrideForgeDiffInlinePersistForTest(
	persist: ParseForgeDiffRequest['inlinePersist'] | null,
): void {
	inlinePersistOverride = persist;
}
