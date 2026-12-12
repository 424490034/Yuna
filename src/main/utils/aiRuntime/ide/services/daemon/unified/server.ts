/**
 * server — 每用户统一守护进程。
 *
 * 单监听、hello/token 鉴权、控制操作分发、attach 原始隧道、
 * 板卡/完成事件推送、空闲退出，以及换届时重入客户端构建。
 */

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import type { ModuleClient, ModuleTunnel } from './module';
import { DAEMON_MODULES } from './modules';
import type { DaemonModule } from './module';
import {
	compareDaemonBuilds,
	DAEMON_PROTOCOL_VERSION,
	DAEMON_RESUME_ENV,
	DAEMON_WORKER_ARG,
	type DaemonEvent,
	type DaemonHello,
	type DaemonOp,
	type DaemonRequest,
	type DaemonResults,
	type DaemonWelcome,
} from './protocol';
import {
	ensureDaemonDir,
	removeDaemonPid,
	removeStaleEndpoint,
	resolveDaemonDir,
	resolveDaemonEndpoint,
	readOrCreateDaemonToken,
	writeDaemonPid,
} from './paths';
import { EventBatchQueue } from './eventBatch';
import { clearStartFailure, recordStartFailure, resolveDaemonAddress } from './startFailureCore';
import { acquireDaemonLock, type DaemonLock } from './lock';
import { openDaemonStore, type DaemonStore } from './store';
import type { UnitConnection } from './unitEntry';
import { UnitTable } from './unitTable';
import { connectToEndpoint, describeEndpoint, listenOnEndpoint, type IpcListener, type LineConnection } from './ipc';

/** 空闲退出宽限（毫秒） */
const IDLE_EXIT_GRACE_MS = 3_000;

/** 启动参数 */
export interface UnifiedDaemonOptions {
	dir: string;
	build: string;
	modules?: readonly DaemonModule[];
	log?(message: string): void;
}

/** 守护进程句柄 */
export interface UnifiedDaemon {
	readonly table: UnitTable;
	readonly welcome: DaemonWelcome;
	readonly endpoint: string;
	run(): Promise<void>;
	shutdown(): Promise<void>;
}

/** 协商出来的欢迎帧 */
function welcomeOf(build: string, startedAt: number, table: UnitTable): DaemonWelcome {
	return {
		v: DAEMON_PROTOCOL_VERSION,
		daemon: { pid: process.pid, build, startedAt },
		caps: table.caps(),
	};
}

/** 会话 */
interface Session extends UnitConnection {
	readonly conn: LineConnection;
	client: ModuleClient;
	hello?: DaemonHello;
	tunnel?: ServerTunnel;
	readonly inFlight: Map<string, AbortController>;
	/** 控制事件发送批次 */
	readonly events: EventBatchQueue<string>;
}

/** 守护进程侧隧道 */
class ServerTunnel implements ModuleTunnel {
	readonly client: ModuleClient;
	readonly #conn: LineConnection;
	#pending: Uint8Array[] = [];
	#onData: ((chunk: Uint8Array) => void) | undefined;
	#onClose: (() => void) | undefined;
	#ended = false;

	constructor(client: ModuleClient, conn: LineConnection) {
		this.client = client;
		this.#conn = conn;
	}

