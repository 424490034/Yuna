/**
 * serverClient 集成单测 — 真实本地端点上的握手、单位操作、隧道与退出。
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AGENT_MESH_KIND, AGENT_MESH_ROOM_KEY } from '../../../../irc/meshProtocolCore';
import { createUnifiedDaemonClient } from '../client';
import type { DaemonUnitEvent } from '../protocol';
import { startUnifiedDaemon, type UnifiedDaemon } from '../server';
import { shutdownDaemon } from '../supervisor';

/** 构造完整环境变量 */
function envOfProcess(): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (typeof value === 'string') env[key] = value;
	}
	return env;
}

/** 等待条件成立 */
async function waitFor<T>(factory: () => Promise<T | undefined>, timeoutMs = 5_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = await factory();
		if (value !== undefined) return value;
		if (Date.now() >= deadline) throw new Error('condition not met before timeout');
		await new Promise<void>((resolve) => {
			setTimeout(resolve, 25);
		});
	}
}

describe('统一守护进程端到端', () => {
	let dir: string;
	let daemon: UnifiedDaemon;
	let running: Promise<void>;

	beforeEach(async () => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-e2e-'));
		const started = await startUnifiedDaemon({ dir, build: '1.0.0+1' });
		if (!started) throw new Error('daemon did not start');
		daemon = started;
		running = daemon.run();
	});

	afterEach(async () => {
		await daemon.shutdown();
		await running;
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('握手后完成 ping、open、list 与 shutdown', async () => {
		const client = createUnifiedDaemonClient({ dir, build: '1.0.0+1' });
		try {
			const pong = await client.request({ op: 'ping' });
			expect(pong.pid).toBe(daemon.welcome.daemon.pid);
			const opened = await client.open({
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'e2e-svc',
				awaitReady: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					application: process.execPath,
					args: ['-e', 'setInterval(() => {}, 1000)'],
					env: envOfProcess(),
					cwd: dir,
					pty: false,
				},
			});
			expect(opened.created).toBe(true);
			const listed = await client.request({ op: 'list' });
			expect(listed.units.some((unit) => unit.key === 'e2e-svc')).toBe(true);
			if (opened.lease) await client.release(opened.lease);
			await client.request({ op: 'shutdown' });
			await running;
		} finally {
			client.close();
		}
	});

	it('watch 推送单位状态事件', async () => {
		const client = createUnifiedDaemonClient({ dir, build: '1.0.0+1' });
		try {
			const seen = new Promise<DaemonUnitEvent>((resolve) => {
				client.onUnit((event) => {
					if (event.unit.key === 'watch-svc') resolve(event);
				});
			});
			await client.request({ op: 'watch' });
			await client.open({
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'watch-svc',
				awaitReady: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					application: process.execPath,
					args: ['-e', 'setInterval(() => {}, 1000)'],
					env: envOfProcess(),
					cwd: dir,
					pty: false,
				},
			});
			const event = await seen;
			expect(event.unit.kind).toBe('proc');
		} finally {
			client.close();
		}
	});

	it('完成事件投递后由客户端批量回执清除', async () => {
		const client = createUnifiedDaemonClient({ dir, build: '1.0.0+1' });
		try {
			const owner = 'owner-complete';
			const seen = new Promise<string>((resolve) => {
				client.onCompletion(owner, (event) => resolve(event.completionId));
			});
			const opened = await client.open({
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'complete-svc',
				owner,
				awaitReady: false,
				lease: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					application: process.execPath,
					args: ['-e', 'process.exit(0)'],
					env: envOfProcess(),
					cwd: dir,
					pty: false,
				},
			});
			const completionId = await seen;
			expect(completionId).toContain(opened.unit.id);
			await waitFor(async () => {
				const entry = daemon.table.units.get(opened.unit.id);
				if (!entry) return undefined;
				return entry.pendingCompletions.length === 0 ? true : undefined;
			});
		} finally {
			client.close();
		}
	});

	it('客户端可读取模块单位统一日志', async () => {
		const client = createUnifiedDaemonClient({ dir, build: '1.0.0+1' });
		try {
			const opened = await client.open({
				kind: AGENT_MESH_KIND,
				scope: { kind: 'project', dir },
				key: AGENT_MESH_ROOM_KEY,
				awaitReady: true,
			});
			const logs = await client.logs(opened.unit.id, { lines: 50, head: true });
			expect(logs.text).toContain('open');
			expect(logs.text).toContain('room opened');
			expect(logs.unit.id).toBe(opened.unit.id);
		} finally {
			client.close();
		}
	});

	it('attach 隧道双向转发字节', async () => {
		const client = createUnifiedDaemonClient({ dir, build: '1.0.0+1' });
		try {
			const opened = await client.open({
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'echo-svc',
				awaitReady: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					application: process.execPath,
					args: ['-e', 'process.stdin.on("data", (chunk) => process.stdout.write(chunk))'],
					env: envOfProcess(),
					cwd: dir,
					pty: false,
				},
			});
			const tunnel = await client.attach(opened.unit.id);
			const received = new Promise<string>((resolve, reject) => {
				const timer = setTimeout(() => reject(new Error('tunnel output timed out')), 5_000);
				tunnel.start(
					(chunk) => {
						clearTimeout(timer);
						resolve(Buffer.from(chunk).toString('utf8'));
					},
					() => undefined,
				);
			});
			tunnel.send('hello-tunnel\n');
			await expect(received).resolves.toContain('hello-tunnel');
			tunnel.close();
		} finally {
			client.close();
		}
	});

	it('shutdownDaemon 回收独立守护进程与全部单位', async () => {
		const childDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-proc-'));
		const entry = path.resolve(__dirname, '..', 'daemonEntry.ts');
		const tsx = path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
		const child = spawn(process.execPath, [tsx, entry], {
			cwd: childDir,
			env: {
				...process.env,
				YUNA_DAEMON_DIR: childDir,
				YUNA_DAEMON_BUILD: '1.0.0+1',
			},
			stdio: 'ignore',
			windowsHide: true,
		});
		try {
			const childPid = child.pid;
			if (!childPid) throw new Error('daemon subprocess did not start');
			const probe = createUnifiedDaemonClient({
				dir: childDir,
				build: '1.0.0+1',
				connectTimeoutMs: 500,
			});
			await waitFor(async () => {
				if (!isAlive(childPid)) return undefined;
				try {
					await probe.request({ op: 'ping' });
					return true;
				} catch {
					return undefined;
				}
			}, 20_000);
			probe.close();
			const client = createUnifiedDaemonClient({ dir: childDir, build: '1.0.0+1' });
			const opened = await client.open({
				kind: 'proc',
				scope: { kind: 'global' },
				key: 'exit-svc',
				awaitReady: false,
				policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
				proc: {
					application: process.execPath,
					args: ['-e', 'setInterval(() => {}, 1000)'],
					env: envOfProcess(),
					cwd: childDir,
					pty: false,
				},
			});
			const unitPid = opened.unit.pids[0];
			client.close();
			await expect(shutdownDaemon(childDir, 5_000)).resolves.toBe(true);
			expect(isAlive(child.pid!)).toBe(false);
			expect(isAlive(unitPid ?? 0)).toBe(false);
		} finally {
			if (child.pid && isAlive(child.pid)) child.kill('SIGKILL');
			fs.rmSync(childDir, { recursive: true, force: true });
		}
	});
});

/** 进程是否存活 */
function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}
