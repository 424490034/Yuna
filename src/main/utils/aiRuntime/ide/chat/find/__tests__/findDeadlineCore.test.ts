/**
 * find 截止语义：deadline 与调用方取消分离。
 * 截止切断验证时返回部分命中与 verified/passages 计数；调用方取消必须拒绝；
 * 一个命中都没验证到才报错，且迟到判官结果不得改写已返回统计。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runFind } from '../../tools/findToolCore';
import { runFindCascade } from '../findCascadeCore';
import type { FindJudge } from '../findJudgeRunner';
import type { FindJudgeRequest } from '../findQuestionCore';
import { DEFAULT_SEARCH_SETTINGS } from '../../../../../../../shared/ide/searchSettings';

jest.setTimeout(30_000);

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

/** 建临时工作区 */
function makeWorkspace(): string {
	return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'find-deadline-'));
}

/** 写文件（自动建父目录） */
function write(root: string, rel: string, content: string): void {
	const abs = path.join(root, rel);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	fs.writeFileSync(abs, content, 'utf-8');
}

/** 等待一个事件循环轮次 */
function tick(): Promise<void> {
	return new Promise((resolve) => setImmediate(resolve));
}

/** 手工 deferred */
function deferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve!: () => void;
	const promise = new Promise<void>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

/** 全部问题判命中 */
function allPass(request: FindJudgeRequest): Record<string, number> {
	const answers: Record<string, number> = {};
	for (const key of Object.keys(request.questions)) {
		answers[key] = 1;
	}
	return answers;
}

/** 建含三个候选文件的临时工作区 */
function seedWorkspace(): string {
	const root = makeWorkspace();
	write(root, 'a.ts', 'export function refreshToken() { return 1; }\n');
	write(root, 'b.ts', 'export function renewToken() { return 2; }\n');
	write(root, 'c.ts', 'export function rotateToken() { return 3; }\n');
	return root;
}

describe('find 截止返回', () => {
	/** 当前临时工作区 */
	let root = '';

	beforeEach(() => {
		root = seedWorkspace();
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('验证阶段截止：返回已验证命中、partial 与计数，迟到判官不改统计', async () => {
		const deadline = new AbortController();
		const late = deferred();
		let aVerified = false;
		const judge: FindJudge = {
			kind: 'native',
			label: 'deadline',
			async judge(request) {
				if (request.state.file === undefined) {
					return allPass(request);
				}
				if (request.state.file === 'a.ts') {
					aVerified = true;
					return allPass(request);
				}
				if (request.state.file === 'b.ts') {
					while (!aVerified) await tick();
					for (let i = 0; i < 5; i += 1) await tick();
					deadline.abort(new Error('deadline'));
					await late.promise;
					return allPass(request);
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
		expect(result.timeout).toBeDefined();
		expect(result.timeout?.verified).toBeGreaterThanOrEqual(1);
		expect(result.timeout?.passages).toBeGreaterThanOrEqual(result.timeout?.verified ?? 0);
		expect(result.coverage).toBe('partial');
		expect(result.hits.map((hit) => hit.rel)).toContain('a.ts');
		const stats = structuredClone(result.stats);
		late.resolve();
		await tick();
		await tick();
		expect(result.stats).toEqual(stats);
	});

	it('调用方取消与截止同时发生：按调用方取消拒绝，不报超时', async () => {
		const caller = new AbortController();
		const deadline = new AbortController();
		const judge: FindJudge = {
			kind: 'native',
			label: 'caller',
			async judge(request) {
				if (request.state.file === undefined) {
					return allPass(request);
				}
				caller.abort(new Error('caller-cancel'));
				deadline.abort(new Error('deadline'));
				await tick();
				return allPass(request);
			},
		};
		await expect(
			runFindCascade({
				root,
				query: 'token refresh',
				extraKeywords: ['token'],
				searchSettings: DEFAULT_SEARCH_SETTINGS,
				judge,
				signal: caller.signal,
				deadline: deadline.signal,
			}),
		).rejects.toThrow('caller-cancel');
	});

	it('截止前一个命中都没验证到：runFind 报错而不是静默返回空结果', async () => {
		const deadline = new AbortController();
		const realTimeout = AbortSignal.timeout.bind(AbortSignal);
		const timeoutSpy = jest
			.spyOn(AbortSignal, 'timeout')
			.mockImplementation((ms: number) => (ms === 1234 ? deadline.signal : realTimeout(ms)));
		try {
			const judge: FindJudge = {
				kind: 'native',
				label: 'early',
				async judge(request) {
					deadline.abort(new Error('deadline'));
					await tick();
					return allPass(request);
				},
			};
			await expect(
				runFind({
					root,
					query: 'token refresh',
					extraKeywords: ['token'],
					judge,
					timeoutMs: 1234,
				}),
			).rejects.toThrow(/before any hit was verified/);
		} finally {
			timeoutSpy.mockRestore();
		}
	});

	it('调用方取消贯穿 runFind：沿用取消原因而不是超时文案', async () => {
		const caller = new AbortController();
		const judge: FindJudge = {
			kind: 'native',
			label: 'caller',
			async judge(request) {
				caller.abort(new Error('caller-cancel'));
				await tick();
				return allPass(request);
			},
		};
		await expect(
			runFind({
				root,
				query: 'token refresh',
				extraKeywords: ['token'],
				judge,
				signal: caller.signal,
			}),
		).rejects.toThrow('caller-cancel');
	});
});
