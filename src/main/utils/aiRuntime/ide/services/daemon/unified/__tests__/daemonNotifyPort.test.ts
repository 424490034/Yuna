/**
 * daemon 通知批次与端口预检集成测试 —— 批次投递、停止透传与启动前占用拒绝。
 */

import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import {
	NOTIFY_BURST,
	type NotifyScheduler,
} from '../../../../chat/asyncNotifyCore';
import type { DaemonEvent, DaemonNotifyEvent } from '../protocol';
import { openDaemonStore, type DaemonStore } from '../store';
import type { UnitConnection } from '../unitEntry';
import { UnitTable } from '../unitTable';

/** 测试环境 */
interface Harness {
	dir: string;
	store: DaemonStore;
	table: UnitTable;
	sent: DaemonEvent[];
	connection: UnitConnection;
}

/** 进程环境转字符串字典 */
function envOfProcess(): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (typeof value === 'string') env[key] = value;
	}
	return env;
}

/** 手动定时器：用显式 tick 推进批窗 */
function createManualScheduler(): {
	scheduler: NotifyScheduler;
	tick(): void;
	pending(): number;
} {
	let queue: Array<() => void> = [];
	return {
		scheduler: {
			schedule(run: () => void): { cancel(): void } {
				queue.push(run);
				return {
					cancel: () => {
						queue = queue.filter((item) => item !== run);
					},
				};
			},
		},
		tick(): void {
			const ready = queue;
			queue = [];
			for (const run of ready) run();
		},
		pending(): number {
			return queue.length;
		},
	};
}

/** 创建测试表 */
async function makeHarness(options: {
	notifyScheduler?: NotifyScheduler;
	notifyNow?: () => number;
	notifyRateWindowMs?: number;
	notifyRateThreshold?: number;
	notifyRateScheduler?: NotifyScheduler;
} = {}): Promise<Harness> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-notify-'));
	const store = openDaemonStore(dir);
	const table = new UnitTable({
		dir,
		store,
		modules: [],
		resumed: false,
		onLivenessChange: () => undefined,
		notifyScheduler: options.notifyScheduler,
		notifyNow: options.notifyNow,
		notifyRateWindowMs: options.notifyRateWindowMs,
		notifyRateThreshold: options.notifyRateThreshold,
		notifyRateScheduler: options.notifyRateScheduler,
	});
	await table.start();
	const sent: DaemonEvent[] = [];
	const connection: UnitConnection = {
		client: { connectionId: `notify-${Date.now()}`, pid: process.pid, build: 'test' },
		closed: false,
		send: (event) => sent.push(event),
	};
	return { dir, store, table, sent, connection };
}

/** 释放测试表 */
async function disposeHarness(harness: Harness): Promise<void> {
	await harness.table.shutdown(true);
	harness.store.close();
	fs.rmSync(harness.dir, { recursive: true, force: true });
}

/** 启动临时监听并返回端口 */
async function listenOnEphemeralPort(): Promise<{ server: net.Server; port: number }> {
	const server = net.createServer();
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => resolve());
	});
	const address = server.address();
	if (address === null || typeof address === 'string') throw new Error('缺少监听端口');
	return { server, port: address.port };
}

/** 关闭临时监听 */
async function closeServer(server: net.Server): Promise<void> {
	await new Promise<void>((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
	});
}

/** 提取已投递的通知事件 */
function notifies(harness: Harness): DaemonNotifyEvent[] {
	return harness.sent.filter((event): event is DaemonNotifyEvent => event.ev === 'notify');
}

/** 常驻进程参数 */
function stayAliveProc(dir: string, notify?: string): {
	application: string;
	args: string[];
	env: Record<string, string>;
	cwd: string;
	pty: boolean;
	notify?: string;
} {
	return {
		application: process.execPath,
		args: ['-e', 'setInterval(() => {}, 1000)'],
		env: envOfProcess(),
		cwd: dir,
		pty: false,
		notify,
	};
}

