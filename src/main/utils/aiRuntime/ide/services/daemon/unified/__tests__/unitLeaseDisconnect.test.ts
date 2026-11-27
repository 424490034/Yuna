/**
 * unitLeaseDisconnect — 创建期间断连的租约回收、断连后的重连宽限。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DaemonModule, ModuleExit } from '../module';
import { DAEMON_RESUME_LEASE_GRACE_MS } from '../protocol';
import { openDaemonStore, type DaemonStore } from '../store';
import type { UnitConnection } from '../unitEntry';
import { UnitTable } from '../unitTable';

/** 门控模块类型 */
const KIND = 'gated';

/** 作用域 */
const SCOPE = { kind: 'global' } as const;

/** 单位键 */
const KEY = 'gated-key';

/** 门控模块夹具 */
interface GatedFixture {
	module: DaemonModule;
	released: string[];
	finishOpen(): void;
}

/**
 * 创建在 open 处门控的模块：open 直到 finishOpen 才返回单位。
 * @returns 模块、释放记录与开门函数
 */
function createGatedModule(): GatedFixture {
	// 放行 open 的函数
	let openGate: (() => void) | undefined;
	// open 门闩
	const opening = new Promise<void>((resolve) => {
		openGate = () => resolve();
	});
	// 被通知释放的客户端标识
	const released: string[] = [];
	// 门控模块
	const module: DaemonModule = {
		kind: KIND,
		version: 1,
		policy: () => ({ hold: 'leases', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' }),
		async open() {
			await opening;
			// 单位退出结算函数
			let settleExit: (exit: ModuleExit) => void = () => undefined;
			// 单位退出承诺
			const exited = new Promise<ModuleExit>((resolve) => {
				settleExit = resolve;
			});
			return {
				label: KIND,
				pids: () => [],
				ready: Promise.resolve(),
				busy: () => false,
				attach: () => undefined,
				released: (client) => {
					released.push(client.connectionId);
				},
				stop: async (reason: string) => {
					settleExit({ exitCode: 0, reason });
				},
				exited,
			};
		},
	};
	return { module, released, finishOpen: () => openGate?.() };
}

/** 测试环境 */
interface Harness {
	dir: string;
	store: DaemonStore;
	table: UnitTable;
	fixture: GatedFixture;
}

/**
 * 启动测试用的单位表。
 * @returns 测试环境
 */
async function startTable(): Promise<Harness> {
	// 临时目录
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-lease-'));
	// 单位存储
	const store = openDaemonStore(dir);
	// 门控模块夹具
	const fixture = createGatedModule();
	// 单位表
	const table = new UnitTable({
		dir,
		store,
		modules: [fixture.module],
		resumed: false,
		onLivenessChange: () => undefined,
	});
	await table.start();
	return { dir, store, table, fixture };
}

/**
 * 关闭并清理测试环境。
 * @param harness 测试环境
 */
async function stopTable(harness: Harness): Promise<void> {
	await harness.table.shutdown(true);
	harness.store.close();
	fs.rmSync(harness.dir, { recursive: true, force: true });
}

/** 可切换断连状态的连接视图 */
interface SwitchableConnection {
	connection: UnitConnection;
	disconnect(): void;
}

/**
 * 创建连接桩。
 * @param id 连接标识
 * @returns 连接与断连开关
 */
function makeConnection(id: string): SwitchableConnection {
	// 断连标记
	let closed = false;
	// 连接视图
	const connection: UnitConnection = {
		client: { connectionId: id, pid: process.pid, build: 'test' },
		get closed() {
			return closed;
		},
		send: () => undefined,
	};
	return {
		connection,
		disconnect: () => {
			closed = true;
		},
	};
}

/**
 * 取唯一单位的条目。
 * @param table 单位表
 * @returns 单位条目
 */
function entryOf(table: UnitTable) {
	// 唯一单位条目
	const entry = [...table.units.values()][0];
	if (!entry) throw new Error('unit entry is missing');
	return entry;
}

describe('断连租约回收', () => {
	let harness: Harness;

	beforeEach(async () => {
		harness = await startTable();
	});

	afterEach(async () => {
		await stopTable(harness);
	});

	it('创建期间断连不泄漏租约并按宽限进入空闲', async () => {
		// 创建期间断开的连接
		const { connection, disconnect } = makeConnection('create-drop');
		// 挂起的打开请求
		const opening = harness.table.open(connection, { kind: KIND, scope: SCOPE, key: KEY });
		// 断连时刻
		const closedAt = Date.now();
		disconnect();
		harness.table.disconnected(connection);
		harness.fixture.finishOpen();
		// 打开结果
		const opened = await opening;

		expect(opened.lease).toBeUndefined();
		// 单位条目
		const entry = entryOf(harness.table);
		expect(entry.leases.size).toBe(0);
		expect(entry.snapshot.leases).toBe(0);
		expect(entry.snapshot.idleAt).toBeGreaterThanOrEqual(closedAt + DAEMON_RESUME_LEASE_GRACE_MS);
		expect(harness.fixture.released).toEqual(['create-drop']);
	});

	it('断连后重连可重新取得租约并取消空闲计时', async () => {
		harness.fixture.finishOpen();
		// 首次连接
		const first = makeConnection('first');
		// 首次打开的租约
		const opened = await harness.table.open(first.connection, { kind: KIND, scope: SCOPE, key: KEY });
		expect(opened.lease).toBeDefined();

		// 断连时刻
		const closedAt = Date.now();
		first.disconnect();
		harness.table.disconnected(first.connection);
		// 断连后的条目
		const dropped = entryOf(harness.table);
		expect(dropped.leases.size).toBe(0);
		expect(dropped.snapshot.idleAt).toBeGreaterThanOrEqual(closedAt + DAEMON_RESUME_LEASE_GRACE_MS);

		// 宽限内重连
		const second = makeConnection('second');
		// 重连后的打开结果
		const reopened = await harness.table.open(second.connection, { kind: KIND, scope: SCOPE, key: KEY });
		expect(reopened.lease).toBeDefined();
		// 重连后的条目
		const reconnected = entryOf(harness.table);
		expect(reconnected.leases.size).toBe(1);
		expect(reconnected.snapshot.idleAt).toBeUndefined();
	});
});
