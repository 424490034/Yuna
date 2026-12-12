/**
 * 守护进程启动失败退避：记录累加/退避窗口、客户端拒绝 spawn、监听成功清除记录。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createUnifiedDaemonClient } from '../client';
import { startDaemonFromEnvironment, startUnifiedDaemon } from '../server';
import {
	clearStartFailure,
	daemonStartFailurePath,
	readStartFailure,
	recordStartFailure,
	resolveDaemonAddress,
	startBackoffError,
	startRetryAt,
} from '../startFailureCore';

/** 延时指定毫秒 */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/** 轮询等待条件成立，超时抛错 */
async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) {
			return;
		}
		await sleep(20);
	}
	throw new Error('waitFor 超时');
}

/** 清理临时目录 */
function removeDir(dir: string): void {
	try {
		fs.rmSync(dir, { recursive: true, force: true });
	} catch {
		// 子进程可能尚未完全退出，保留由系统回收
	}
}

describe('启动失败记录', () => {
	let dir = '';

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-failure-'));
	});

	afterEach(() => {
		removeDir(dir);
	});

	it('同类失败累加次数并保留首次时间', async () => {
		const first = await recordStartFailure(dir, new Error('bind failed'), 'ep');
		expect(first.attempts).toBe(1);
		const second = await recordStartFailure(dir, new Error('bind failed'), 'ep');
		expect(second.attempts).toBe(2);
		expect(second.firstAt).toBe(first.firstAt);
		expect(await readStartFailure(dir)).toMatchObject({ address: 'ep', attempts: 2 });
	});

	it('不同失败重新计数', async () => {
		await recordStartFailure(dir, new Error('bind failed'), 'ep');
		const other = await recordStartFailure(dir, new Error('token denied'), 'ep');
		expect(other.attempts).toBe(1);
	});

	it('退避时间按次数指数增长且有上限', () => {
		const failure = { address: 'ep', message: 'x', firstAt: 0, lastAt: 1_000, attempts: 1 };
		expect(startRetryAt(failure)).toBe(6_000);
		expect(startRetryAt({ ...failure, attempts: 2 })).toBe(11_000);
		expect(startRetryAt({ ...failure, attempts: 100 })).toBe(1_000 + 10 * 60_000);
	});

	it('损坏记录按无退避处理，清除后读取为空', async () => {
		fs.writeFileSync(daemonStartFailurePath(dir), '{broken', 'utf8');
		expect(await readStartFailure(dir)).toBeUndefined();
		await clearStartFailure(dir);
		expect(fs.existsSync(daemonStartFailurePath(dir))).toBe(false);
		expect(startBackoffError({ address: 'ep', message: 'm', firstAt: 0, lastAt: 1, attempts: 1 }, dir).message).toContain(
			'Next start attempt after',
		);
	});
});

describe('客户端启动退避', () => {
	let dir = '';

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-client-'));
	});

	afterEach(() => {
		removeDir(dir);
	});

	it('退避窗口内拒绝 spawn 且不产生守护进程', async () => {
		const marker = path.join(dir, 'spawned.txt');
		const script = path.join(dir, 'stand-in.cjs');
		fs.writeFileSync(script, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x');`, 'utf8');
		await recordStartFailure(dir, new Error('persistent bind failure'), resolveDaemonAddress(dir));
		const client = createUnifiedDaemonClient({
			dir,
			build: '1.0.0+1',
			exe: [process.execPath, script],
			connectTimeoutMs: 400,
		});
		try {
			await expect(client.request({ op: 'ping' })).rejects.toThrow('Next start attempt after');
			await sleep(200);
			expect(fs.existsSync(marker)).toBe(false);
		} finally {
			client.close();
		}
	});

	it('退避窗口过期后允许重新 spawn', async () => {
		const marker = path.join(dir, 'spawned.txt');
		const script = path.join(dir, 'stand-in.cjs');
		fs.writeFileSync(script, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x');`, 'utf8');
		const failure = await recordStartFailure(dir, new Error('transient'), resolveDaemonAddress(dir));
		// 把最近失败时间推到退避窗口之外
		fs.writeFileSync(
			daemonStartFailurePath(dir),
			JSON.stringify({ ...failure, firstAt: failure.lastAt - 60_000, lastAt: failure.lastAt - 60_000 }),
			'utf8',
		);
		const client = createUnifiedDaemonClient({
			dir,
			build: '1.0.0+1',
			exe: [process.execPath, script],
			connectTimeoutMs: 400,
		});
		try {
			await expect(client.request({ op: 'ping' })).rejects.toThrow('failed to reach daemon');
			await waitFor(() => fs.existsSync(marker));
		} finally {
			client.close();
		}
	});
});

describe('守护进程启动失败记录生命周期', () => {
	let dir = '';

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-server-'));
	});

	afterEach(() => {
		removeDir(dir);
	});

	it('启动前失败会写入失败记录', async () => {
		const previousDir = process.env.YUNA_DAEMON_DIR;
		const previousUserData = process.env.YUNA_DAEMON_USER_DATA_DIR;
		const previousTcp = process.env.YUNA_DAEMON_TCP;
		process.env.YUNA_DAEMON_DIR = dir;
		process.env.YUNA_DAEMON_USER_DATA_DIR = '';
		process.env.YUNA_DAEMON_TCP = 'not-a-host-port';
		try {
			await expect(startDaemonFromEnvironment('1.0.0+1')).rejects.toThrow();
			const failure = await readStartFailure(dir);
			expect(failure?.address).toBe(resolveDaemonAddress(dir));
			expect(failure?.attempts).toBe(1);
		} finally {
			if (previousDir === undefined) delete process.env.YUNA_DAEMON_DIR;
			else process.env.YUNA_DAEMON_DIR = previousDir;
			if (previousUserData === undefined) delete process.env.YUNA_DAEMON_USER_DATA_DIR;
			else process.env.YUNA_DAEMON_USER_DATA_DIR = previousUserData;
			if (previousTcp === undefined) delete process.env.YUNA_DAEMON_TCP;
			else process.env.YUNA_DAEMON_TCP = previousTcp;
		}
	});

	it('监听成功后清除残留失败记录', async () => {
		await recordStartFailure(dir, new Error('stale failure'), resolveDaemonAddress(dir));
		const daemon = await startUnifiedDaemon({ dir, build: '1.0.0+1' });
		if (!daemon) {
			throw new Error('daemon did not start');
		}
		const running = daemon.run();
		try {
			await waitFor(() => !fs.existsSync(daemonStartFailurePath(dir)));
		} finally {
			await daemon.shutdown();
			await running;
		}
	});
});