describe('daemon 通知批次与端口预检', () => {
	it('服务通知按批窗合并并透传停止状态', async () => {
		const manual = createManualScheduler();
		const harness = await makeHarness({ notifyScheduler: manual.scheduler, notifyNow: () => 0 });
		try {
			const opened = await harness.table.open(harness.connection, {
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'notify-svc',
				owner: 'owner-notify',
				awaitReady: false,
				lease: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: stayAliveProc(harness.dir, 'ERROR'),
			});
			harness.table.subscribe(harness.connection, {
				op: 'subscribe',
				subscriptionId: 'sub-notify',
				owners: ['owner-notify'],
			});
			const entry = harness.table.units.get(opened.unit.id);
			if (!entry) throw new Error('单位条目缺失');

			harness.table.onOutput(entry, 'ERROR one\nERROR two\n');
			expect(notifies(harness)).toHaveLength(0);
			manual.tick();
			expect(notifies(harness)).toHaveLength(1);
			expect(notifies(harness)[0].lines).toEqual(['ERROR one', 'ERROR two']);
			expect(notifies(harness)[0].stopped).toBe(false);

			// 继续投递直至耗尽剩余突发额度，最后一个批次应标记停止。
			for (let index = 0; index < NOTIFY_BURST; index += 1) {
				harness.table.onOutput(entry, `ERROR ${index}\n`);
				manual.tick();
			}
			const delivered = notifies(harness);
			expect(delivered[delivered.length - 1].stopped).toBe(true);

			// 停止后不再建立新的批窗。
			const before = delivered.length;
			harness.table.onOutput(entry, 'ERROR late\n');
			expect(manual.pending()).toBe(0);
			expect(notifies(harness)).toHaveLength(before);
		} finally {
			await disposeHarness(harness);
		}
	});

	it('同目标同文本通知在窗口内合并计数，超阈值只汇总一条', async () => {
		const batch = createManualScheduler();
		const rate = createManualScheduler();
		const harness = await makeHarness({
			notifyScheduler: batch.scheduler,
			notifyNow: () => 0,
			notifyRateWindowMs: 10_000,
			notifyRateThreshold: 3,
			notifyRateScheduler: rate.scheduler,
		});
		try {
			const opened = await harness.table.open(harness.connection, {
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'notify-coalesce',
				owner: 'owner-coalesce',
				awaitReady: false,
				lease: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: stayAliveProc(harness.dir, 'NOTICE'),
			});
			harness.table.subscribe(harness.connection, {
				op: 'subscribe',
				subscriptionId: 'sub-coalesce',
				owners: ['owner-coalesce'],
			});
			const entry = harness.table.units.get(opened.unit.id);
			if (!entry) throw new Error('单位条目缺失');

			// 首次通知立即投递，计数为 1
			harness.table.onOutput(entry, 'NOTICE heartbeat\n');
			batch.tick();
			expect(notifies(harness)).toHaveLength(1);
			expect(notifies(harness)[0].lines).toEqual(['NOTICE heartbeat']);
			expect(notifies(harness)[0].count).toBe(1);

			// 同文本重复累计到阈值，只汇总一条并带真实合并数
			for (let index = 0; index < 3; index += 1) {
				harness.table.onOutput(entry, 'NOTICE heartbeat\n');
				batch.tick();
			}
			const merged = notifies(harness);
			expect(merged).toHaveLength(2);
			expect(merged[1].lines).toEqual(['NOTICE heartbeat']);
			expect(merged[1].count).toBe(3);

			// 不同文本独立计数，不被同目标的其他文本吞没
			harness.table.onOutput(entry, 'NOTICE other\n');
			batch.tick();
			expect(notifies(harness)).toHaveLength(3);

			// 窗口到期清理后同文本重新作为首次通知
			rate.tick();
			harness.table.onOutput(entry, 'NOTICE heartbeat\n');
			batch.tick();
			const final = notifies(harness);
			expect(final[final.length - 1].count).toBe(1);
		} finally {
			await disposeHarness(harness);
		}
	});

	it('就绪端口已被占用时拒绝启动', async () => {
		const { server, port } = await listenOnEphemeralPort();
		const harness = await makeHarness();
		try {
			const opened = await harness.table.open(harness.connection, {
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'port-taken',
				awaitReady: false,
				lease: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					...stayAliveProc(harness.dir),
					ready: { port, host: '127.0.0.1', timeoutMs: 5_000 },
				},
			});
			expect(opened.unit.state).toBe('failed');
			expect(opened.unit.exitReason).toContain('already in use');
			expect(opened.unit.exitReason).toContain('EADDRINUSE');
			expect(opened.unit.exitReason).toContain(String(port));
			// 预检失败不留下半启动状态：未拉起子进程。
			expect(opened.unit.pids).toHaveLength(0);
		} finally {
			await disposeHarness(harness);
			await closeServer(server);
		}
	});

	it('就绪端口空闲时正常启动', async () => {
		const { server, port } = await listenOnEphemeralPort();
		await closeServer(server);
		const harness = await makeHarness();
		try {
			const opened = await harness.table.open(harness.connection, {
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'port-free',
				awaitReady: false,
				lease: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					...stayAliveProc(harness.dir),
					ready: { port, host: '127.0.0.1', timeoutMs: 5_000 },
				},
			});
			expect(opened.unit.state).not.toBe('failed');
			expect(opened.unit.pids).toHaveLength(1);
			await harness.table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 3_000 });
		} finally {
			await disposeHarness(harness);
		}
	});

	it('预检探测失败时不阻断启动', async () => {
		const harness = await makeHarness();
		try {
			const opened = await harness.table.open(harness.connection, {
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'port-unknown',
				awaitReady: false,
				lease: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					...stayAliveProc(harness.dir),
					ready: { port: 9, host: '192.0.2.1', timeoutMs: 5_000 },
				},
			});
			expect(opened.unit.state).not.toBe('failed');
			expect(opened.unit.pids).toHaveLength(1);
			await harness.table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 3_000 });
		} finally {
			await disposeHarness(harness);
		}
	});
});
