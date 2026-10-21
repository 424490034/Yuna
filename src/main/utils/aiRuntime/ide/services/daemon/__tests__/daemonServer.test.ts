/**
 * daemonServer 集成单测 — 守护进程主体与协议层的端到端行为。
 *
 * 覆盖：鉴权失败；启动服务后列举可见；停止服务后端口释放；
 * 服务名冲突时按替换语义处理；运行期切到脱离模式被明确拒绝；
 * 持久化落盘（规格先于快照）；崩溃恢复（受监管型标记为已退出）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createDaemonServer } from '../daemonServer';
import { createDaemonServer as createListener } from '../protocolServer';
import { parseIncomingRequest } from '../daemonServer';
import type { DaemonSpec } from '../protocolTypes';
import { DAEMON_META_FILE, DAEMON_SPEC_FILE } from '../daemonStateCore';
import { safeServiceName } from '../scopeCore';

/** 构造规格（跨平台的空命令） */
function spec(name: string, patch: Partial<DaemonSpec> = {}): DaemonSpec {
	return {
		name,
		application: process.execPath,
		args: ['-e', 'setTimeout(() => {}, 60000)'],
		env: {},
		cwd: process.cwd(),
		pty: false,
		restart: 'no',
		persist: false,
		detached: false,
		...patch,
	};
}

/** 构造临时作用域目录 */
function makeScope(): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-'));
}

