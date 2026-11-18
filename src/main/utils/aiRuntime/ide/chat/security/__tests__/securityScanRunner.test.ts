/**
 * 安全扫描运行核心测试：preflight 形状 / start 落库 / status-cancel 状态机 / validate 写回。
 *
 * 子代理以可控替身注入，不真实调用模型；扫描存储使用临时目录真实落盘。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { resetSecurityScanOperations } from '../operationsCore';
import { buildSecurityScanPreflight } from '../preflightCore';
import {
	cancelSecurityScan,
	getSecurityScanStatus,
	validateSecurityScanFinding,
} from '../inspectCore';
import { startSecurityScan } from '../startCore';
import { createSecurityScanStoreAdapter } from '../storeAdapter';
import { normalizeSecurityScanTarget } from '../targetCore';
import type {
	SecurityScanSubagentProgress,
	SecurityScanSubagentWaitResult,
	SecurityScanToolDeps,
} from '../types';

/** 可手动结算的等待替身 */
interface DeferredWait {
	/** 等待 Promise */
	promise: Promise<SecurityScanSubagentWaitResult>;
	/** 结算等待 */
	resolve: (value: SecurityScanSubagentWaitResult) => void;
}

/**
 * 创建可结算等待替身。
 * @returns 等待替身
 */