	push(chunk: Uint8Array): void {
		if (this.#onData) this.#onData(chunk);
		else this.#pending.push(chunk);
	}

	send(data: string | Uint8Array): boolean {
		if (this.#conn.closed) return false;
		// 隧道只发送字节；字符串按 UTF-8 编码。
		const buffer = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
		return this.#conn.sendRaw(buffer);
	}

	drained(): Promise<void> {
		return this.#conn.drained();
	}

	start(onData: (chunk: Uint8Array) => void, onClose: () => void): void {
		this.#onData = onData;
		this.#onClose = onClose;
		const pending = this.#pending;
		this.#pending = [];
		for (const chunk of pending) onData(chunk);
		if (this.#ended) onClose();
	}

	close(): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#conn.end();
		this.#onClose?.();
	}

	/** 对端关闭 */
	ended(): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#onClose?.();
	}
}

/** 运行器参数 */
interface RunnerOptions {
	dir: string;
	token: string;
	lock: DaemonLock;
	store: DaemonStore;
	build: string;
	modules: readonly DaemonModule[];
	resumed: boolean;
	log: (message: string) => void;
}

/** 内部守护进程 */
class DaemonRunner {
	readonly #dir: string;
	readonly #token: string;
	readonly #lock: DaemonLock;
	readonly #store: DaemonStore;
	readonly #build: string;
	readonly #startedAt = Date.now();
	readonly #table: UnitTable;
	readonly #connections = new Set<Session>();
	readonly #log: (message: string) => void;
	#listener: IpcListener | undefined;
	#idleTimer: NodeJS.Timeout | undefined;
	#closing = false;
	#shutdown: Promise<void> | undefined;
	#shutdownIncludeDetached = false;
	#finish: () => void = () => undefined;

