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
		await fs.rm(storeRoot, { recursive: true, force: true });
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
