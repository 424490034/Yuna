/**
 * 工具/检索端到端验收：S1 长任务缓存与 S4 压缩场景下的首结果延迟、token 节省、
 * 截断投影写回拒绝，以及 find 截止时返回 partial 证据。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runFindCascade } from '../findCascadeCore';
import type { FindJudge } from '../findJudgeRunner';
import { walkWorkspace, type WalkDirEntry, type WalkIo } from '../../workspaceWalkCore';
import { truncateToolOutput } from '../../toolOutputMetaCore';
import { estimateToolResultTokens } from '../../toolResultShapeCore';
import { guardReadSelectorWrite, guardWriteProjection } from '../../writeGuardCore';
import { DEFAULT_SEARCH_SETTINGS } from '../../../../../../../shared/ide/searchSettings';

jest.setTimeout(30_000);

// 测试环境补齐 AbortSignal.timeout / any（运行时不保证提供）
if (typeof AbortSignal.timeout !== 'function') {
	AbortSignal.timeout = (milliseconds: number): AbortSignal => {
		const controller = new AbortController();
		setTimeout(() => controller.abort(new Error(`timeout after ${milliseconds}ms`)), milliseconds);
		return controller.signal;
	};
}

if (typeof AbortSignal.any !== 'function') {
	AbortSignal.any = (signals: readonly AbortSignal[]): AbortSignal => {
		const controller = new AbortController();
		for (const signal of signals) {
			if (signal.aborted) {
				controller.abort(signal.reason);
				break;
			}
			signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
		}
		return controller.signal;
	};
}

/** 带延迟的内存 IO：验证首结果不必等待整轮遍历 */
function makeDelayedIo(tree: Record<string, WalkDirEntry[]>, delayMs: number): WalkIo {
	const norm = (target: string): string => target.replace(/\\/g, '/').replace(/\/+/g, '/');
	return {
		readdir: async (target) => {
			await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
			return tree[norm(target)] ?? [];
		},
		stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
		join: (...parts) => norm(parts.join('/')),
	};
}

/** 目录项 */
function dir(name: string): WalkDirEntry {
	return { name, isDirectory: true, isFile: false, isSymbolicLink: false };
}

/** 文件项 */
function file(name: string): WalkDirEntry {
	return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}

/** 构造临时工作区 */
function makeWorkspace(prefix: string): string {
	return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), prefix));
}

/** 写入文件（自动建目录） */
function write(root: string, rel: string, content: string): void {
	const abs = path.join(root, rel);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	fs.writeFileSync(abs, content, 'utf-8');
}

/** 全部条目命中的判定替身 */
function allPass(request: { questions: Record<string, unknown> }): Record<string, number> {
	const answers: Record<string, number> = {};
	for (const key of Object.keys(request.questions)) {
		answers[key] = 1;
	}
	return answers;
}

describe('S1 长任务检索：首结果延迟与 token 节省', () => {
	it('流式遍历首结果早于整轮完成，路径无重复', async () => {
		const tree: Record<string, WalkDirEntry[]> = {
			'/ws': Array.from({ length: 6 }, (_, index) => dir(`pkg${index}`)),
		};
		for (let index = 0; index < 6; index += 1) {
			tree[`/ws/pkg${index}`] = [file(`mod${index}.ts`), file(`mod${index}.ts`)];
		}
		const batches: string[] = [];
		let firstBatchAt = 0;
		const startedAt = Date.now();
		const entries = await walkWorkspace(
			'/ws',
			{
				includeDotDirs: false,
				ignoreDirs: [],
				maxFiles: 1000,
				followLinks: 'never',
				detail: 'minimal',
				order: 'path',
				readAhead: 'always',
				onEntries: (batch) => {
					if (firstBatchAt === 0) {
						firstBatchAt = Date.now();
					}
					batches.push(...batch.filter((entry) => entry.type === 'file').map((entry) => entry.rel));
				},
			},
			makeDelayedIo(tree, 12),
		);
		const elapsed = Date.now() - startedAt;
		const files = entries.filter((entry) => entry.type === 'file').map((entry) => entry.rel);
		expect(files).toHaveLength(6);
		expect(new Set(files).size).toBe(files.length);
		expect(batches).toEqual(files);
		expect(firstBatchAt).toBeGreaterThan(0);
		expect(firstBatchAt - startedAt).toBeLessThan(elapsed);
	});

	it('六轮大工具结果截断后 token 显著下降（S1/S4）', () => {
		const roundOutput = Array.from({ length: 600 }, (_, index) => `line ${index}: widget refresh token `).join('\n');
		let originalTokens = 0;
		let keptTokens = 0;
		for (let round = 0; round < 6; round += 1) {
			originalTokens += estimateToolResultTokens(roundOutput);
			const truncated = truncateToolOutput(roundOutput, 8_000, 'head');
			expect(truncated).not.toBeNull();
			keptTokens += estimateToolResultTokens(`${truncated!.body}\n${truncated!.notice}`);
		}
		expect(keptTokens).toBeLessThan(originalTokens * 0.5);
	});
});

describe('S4 压缩：截断投影写回拒绝', () => {
	it('分页/截断投影覆盖既有文件时被拒绝，完整内容可写', () => {
		const projection = [
			'export const first = 1;',
			'export const second = 2;',
			'[Showing lines 1-2 of 9. Use offset=3 to continue.]',
		].join('\n');
		const blocked = guardWriteProjection(projection, 500);
		expect(blocked.blocked).toBe(true);
		expect(blocked.reason).toContain('truncation/pagination marker');
		const complete = guardWriteProjection('export const first = 1;\nexport const second = 2;\n', 500);
		expect(complete.blocked).toBe(false);
	});

	it('read selector 被当作文件路径写入时被拒绝', () => {
		expect(guardReadSelectorWrite('a.ts:1-2', false).blocked).toBe(true);
		expect(guardReadSelectorWrite('a.ts:1-2', true).blocked).toBe(false);
	});
});

describe('S1/S4 find 截止', () => {
	/** 临时工作区 */
	let root = '';

	beforeEach(() => {
		root = makeWorkspace('omp-t9-find-');
		write(root, 'a.ts', 'export function refreshToken() { return 1; }\n');
		write(root, 'b.ts', 'export function renewToken() { return 2; }\n');
		write(root, 'c.ts', 'export function rotateToken() { return 3; }\n');
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('验证阶段截止时返回 partial 与已验证片段统计', async () => {
		const deadline = new AbortController();
		const judge: FindJudge = {
			kind: 'native',
			label: 'deadline',
			async judge(request) {
				if (request.state.file !== undefined) {
					const reason = new Error('deadline');
					deadline.abort(reason);
					throw reason;
				}
				return allPass(request);
			},
		};
		const result = await runFindCascade({
			root,
			query: 'token refresh',
			extraKeywords: ['token'],
			searchSettings: DEFAULT_SEARCH_SETTINGS,
			judge,
			deadline: deadline.signal,
		});
		expect(result.coverage).toBe('partial');
		expect(result.timeout).toBeDefined();
		expect(result.timeout?.passages).toBeGreaterThan(0);
		expect(result.timeout?.verified).toBeLessThanOrEqual(result.timeout?.passages ?? 0);
		expect(result.text).toContain('partial: timed out');
	});
});
