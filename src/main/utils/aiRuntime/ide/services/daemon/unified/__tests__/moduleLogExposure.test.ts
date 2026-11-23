/**
 * @jest-environment node
 */
// 模块单位统一日志：采集、脱敏、限长、查询与游标。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DaemonModule, ModuleExit, ModuleTunnel, ModuleUnit } from '../module';
import type { ModuleLogger } from '../moduleLogCore';
import type { DaemonEvent, UnitPolicy } from '../protocol';
import { openDaemonStore } from '../store';
import type { UnitConnection } from '../unitEntry';
import { UnitTable } from '../unitTable';

/** 测试单位：只记录日志并暴露退出承诺 */
class LogDemoUnit implements ModuleUnit {
	readonly label = 'logdemo-unit';
	readonly ready = Promise.resolve();
	readonly exited: Promise<ModuleExit>;
	/** 日志绑定是否已注入 */
	bound = false;
	/** 退出结算器 */
	#resolveExit: (exit: ModuleExit) => void = () => undefined;

	constructor() {
		this.exited = new Promise<ModuleExit>((resolve) => {
			this.#resolveExit = resolve;
		});
	}

	/** 记录日志绑定 */
	bindLogger(_logger: ModuleLogger): void {
		this.bound = true;
	}

	pids(): number[] {
		return [];
	}

	busy(): boolean {
		return false;
	}

	attach(_tunnel: ModuleTunnel): void {
		// 本测试不需要隧道。
	}

	stop(reason: string): Promise<void> {
		this.#resolveExit({ exitCode: 0, reason });
		return Promise.resolve();
	}
}

/** 构造写入多种日志的测试模块 */
function makeModule(): DaemonModule {
	return {
		kind: 'logdemo',
		version: 1,
		policy: (): UnitPolicy => ({
			hold: 'persist',
			idleMs: 0,
			onIdle: 'stop',
			restart: 'no',
			survive: 'none',
		}),
		open(context): ModuleUnit {
			context.log?.info('token=sk-secret-123456');
			context.log?.info('path C:\\Users\\alice\\private.txt');
			return new LogDemoUnit();
		},
		async call(context, method): Promise<unknown> {
			context.log?.info(`call ${method}`);
			if (method === 'fail') throw new Error('boom at /home/bob/secret');
			if (method === 'spam') {
				for (let index = 0; index < 300; index += 1) {
					context.log?.info(`spam ${index}`);
				}
			}
			return { method };
		},
	};
}

/** 测试连接 */
function makeConnection(): UnitConnection {
	return {
		client: { connectionId: 'log-conn', pid: process.pid, build: 'test' },
		closed: false,
		send: (_event: DaemonEvent) => undefined,
	};
}

describe('模块单位统一日志', () => {
	let dir: string;
	let store: ReturnType<typeof openDaemonStore>;
	let table: UnitTable;
	let unitId: string;
	let connection: UnitConnection;

	beforeEach(async () => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-module-log-'));
		store = openDaemonStore(dir);
		table = new UnitTable({
			dir,
			store,
			modules: [makeModule()],
			resumed: false,
			onLivenessChange: () => undefined,
		});
		await table.start();
		connection = makeConnection();
		const opened = await table.open(connection, {
			kind: 'logdemo',
			scope: { kind: 'global' },
			key: 'unit-1',
			awaitReady: true,
		});
		unitId = opened.unit.id;
	});

	afterEach(async () => {
		await table.shutdown(true);
		store.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	// 打开单位即可查询到脱敏后的日志
	it('采集并脱敏打开日志', async () => {
		const logs = await table.logs({
			op: 'logs',
			unit: unitId,
			lines: 50,
			head: true,
			follow: false,
			timeoutMs: 0,
		});
		expect(logs.text).toContain('open logdemo/unit-1');
		expect(logs.text).toContain('<redacted>');
		expect(logs.text).toContain('<path>');
		expect(logs.text).not.toContain('sk-secret-123456');
		expect(logs.text).not.toContain('alice');
	});

	// 调用日志与失败原因都写入同一缓冲区
	it('记录调用与失败并脱敏错误路径', async () => {
		await table.call(connection, {
			op: 'call',
			module: 'logdemo',
			method: 'ping',
			unit: unitId,
		});
		await expect(
			table.call(connection, {
				op: 'call',
				module: 'logdemo',
				method: 'fail',
				unit: unitId,
			}),
		).rejects.toThrow('boom');
		const logs = await table.logs({
			op: 'logs',
			unit: unitId,
			lines: 50,
			head: true,
			follow: false,
			timeoutMs: 0,
		});
		expect(logs.text).toContain('call ping');
		expect(logs.text).toContain('call fail failed');
		expect(logs.text).toContain('<path>');
		expect(logs.text).not.toContain('/home/bob/secret');
	});

	// 保留条目限长，查询按尾部返回
	it('保留条目限长', async () => {
		await table.call(connection, {
			op: 'call',
			module: 'logdemo',
			method: 'spam',
			unit: unitId,
		});
		const logs = await table.logs({
			op: 'logs',
			unit: unitId,
			lines: 3,
			head: false,
			follow: false,
			timeoutMs: 0,
		});
		const lines = logs.text.trim().split('\n');
		expect(lines).toHaveLength(3);
		expect(lines[lines.length - 1]).toContain('spam 299');

		const all = await table.logs({
			op: 'logs',
			unit: unitId,
			lines: 10_000,
			head: true,
			follow: false,
			timeoutMs: 0,
		});
		expect(all.text.trim().split('\n').length).toBeLessThanOrEqual(200);
	});

	// 游标跟随只返回新增日志
	it('游标跟随只返回新增', async () => {
		const first = await table.logs({
			op: 'logs',
			unit: unitId,
			lines: 50,
			head: true,
			follow: false,
			timeoutMs: 0,
		});
		await table.call(connection, {
			op: 'call',
			module: 'logdemo',
			method: 'ping',
			unit: unitId,
		});
		const followed = await table.logs({
			op: 'logs',
			unit: unitId,
			lines: 50,
			head: false,
			follow: true,
			cursor: first.cursor,
			timeoutMs: 1_000,
		});
		expect(followed.text).toContain('call ping');
		expect(followed.text).not.toContain('open logdemo/unit-1');
	});

	// 核心在打开后向单位注入日志写入器
	it('打开后绑定日志写入器', () => {
		const entry = table.units.get(unitId);
		const unit = entry?.moduleRuntime?.unit;
		expect(unit instanceof LogDemoUnit && unit.bound).toBe(true);
	});
});
