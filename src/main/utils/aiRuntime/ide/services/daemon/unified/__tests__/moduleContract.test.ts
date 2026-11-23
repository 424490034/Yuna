/**
 * moduleContract 单测 — 模块单位接入核心的租约、空闲与调用契约。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DaemonModule, ModuleExit, ModuleTunnel, ModuleUnit } from '../module';
import type { DaemonEvent, UnitPolicy } from '../protocol';
import { openDaemonStore } from '../store';
import type { UnitConnection } from '../unitEntry';
import { UnitTable } from '../unitTable';

/** 模块单位退出收口 */
function makeExit(): { promise: Promise<ModuleExit>; resolve: (exit: ModuleExit) => void } {
	let resolve = (_exit: ModuleExit): void => undefined;
	const promise = new Promise<ModuleExit>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

/** 构造测试模块 */
function makeModule(): { module: DaemonModule; stopped: () => boolean } {
	let stopped = false;
	const module: DaemonModule = {
		kind: 'demo',
		version: 1,
		policy: (): UnitPolicy => ({ hold: 'leases', idleMs: 40, onIdle: 'stop', restart: 'no', survive: 'none' }),
		open: (): ModuleUnit => {
			const exit = makeExit();
			return {
				label: 'demo-unit',
				pids: () => [],
				ready: Promise.resolve(),
				busy: () => false,
				attach: (_tunnel: ModuleTunnel) => undefined,
				stop: async () => {
					stopped = true;
					exit.resolve({ exitCode: 0, reason: 'stopped' });
				},
				exited: exit.promise,
				snapshot: () => ({ value: 1 }),
			};
		},
		call: async (_context, method, params) => ({ method, params }),
	};
	return { module, stopped: () => stopped };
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

describe('模块单位契约', () => {
	it('支持查找或创建、调用与空闲停止', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-module-'));
		const store = openDaemonStore(dir);
		const demo = makeModule();
		const table = new UnitTable({
			dir,
			store,
			modules: [demo.module],
			resumed: false,
			onLivenessChange: () => undefined,
		});
		await table.start();
		const sent: DaemonEvent[] = [];
		const connection: UnitConnection = {
			client: { connectionId: 'c1', pid: process.pid, build: 'test' },
			closed: false,
			send: (event) => sent.push(event),
		};
		try {
			table.watch(connection);
			const opened = await table.open(connection, {
				kind: 'demo',
				scope: { kind: 'global' },
				key: 'demo-1',
				awaitReady: true,
			});
			expect(opened.created).toBe(true);
			if (!opened.lease) throw new Error('expected lease');
			const called = await table.call(connection, {
				op: 'call',
				module: 'demo',
				method: 'echo',
				params: { hello: 'world' },
				unit: opened.unit.id,
			});
			expect(called.result).toEqual({ method: 'echo', params: { hello: 'world' } });
			expect(table.caps()).toEqual({ demo: 1 });
			expect(sent.some((event) => event.ev === 'unit')).toBe(true);

			await table.release(connection, opened.lease);
			await waitFor(() => demo.stopped());
			await waitFor(
				() => table.list({ op: 'list' }).units[0]?.state === 'exited',
			);
		} finally {
			await table.shutdown();
			store.close();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