function createDeferredWait(): DeferredWait {
	let resolve: (value: SecurityScanSubagentWaitResult) => void = () => undefined;
	const promise = new Promise<SecurityScanSubagentWaitResult>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

/** 完成输出（一条 P0 发现） */
const COMPLETED_OUTPUT = JSON.stringify({
	coverage_summary: 'src 目录',
	findings: [
		{
			title: '命令注入',
			body: '用户输入被拼进 shell 命令',
			priority: 0,
			confidence: 0.9,
			file_path: 'src/a.ts',
			line_start: 10,
			line_end: 12,
		},
	],
});

/** 含越界发现的输出 */
const SCOPED_OUTPUT = JSON.stringify({
	coverage_summary: 'src 目录',
	findings: [
		{
			title: '范围内问题',
			body: '范围内',
			priority: 0,
			file_path: 'src/a.ts',
			line_start: 1,
		},
		{
			title: '绝对路径范围内问题',
			body: '绝对路径',
			priority: 0,
			file_path: 'D:/code/demo-project/src/c.ts',
			line_start: 3,
		},
		{
			title: '越界问题',
			body: '范围外',
			priority: 0,
			file_path: 'docs/b.md',
			line_start: 2,
		},
	],
});

/**
 * 清理临时扫描根目录。
 * 后台扫描收尾可能仍在写文件，Windows 递归删除会偶发 ENOTEMPTY/EPERM，
 * 使用有界重试（线性退避）等待写入结束后再删。
 * @param dir 待清理目录
 */
async function removeTempDir(dir: string): Promise<void> {
	await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

/** 轮询等待条件成立 */
async function waitFor<T>(
	read: () => Promise<T | null>,
	accept: (value: T) => boolean,
	timeoutMs = 2_000,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = await read();
		if (value && accept(value)) return value;
		if (Date.now() >= deadline) throw new Error('等待条件超时');
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

describe('securityScanRunner', () => {
	/** 临时扫描库根 */
	let storeRoot: string;
	/** 当前测试依赖 */
	let deps: SecurityScanToolDeps;
	/** 等待替身 */
	let wait: DeferredWait;

	beforeEach(async () => {
		resetSecurityScanOperations();
		storeRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'security-scan-runner-'));
		wait = createDeferredWait();
		deps = {
			workspaceRoot: 'D:/code/demo-project',
			store: createSecurityScanStoreAdapter(storeRoot),
			dispatchSubagent: jest.fn(async () => ({ ok: true, taskId: 'ta-42' })),
			waitSubagent: jest.fn(() => wait.promise),
			stopSubagent: jest.fn(async () => true),
		};
	});

	afterEach(async () => {
		await removeTempDir(storeRoot);
	});

	it('preflight 返回目标范围、已有扫描与可用规则', async () => {
		await deps.store.register({
			id: 'scan-existing',
			producer: 'p',
			status: 'completed',
			createdAt: '2026-01-01T00:00:00.000Z',
			findings: [],
		});
		const target = normalizeSecurityScanTarget({ kind: 'scoped_path', includePaths: ['src'] });
		const preflight = await buildSecurityScanPreflight(deps, target);
		expect(preflight.ready).toBe(true);
		expect(preflight.workspaceRoot).toBe('D:/code/demo-project');
		expect(preflight.target.includePaths).toEqual(['src']);
		expect(preflight.existingScans.map((scan) => scan.id)).toEqual(['scan-existing']);
		expect(preflight.rules.length).toBeGreaterThan(0);
		expect(preflight.agent).toEqual({ name: 'security-reviewer', available: true });
		expect(
			(await buildSecurityScanPreflight(deps, normalizeSecurityScanTarget({ kind: 'scoped_path' }))).ready,
		).toBe(false);
	});

	it('start 生成 scanId 并落 running 记录，后台完成后写回发现', async () => {
		const started = await startSecurityScan(deps, {
			target: normalizeSecurityScanTarget({ includePaths: ['src'] }),
		});
		expect(started.ok).toBe(true);
		expect(started.scanId).toMatch(/^scan-/);
		expect(started.operationId).toMatch(/^scanop-/);
		expect(deps.dispatchSubagent).toHaveBeenCalledTimes(1);
		const running = await getSecurityScanStatus(deps, { operationId: started.operationId });
		expect(running?.operation?.phase).toBe('running');
		expect(running?.scan.status).toBe('running');
		wait.resolve({ status: 'completed', output: COMPLETED_OUTPUT });
		const completed = await waitFor(
			() => getSecurityScanStatus(deps, { scanId: started.scanId }),
			(status) => status.scan.status === 'completed',
		);
		expect(completed.findings.total).toBe(1);
		expect(completed.findings.bySeverity.critical).toBe(1);
		expect(completed.findings.top[0]?.disposition).toBe('pending');
		const bundle = await deps.store.get(started.scanId ?? '');
		expect(bundle?.findings[0]?.fingerprint.length).toBeGreaterThan(0);
		expect(bundle?.findings[0]?.severity).toBe('critical');
		expect(bundle?.sarif).toBeDefined();
		expect(bundle?.report).toContain('命令注入');
	});

	it('cancel 切换到 cancelled 且后台迟到产出不翻转状态', async () => {
		const started = await startSecurityScan(deps, {
			target: normalizeSecurityScanTarget({}),
		});
		const cancelled = await cancelSecurityScan(deps, { operationId: started.operationId });
		expect(cancelled.cancelled).toBe(true);
		expect(cancelled.operation?.phase).toBe('cancelled');
		expect(deps.stopSubagent).toHaveBeenCalledWith('ta-42');
		expect((await deps.store.get(started.scanId ?? ''))?.meta.status).toBe('cancelled');
		wait.resolve({ status: 'completed', output: COMPLETED_OUTPUT });
		await new Promise((resolve) => setTimeout(resolve, 50));
		const status = await getSecurityScanStatus(deps, { scanId: started.scanId });
		expect(status?.scan.status).toBe('cancelled');
		expect(status?.operation?.phase).toBe('cancelled');
		expect((await cancelSecurityScan(deps, { operationId: started.operationId })).cancelled).toBe(false);
	});

	it('取消后进度回调不把运行阶段翻回 running', async () => {
		let progressCallback: ((progress: SecurityScanSubagentProgress) => void) | undefined;
		deps.waitSubagent = jest.fn((_taskId, onProgress) => {
			progressCallback = onProgress;
			return wait.promise;
		});
		const started = await startSecurityScan(deps, {
			target: normalizeSecurityScanTarget({}),
		});
		await cancelSecurityScan(deps, { operationId: started.operationId });
		progressCallback?.({ elapsedMs: 100, lastOutput: '迟到产出' });
		const status = await getSecurityScanStatus(deps, { operationId: started.operationId });
		expect(status?.operation?.phase).toBe('cancelled');
		expect(status?.progress).toBeUndefined();
		wait.resolve({ status: 'stopped' });
	});

	it('运行中写入进度与最近产出，status 透传进度字段', async () => {
		deps.waitSubagent = jest.fn((_taskId, onProgress) => {
			onProgress?.({ elapsedMs: 2_500, lastOutput: '正在读取 src/a.ts', completionPercent: 40 });
			return wait.promise;
		});
		const started = await startSecurityScan(deps, {
			target: normalizeSecurityScanTarget({}),
		});
		const running = await waitFor(
			() => getSecurityScanStatus(deps, { operationId: started.operationId }),
			(status) => Boolean(status.progress?.lastOutput),
		);
		expect(running.progress?.elapsedMs).toBeGreaterThanOrEqual(2_500);
		expect(running.progress?.lastOutput).toBe('正在读取 src/a.ts');
		expect(running.progress?.completionPercent).toBe(40);
		expect(running.operation?.progress?.lastOutput).toBe('正在读取 src/a.ts');
		wait.resolve({ status: 'stopped' });
	});

	it('超时落 failed 并停止子代理', async () => {
		deps.timeoutMs = 40;
		deps.waitSubagent = jest.fn(() => new Promise<never>(() => undefined));
		// info 停止子代理在失败终态落盘之后异步执行，等待条件需同时覆盖两者消除竞态
		const stop = deps.stopSubagent as jest.MockedFunction<NonNullable<SecurityScanToolDeps['stopSubagent']>>;
		const started = await startSecurityScan(deps, {
			target: normalizeSecurityScanTarget({}),
		});
		const failed = await waitFor(
			() => getSecurityScanStatus(deps, { operationId: started.operationId }),
			(status) => status.operation?.phase === 'failed' && stop.mock.calls.length > 0,
		);
		expect(failed.operation?.error).toContain('超时');
		expect(deps.stopSubagent).toHaveBeenCalledWith('ta-42');
		expect((await deps.store.get(started.scanId ?? ''))?.meta.status).toBe('failed');
	});

	it('scoped_path 任务书写入范围约束，越界发现被丢弃', async () => {
		const started = await startSecurityScan(deps, {
			target: normalizeSecurityScanTarget({ kind: 'scoped_path', includePaths: ['src'] }),
		});
		const dispatch = deps.dispatchSubagent as jest.MockedFunction<
			SecurityScanToolDeps['dispatchSubagent']
		>;
		expect(dispatch.mock.calls[0]?.[0]?.prompt).toContain('范围约束（强制）');
		expect(dispatch.mock.calls[0]?.[0]?.prompt).toContain('src');
		wait.resolve({ status: 'completed', output: SCOPED_OUTPUT });
		const completed = await waitFor(
			() => getSecurityScanStatus(deps, { scanId: started.scanId }),
			(status) => status.scan.status === 'completed',
		);
		expect(completed.findings.total).toBe(2);
		const bundle = await deps.store.get(started.scanId ?? '');
		expect(bundle?.findings.map((finding) => finding.locations[0]?.path)).toEqual([
			'src/a.ts',
			'D:/code/demo-project/src/c.ts',
		]);
		expect(bundle?.meta.provenance?.outOfScopeDropped).toBe(1);
	});

	it('validate 写回发现处置结论', async () => {
		const started = await startSecurityScan(deps, {
			target: normalizeSecurityScanTarget({}),
		});
		wait.resolve({ status: 'completed', output: COMPLETED_OUTPUT });
		const completed = await waitFor(
			() => getSecurityScanStatus(deps, { scanId: started.scanId }),
			(status) => status.scan.status === 'completed',
		);
		const findingId = completed.findings.top[0]?.id ?? '';
		const validated = await validateSecurityScanFinding(deps, {
			scanId: started.scanId ?? '',
			findingId,
			disposition: 'rejected',
		});
		expect(validated.ok).toBe(true);
		expect(validated.finding?.disposition).toBe('rejected');
		const bundle = await deps.store.get(started.scanId ?? '');
		expect(bundle?.findings.find((finding) => finding.id === findingId)?.disposition).toBe('rejected');
		const status = await getSecurityScanStatus(deps, { scanId: started.scanId });
		expect(status?.findings.top[0]?.disposition).toBe('rejected');
		expect(
			(await validateSecurityScanFinding(deps, {
				scanId: started.scanId ?? '',
				findingId: 'missing',
				disposition: 'pending',
			})).ok,
		).toBe(false);
	});
});
