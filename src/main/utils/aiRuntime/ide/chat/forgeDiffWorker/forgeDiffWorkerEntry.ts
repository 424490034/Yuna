/**
 * forgeDiffWorkerEntry — forge diff 解析/缓存写入 worker 入口（独立线程）。
 *
 * 一次启动只处理一份 diff；主线程在失败时回退同进程解析，
 * 因此这里不持有跨请求状态，避免旧任务污染新查询。
 */
import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';

import { parseUnifiedDiffFiles } from '../ideForgeDiffParseCore';
import { persistForgeViewRowAtPath } from '../ideForgeCacheSqliteCore';
import type { ForgeDiffWorkerData, ForgeDiffWorkerMessage } from './forgeDiffWorkerProtocol';

/** worker 端口（非 worker 线程时为 null） */
const port = parentPort;

if (!port) {
	throw new Error('forgeDiffWorkerEntry 必须在 worker_threads 中运行');
}

/**
 * 读取来源文本（文件来源由 worker 自行读取，避免大字符串结构化克隆）。
 * @param data worker 启动数据
 * @returns unified diff 文本
 */
function readSource(data: ForgeDiffWorkerData): string {
	if (data.source.kind === 'text') return data.source.text;
	return readFileSync(data.source.filePath, 'utf8');
}

/**
 * 解析一次并按需写回缓存行。
 * @param data worker 启动数据
 */
function handle(data: ForgeDiffWorkerData): void {
	try {
		const rendered = readSource(data);
		const files = parseUnifiedDiffFiles(rendered);
		let wrote = false;
		if (data.cacheWrite) {
			wrote = persistForgeViewRowAtPath(data.cacheWrite.dbPath, {
				authKey: data.cacheWrite.authKey,
				repo: data.cacheWrite.repo,
				kind: data.cacheWrite.kind,
				number: data.cacheWrite.number,
				includeComments: data.cacheWrite.includeComments,
				fetchedAt: data.cacheWrite.fetchedAt,
				payloadJson: JSON.stringify(files),
				rendered,
				...(data.cacheWrite.sourceUrl ? { sourceUrl: data.cacheWrite.sourceUrl } : {}),
			});
		}
		const message: ForgeDiffWorkerMessage = { ok: true, files, wrote, renderedLength: rendered.length };
		port?.postMessage(message);
	} catch (error) {
		const message: ForgeDiffWorkerMessage = {
			ok: false,
			error: error instanceof Error ? error.message : String(error),
		};
		port?.postMessage(message);
	}
}

handle(workerData as ForgeDiffWorkerData);
