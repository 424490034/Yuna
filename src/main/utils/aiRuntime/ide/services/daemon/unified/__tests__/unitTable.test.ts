/**
 * unitTable 集成单测 — 真实子进程的生命周期、租约、空闲、停止、日志与换届保留。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DaemonEvent } from '../protocol';
import { openDaemonStore } from '../store';
import type { UnitConnection } from '../unitEntry';
import { UnitTable } from '../unitTable';

/** 构造完整环境变量 */
function envOfProcess(): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (typeof value === 'string') env[key] = value;
	}
	return env;
}

/** 构造连接桩 */
function makeConnection(id = 'c1'): { connection: UnitConnection; sent: DaemonEvent[] } {
	const sent: DaemonEvent[] = [];
	const connection: UnitConnection = {
		client: { connectionId: id, pid: process.pid, build: 'test' },
		closed: false,
		send: (event) => sent.push(event),
	};
	return { connection, sent };
}

/** 等待条件成立 */
async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!predicate()) {
		if (Date.now() >= deadline) throw new Error('condition not met before timeout');
		await new Promise<void>((resolve) => {
			setTimeout(resolve, 25);
		});
	}
}

/** 进程是否存活 */
function isAlive(pid: number | undefined): boolean {
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** 测试上下文 */
interface Harness {
	dir: string;
	store: ReturnType<typeof openDaemonStore>;
	table: UnitTable;
}

/** 创建表 */
async function makeTable(): Promise<Harness> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-unified-'));
	const store = openDaemonStore(dir);
	const table = new UnitTable({ dir, store, modules: [], resumed: false, onLivenessChange: () => undefined });
	await table.start();
	return { dir, store, table };
}

/** 清理表 */
async function disposeTable(harness: Harness): Promise<void> {
	await harness.table.shutdown(true);
	harness.store.close();
	fs.rmSync(harness.dir, { recursive: true, force: true });
}

describe('统一单位表', () => {
	let harness: Harness;

	beforeEach(async () => {
		harness = await makeTable();
	});

	afterEach(async () => {
		await disposeTable(harness);
	});

	it('租约释放后按空闲策略停止真实进程', async () => {
		const { connection } = makeConnection();
		const opened = await harness.table.open(connection, {
			kind: 'proc',
			scope: { kind: 'global' },
			key: 'idle-svc',
			awaitReady: false,
			policy: { hold: 'leases', idleMs: 50, onIdle: 'stop', restart: 'no', survive: 'none' },
			proc: {
				application: process.execPath,
				args: ['-e', 'setInterval(() => {}, 1000)'],
				env: envOfProcess(),
				cwd: harness.dir,
				pty: false,
			},
		});
		expect(opened.created).toBe(true);
		expect(opened.lease).toBeDefined();
		const pid = opened.unit.pids[0];
		expect(isAlive(pid)).toBe(true);

		await harness.table.release(connection, opened.lease!);
		await waitFor(() => harness.table.list({ op: 'list' }).units[0]?.state === 'exited');
		await waitFor(() => !isAlive(pid));
	});

	it('完成事件回执批量移除且重复回执幂等', async () => {
		const { connection } = makeConnection('c-owner');
		const opened = await harness.table.open(connection, {
			kind: 'proc',
			scope: { kind: 'global' },
			key: 'completion-svc',
			owner: 'owner-ack',
			awaitReady: false,
			lease: false,
			policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
			proc: {
				application: process.execPath,
				args: ['-e', 'process.exit(0)'],
				env: envOfProcess(),
				cwd: harness.dir,
				pty: false,
			},
		});
		const entry = harness.table.units.get(opened.unit.id);
		if (!entry) throw new Error('unit entry missing');
		await waitFor(() => entry.pendingCompletions.length === 1);
		const completionId = entry.pendingCompletions[0].completionId;

		const { connection: subscriber } = makeConnection('c-sub');
		harness.table.subscribe(subscriber, {
			op: 'subscribe',
			subscriptionId: 'sub-1',
			owners: ['owner-ack'],
			acks: [completionId, completionId],
		});
		expect(entry.pendingCompletions).toHaveLength(0);

		// 重复回执不得报错，也不得影响其他待投递项。
		harness.table.subscribe(subscriber, {
			op: 'subscribe',
			subscriptionId: 'sub-1',
			owners: [],
			acks: [completionId],
		});
		expect(entry.pendingCompletions).toHaveLength(0);
	});

	it('停止与重启产生新的进程代次', async () => {
		const { connection } = makeConnection();
		const opened = await harness.table.open(connection, {
			kind: 'proc',
			scope: { kind: 'global' },
			key: 'restart-svc',
			awaitReady: false,
			policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
			proc: {
				application: process.execPath,
				args: ['-e', 'setInterval(() => {}, 1000)'],
				env: envOfProcess(),
				cwd: harness.dir,
				pty: false,
			},
		});
		const firstPid = opened.unit.pids[0];
		await harness.table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 3_000 });
		expect(isAlive(firstPid)).toBe(false);

		const restarted = await harness.table.restart({ op: 'restart', unit: opened.unit.id });
		expect(restarted.unit.pids[0]).toBeDefined();
		expect(restarted.unit.pids[0]).not.toBe(firstPid);
		expect(restarted.unit.state).toMatch(/starting|running|ready/);
	});

	it('日志就绪条件生效且可读取', async () => {
		const { connection } = makeConnection();
		const opened = await harness.table.open(connection, {
			kind: 'proc',
			scope: { kind: 'global' },
			key: 'ready-svc',
			awaitReady: true,
			policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
			proc: {
				application: process.execPath,
				args: ['-e', 'console.log("SERVER_READY"); setInterval(() => {}, 1000)'],
				env: envOfProcess(),
				cwd: harness.dir,
				pty: false,
				ready: { log: 'SERVER_READY', timeoutMs: 5_000 },
			},
		});
		expect(opened.unit.state).toBe('ready');
		expect(opened.unit.readyMatch).toContain('SERVER_READY');
		const logs = await harness.table.logs({
			op: 'logs',
			unit: opened.unit.id,
			lines: 10,
			head: true,
			follow: false,
			timeoutMs: 1_000,
		});
		expect(logs.text).toContain('SERVER_READY');
	});

	it('换届保留脱离单位并停止普通单位', async () => {
		const { connection } = makeConnection();
		const normal = await harness.table.open(connection, {
			kind: 'proc',
			scope: { kind: 'global' },
			key: 'normal-svc',
			awaitReady: false,
			policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
			proc: {
				application: process.execPath,
				args: ['-e', 'setInterval(() => {}, 1000)'],
				env: envOfProcess(),
				cwd: harness.dir,
				pty: false,
			},
		});
		const detached = await harness.table.open(connection, {
			kind: 'proc',
			scope: { kind: 'global' },
			key: 'detached-svc',
			awaitReady: false,
			policy: { hold: 'detached', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'detached' },
			proc: {
				application: process.execPath,
				args: ['-e', 'setInterval(() => {}, 1000)'],
				env: envOfProcess(),
				cwd: harness.dir,
				pty: false,
			},
		});
		const normalPid = normal.unit.pids[0];
		const detachedPid = detached.unit.pids[0];

		await harness.table.prepareReexec();
		expect(isAlive(normalPid)).toBe(false);
		expect(isAlive(detachedPid)).toBe(true);

		await harness.table.shutdown(true);
		await waitFor(() => !isAlive(detachedPid));
	});
});