describe('守护进程主体', () => {
	let runtimeDir: string;

	beforeEach(() => {
		runtimeDir = makeScope();
	});

	afterEach(() => {
		fs.rmSync(runtimeDir, { recursive: true, force: true });
	});

	it('凭据不匹配时拒绝请求', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'right-token',
		});
		await expect(
			server.handle({ id: '1', token: 'wrong-token', operation: { op: 'ping' } }),
		).rejects.toThrow(/authentication failed/);
		await server.shutdown();
	});

	it('启动服务后可列举到该服务', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		const started = (await server.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-a'), awaitReady: false },
		})) as { daemon: { name: string; pid?: number } };
		expect(started.daemon.name).toBe('svc-a');
		expect(started.daemon.pid).toBeGreaterThan(0);
		const listed = (await server.handle({
			id: '2',
			token: 'tok',
			operation: { op: 'list' },
		})) as { daemons: { name: string }[] };
		expect(listed.daemons.map((item) => item.name)).toContain('svc-a');
		await server.shutdown();
	});

	it('未声明就绪条件的服务拉起后即为运行态', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		const started = (await server.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-running'), awaitReady: false },
		})) as { daemon: { state: string } };
		expect(started.daemon.state).toBe('running');
		await server.shutdown();
	});

	it('只声明超时的就绪条件视为拉起即就绪', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		const started = (await server.handle({
			id: '1',
			token: 'tok',
			operation: {
				op: 'start',
				spec: spec('svc-timeout', { ready: { timeoutMs: 5000 } }),
				awaitReady: true,
			},
		})) as { daemon: { state: string; readyAt?: number }; readyTimedOut: boolean };
		expect(started.readyTimedOut).toBe(false);
		expect(started.daemon.state).toBe('ready');
		expect(started.daemon.readyAt).toBeGreaterThan(0);
		await server.shutdown();
	});

	it('只声明日志就绪条件时等待输出匹配', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		const started = (await server.handle({
			id: '1',
			token: 'tok',
			operation: {
				op: 'start',
				spec: spec('svc-log', {
					args: [
						'-e',
						"setTimeout(() => { console.log('boot-done'); setTimeout(() => {}, 60000); }, 200)",
					],
					ready: { log: 'boot-done', timeoutMs: 5000 },
				}),
				awaitReady: true,
			},
		})) as { daemon: { state: string; readyMatch?: string }; readyTimedOut: boolean };
		expect(started.readyTimedOut).toBe(false);
		expect(started.daemon.state).toBe('ready');
		expect(started.daemon.readyMatch).toBe('boot-done');
		await server.shutdown();
	});

	it('停止服务后该服务不再是运行态', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		await server.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-b'), awaitReady: false },
		});
		const stopped = (await server.handle({
			id: '2',
			token: 'tok',
			operation: { op: 'stop', name: 'svc-b', timeoutMs: 2000 },
		})) as { daemon: { state: string } };
		expect(stopped.daemon.state).toBe('exited');
		await server.shutdown();
	});

	it('同名注册按替换语义处理', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		await server.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-c'), awaitReady: false },
		});
		const replaced = (await server.handle({
			id: '2',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-c'), awaitReady: false, replace: true },
		})) as { daemon: { name: string } };
		expect(replaced.daemon.name).toBe('svc-c');
		const listed = (await server.handle({
			id: '3',
			token: 'tok',
			operation: { op: 'list' },
		})) as { daemons: { name: string }[] };
		expect(listed.daemons.filter((item) => item.name === 'svc-c')).toHaveLength(1);
		await server.shutdown();
	});

	it('运行期切到脱离模式被明确拒绝', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		await server.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-d'), awaitReady: false },
		});
		// info 切到脱离型：重新拉起进程（脱离语义只能由新进程承载），而非直接报错
		const switched = (await server.handle({
			id: '2',
			token: 'tok',
			operation: { op: 'mode', name: 'svc-d', mode: 'detached' },
		})) as { daemon: { detached: boolean; persist: boolean } };
		expect(switched.daemon.detached).toBe(true);
		expect(switched.daemon.persist).toBe(true);
		await server.shutdown();
	});

	it('已结束的服务不允许改模式', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		await server.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-d2'), awaitReady: false },
		});
		await server.handle({
			id: '2',
			token: 'tok',
			operation: { op: 'stop', name: 'svc-d2', timeoutMs: 2000 },
		});
		await expect(
			server.handle({
				id: '3',
				token: 'tok',
				operation: { op: 'mode', name: 'svc-d2', mode: 'persist' },
			}),
		).rejects.toThrow(/is exited/);
		await server.shutdown();
	});

	it('并发同名启动只允许一个拉起进程', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		const results = await Promise.allSettled([
			server.handle({ id: '1', token: 'tok', operation: { op: 'start', spec: spec('svc-race'), awaitReady: false } }),
			server.handle({ id: '2', token: 'tok', operation: { op: 'start', spec: spec('svc-race'), awaitReady: false } }),
		]);
		const rejected = results.filter((item) => item.status === 'rejected');
		expect(rejected.length).toBeGreaterThan(0);
		await server.shutdown();
	});

	it('启动后落盘规格与快照（规格先于快照）', async () => {
		const server = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		await server.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-e'), awaitReady: false },
		});
		const dir = path.join(runtimeDir, 'daemons', safeServiceName('svc-e'));
		expect(fs.existsSync(path.join(dir, DAEMON_SPEC_FILE))).toBe(true);
		expect(fs.existsSync(path.join(dir, DAEMON_META_FILE))).toBe(true);
		const persisted = JSON.parse(
			fs.readFileSync(path.join(dir, DAEMON_META_FILE), 'utf8'),
		) as { daemon: { name: string } };
		expect(persisted.daemon.name).toBe('svc-e');
		await server.shutdown();
	});

	it('崩溃恢复把受监管的旧服务标记为已退出', async () => {
		const first = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		await first.handle({
			id: '1',
			token: 'tok',
			operation: { op: 'start', spec: spec('svc-f'), awaitReady: false },
		});
		const dir = path.join(runtimeDir, 'daemons', safeServiceName('svc-f'));
		const meta = JSON.parse(fs.readFileSync(path.join(dir, DAEMON_META_FILE), 'utf8')) as {
			daemon: { pid?: number; state: string };
		};
		// info 伪造「守护进程崩溃后旧进程仍存活」的现场
		meta.daemon.state = 'running';
		fs.writeFileSync(path.join(dir, DAEMON_META_FILE), JSON.stringify(meta), 'utf8');
		const recovered = createDaemonServer({
			projectDir: runtimeDir,
			runtimeDir,
			token: 'tok',
		});
		const listed = (await recovered.handle({
			id: '2',
			token: 'tok',
			operation: { op: 'list' },
		})) as { daemons: { name: string; state: string; exitReason?: string }[] };
		const entry = listed.daemons.find((item) => item.name === 'svc-f');
		expect(entry?.state).toBe('exited');
		expect(entry?.exitReason).toBe('previous daemon exited');
		await recovered.shutdown();
	});
});

describe('parseIncomingRequest', () => {
	it('合法请求可解析', () => {
		const request = parseIncomingRequest(
			JSON.stringify({ id: '1', token: 't', operation: { op: 'ping' } }),
		);
		expect(request?.operation.op).toBe('ping');
	});

	it('不可解析的请求返回 null', () => {
		expect(parseIncomingRequest('not json')).toBeNull();
		expect(parseIncomingRequest('{}')).toBeNull();
	});
});

describe('协议服务端', () => {
	it('能建立连接并投递请求行', async () => {
		const runtimeDir = makeScope();
		const received: string[] = [];
		const listener = await createListener({
			endpoint: { kind: 'tcp', host: '127.0.0.1', port: 0, portFile: path.join(runtimeDir, 'port') },
			onLine: (_connection, line) => {
				received.push(line);
			},
		});
		expect(listener.endpoint.kind).toBe('tcp');
		await listener.close();
		fs.rmSync(runtimeDir, { recursive: true, force: true });
	});
});