	constructor(options: RunnerOptions) {
		this.#dir = options.dir;
		this.#token = options.token;
		this.#lock = options.lock;
		this.#store = options.store;
		this.#build = options.build;
		this.#log = options.log;
		this.#table = new UnitTable({
			dir: options.dir,
			store: options.store,
			modules: options.modules,
			resumed: options.resumed,
			onLivenessChange: () => this.#scheduleIdleExit(),
			log: options.log,
		});
	}

	get table(): UnitTable {
		return this.#table;
	}

	get welcome(): DaemonWelcome {
		return welcomeOf(this.#build, this.#startedAt, this.#table);
	}

	async run(): Promise<void> {
		await this.#table.start();
		await this.#listen();
		const finished = new Promise<void>((resolve) => {
			this.#finish = resolve;
		});
		this.#scheduleIdleExit();
		await finished;
	}

	shutdown(includeDetached = true): Promise<void> {
		this.#shutdown ??= (async () => {
			this.#shutdownIncludeDetached = includeDetached;
			this.#closing = true;
			clearTimeout(this.#idleTimer);
			this.#idleTimer = undefined;
			try {
				await this.#table.shutdown(this.#shutdownIncludeDetached);
			} catch (error) {
				this.#log(`unit shutdown failed: ${errorMessage(error)}`);
			}
			await this.#closeTransport();
			this.#store.close();
			this.#lock.release();
			removeDaemonPid(this.#dir);
			this.#finish();
		})();
		return this.#shutdown;
	}

	/** 监听端点 */
	async #listen(): Promise<void> {
		const endpoint = resolveDaemonEndpoint(this.#dir);
		removeStaleEndpoint(endpoint);
		this.#listener = await listenOnEndpoint(endpoint, (connection) => this.#accept(connection));
		writeDaemonPid(this.#dir, process.pid);
		// info 已成功监听：清除启动失败记录，允许后续客户端正常拉起
		await clearStartFailure(this.#dir);
		this.#log(`listening on ${describeEndpoint(endpoint)}`);
	}

	/** 接受连接 */
	#accept(connection: LineConnection): void {
		// 同一微任务内的控制事件合并为一次写入，顺序与入队一致。
		const holder: { session?: Session } = {};
		const events = new EventBatchQueue<string>((lines) => {
			const current = holder.session;
			if (!current || current.tunnel || connection.closed) return;
			connection.sendLines(lines);
		});
		const session: Session = {
			conn: connection,
			client: { connectionId: randomUUID(), pid: 0, build: '' },
			get closed() {
				return connection.closed;
			},
			send: (event: DaemonEvent) => {
				if (session.tunnel || connection.closed) return;
				session.events.push(JSON.stringify(event));
			},
			inFlight: new Map<string, AbortController>(),
			events,
		};
		holder.session = session;
		this.#connections.add(session);
		clearTimeout(this.#idleTimer);
		this.#idleTimer = undefined;
		connection.start(
			(line) => void this.#onLine(session, line),
			() => this.#onClose(session),
		);
	}

	/** 连接关闭 */
	#onClose(session: Session): void {
		this.#connections.delete(session);
		session.events.clear();
		for (const controller of session.inFlight.values()) controller.abort();
		session.inFlight.clear();
		session.tunnel?.ended();
		if (session.hello) this.#table.disconnected(session);
		this.#scheduleIdleExit();
	}

	/** 处理一行 */
	async #onLine(session: Session, line: string): Promise<void> {
		if (session.tunnel) return;
		if (!session.hello) {
			this.#handshake(session, line);
			return;
		}
		let id = 'unknown';
		try {
			const decoded: unknown = JSON.parse(line);
			if (isRecord(decoded) && typeof decoded.id === 'string') id = decoded.id;
			const request = parseRequest(decoded);
			if (this.#closing) throw new Error('daemon is restarting');
			if (request.op === 'attach') {
				await this.#attach(session, request);
				return;
			}
			const abortable = request.op === 'wait' || request.op === 'logs';
			const controller = abortable ? new AbortController() : undefined;
			if (controller) session.inFlight.set(id, controller);
			let result: unknown;
			try {
				result = await this.#dispatch(session, request, controller?.signal);
			} finally {
				if (controller && session.inFlight.get(id) === controller) session.inFlight.delete(id);
			}
			// 操作期间产生的事件先于响应写出，保持旧有的可见顺序。
			session.events.flush();
			session.conn.send(JSON.stringify({ id, ok: true, result }));
			if (request.op === 'shutdown') setTimeout(() => void this.shutdown(true), 10);
			if (request.op === 'upgrade' && (result as DaemonResults['upgrade']).reexec) {
				void this.#replace(session.hello).catch((error: unknown) => {
					this.#log(`daemon replacement failed: ${errorMessage(error)}`);
					process.exitCode = 1;
					void this.shutdown(false);
				});
			}
		} catch (error) {
			session.events.flush();
			if (!session.conn.closed) {
				session.conn.send(JSON.stringify({ id, ok: false, error: errorMessage(error) }));
			}
		}
	}

	/** 首行 hello */
	#handshake(session: Session, line: string): void {
		try {
			const hello = parseHello(line);
			if (hello.v !== DAEMON_PROTOCOL_VERSION) {
				throw new Error(`daemon protocol ${DAEMON_PROTOCOL_VERSION} does not match client ${hello.v}`);
			}
			if (hello.token !== this.#token) throw new Error('daemon authentication failed');
			if (this.#closing) throw new Error('daemon is shutting down');
			session.hello = hello;
			session.client = {
				connectionId: session.client.connectionId,
				pid: hello.client.pid,
				build: hello.client.build,
				session: hello.client.session,
				project: hello.client.project,
			};
			session.conn.send(JSON.stringify(this.welcome));
		} catch (error) {
			session.conn.send(JSON.stringify({ error: errorMessage(error) }));
			session.conn.end();
		}
	}

	/** 附加隧道 */
	async #attach(session: Session, request: Extract<DaemonRequest, { op: 'attach' }>): Promise<void> {
		const unit = this.#table.attachable(request.unit);
		const tunnel = new ServerTunnel(session.client, session.conn);
		session.conn.send(JSON.stringify({ id: request.id, ok: true, result: { unit } }));
		// 隧道接管连接后控制事件不能再写入同一连接。
		session.events.clear();
		session.tunnel = tunnel;
		session.conn.upgradeRaw((chunk) => tunnel.push(chunk));
		try {
			await this.#table.attach(request.unit, request.channel, tunnel);
		} catch (error) {
			this.#log(`unit rejected a tunnel: ${errorMessage(error)}`);
			tunnel.close();
		}
	}

	/** 分发操作 */
	async #dispatch(session: Session, request: DaemonOp, signal: AbortSignal | undefined): Promise<unknown> {
		switch (request.op) {
			case 'ping':
				return { pid: process.pid, build: this.#build } satisfies DaemonResults['ping'];
			case 'list':
				return this.#table.list(request);
			case 'describe':
				return this.#table.describe(request);
			case 'watch':
				return this.#table.watch(session);
			case 'open': {
				const { op: _op, ...open } = request;
				return this.#table.open(session, open);
			}
			case 'release':
				return this.#table.release(session, request.lease);
			case 'stop':
				return this.#table.stop(request);
			case 'restart':
				return this.#table.restart(request);
			case 'mode':
				return this.#table.mode(request);
			case 'logs':
				return this.#table.logs(request, signal);
			case 'wait':
				return this.#table.wait(request, signal);
			case 'send':
				return this.#table.send(request);
			case 'cancel': {
				const controller = session.inFlight.get(request.requestId);
				if (!controller) return { cancelled: false } satisfies DaemonResults['cancel'];
				session.inFlight.delete(request.requestId);
				controller.abort();
				return { cancelled: true } satisfies DaemonResults['cancel'];
			}
			case 'call':
				return this.#table.call(session, request);
			case 'attach':
				throw new Error('attach is handled before dispatch');
			case 'register':
				return this.#table.register(session, request);
			case 'unregister':
				return this.#table.unregister(session, request);
			case 'subscribe':
				return this.#table.subscribe(session, request);
			case 'upgrade': {
				const hello = session.hello;
				if (!hello || hello.client.exe.length === 0) return { reexec: false };
				const reexec = compareDaemonBuilds(hello.client.build, this.#build) > 0;
				if (reexec) this.#closing = true;
				return { reexec } satisfies DaemonResults['upgrade'];
			}
			case 'shutdown':
				this.#closing = true;
				return {} satisfies DaemonResults['shutdown'];
			default: {
				const unknown: { op: string } = request;
				throw new Error(`unknown daemon operation ${unknown.op}`);
			}
		}
	}

	/** 换届：保留脱离单位，重新拉起客户端构建 */
	async #replace(hello: DaemonHello | undefined): Promise<void> {
		if (!hello) return;
		await Promise.all([...this.#connections].map((session) => session.conn.drained()));
		await this.#table.prepareReexec();
		await this.#closeTransport();
		this.#store.close();
		this.#lock.release();
		removeDaemonPid(this.#dir);
		const [command, ...rest] = hello.client.exe;
		const child = spawn(command, [...rest, DAEMON_WORKER_ARG], {
			// 换届后的守护进程同样以运行时目录为工作目录，不继承项目目录。
			cwd: this.#dir,
			detached: true,
			windowsHide: true,
			stdio: 'ignore',
			env: { ...process.env, [DAEMON_RESUME_ENV]: '1' },
		});
		// 换届进程拉起失败只记录诊断，本进程仍按规划退出，由后续连接重新拉起。
		child.once('error', (error) => {
			this.#log(`failed to restart daemon: ${error.message}`);
		});
		child.unref();
		this.#finish();
	}

	/** 关闭连接与监听 */
	async #closeTransport(): Promise<void> {
		// 先断开连接：server.close 会等待现有连接结束，反过来会死锁。
		for (const session of this.#connections) session.conn.destroy();
		this.#connections.clear();
		await this.#listener?.close();
		this.#listener = undefined;
	}

	/** 空闲退出调度 */
	#scheduleIdleExit(): void {
		if (this.#closing || this.#connections.size > 0 || this.#table.keepsAlive()) {
			clearTimeout(this.#idleTimer);
			this.#idleTimer = undefined;
			return;
		}
		if (this.#idleTimer) return;
		this.#idleTimer = setTimeout(() => {
			this.#idleTimer = undefined;
			if (this.#closing || this.#connections.size > 0 || this.#table.keepsAlive()) return;
			void this.shutdown(false);
		}, IDLE_EXIT_GRACE_MS);
		this.#idleTimer.unref?.();
	}

}

/** 启动守护进程（另一个实例持锁时返回 undefined） */
export async function startUnifiedDaemon(
	options: UnifiedDaemonOptions,
): Promise<UnifiedDaemon | undefined> {
	ensureDaemonDir(options.dir);
	const resumed = process.env[DAEMON_RESUME_ENV] !== undefined;
	delete process.env[DAEMON_RESUME_ENV];
	const lock = await acquireDaemonLock(options.dir, resumed ? 10_000 : 0);
	if (!lock) return undefined;
	let store: DaemonStore | undefined;
	try {
		const token = await readOrCreateDaemonToken(options.dir);
		store = openDaemonStore(options.dir);
		const runner = new DaemonRunner({
			token,
			lock,
			store,
			build: options.build,
			modules: options.modules ?? DAEMON_MODULES,
			resumed,
			log: options.log ?? (() => undefined),
			dir: options.dir,
		});
		const endpoint = resolveDaemonEndpoint(options.dir);
		return {
			table: runner.table,
			welcome: runner.welcome,
			endpoint: describeEndpoint(endpoint),
			run: () => runner.run(),
			shutdown: () => runner.shutdown(true),
		};
	} catch (error) {
		store?.close();
		lock.release();
		throw error;
	}
}

/** 守护进程入口：从环境变量启动并等待退出 */
export async function startDaemonFromEnvironment(build: string): Promise<void> {
	const userDataDir = process.env.YUNA_DAEMON_USER_DATA_DIR;
	const dir = userDataDir ? resolveDaemonDir(userDataDir) : process.env.YUNA_DAEMON_DIR;
	if (!dir) throw new Error('missing daemon runtime directory');
	let daemon: UnifiedDaemon | undefined;
	try {
		daemon = await startUnifiedDaemon({
			dir,
			build,
			log: (message) => process.stderr.write(`[daemon] ${message}\n`),
		});
	} catch (error) {
		// info 启动前失败（目录/凭据/锁等）：仍持锁阶段写入失败记录，供客户端跨调用退避
		await recordStartFailure(dir, error, resolveDaemonAddress(dir)).catch(() => undefined);
		throw error;
	}
	if (!daemon) {
		// 已有实例：本进程无需驻留。
		return;
	}
	const stop = (): void => {
		void daemon.shutdown();
	};
	process.on('SIGINT', stop);
	process.on('SIGTERM', stop);
	try {
		await daemon.run();
	} catch (error) {
		// info 监听失败：先释放锁与存储，再记录失败，避免后续实例被残留锁挡住
		await daemon.shutdown().catch(() => undefined);
		await recordStartFailure(dir, error, resolveDaemonAddress(dir)).catch(() => undefined);
		throw error;
	}
}

/** 校验 hello */
function parseHello(line: string): DaemonHello {
	const value: unknown = JSON.parse(line);
	if (!isRecord(value) || typeof value.v !== 'number' || typeof value.token !== 'string' || !isRecord(value.client)) {
		throw new Error('malformed daemon hello');
	}
	const client = value.client;
	if (
		typeof client.pid !== 'number' ||
		typeof client.build !== 'string' ||
		!Array.isArray(client.exe) ||
		!client.exe.every((part) => typeof part === 'string')
	) {
		throw new Error('malformed daemon hello client');
	}
	return value as unknown as DaemonHello;
}

/** 校验请求 */
function parseRequest(value: unknown): DaemonRequest {
	if (!isRecord(value) || typeof value.id !== 'string' || typeof value.op !== 'string') {
		throw new Error('malformed daemon request');
	}
	return value as unknown as DaemonRequest;
}

/** 是否记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

/** 提取错误消息 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 导出连接工具供客户端复用 */
export { connectToEndpoint };
