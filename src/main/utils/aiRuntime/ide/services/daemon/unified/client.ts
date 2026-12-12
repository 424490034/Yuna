/**
 * client — 应用侧统一守护进程客户端。
 *
 * 按需拉起守护进程、完成 hello 握手、关联请求响应、转发事件，
 * 并在连接断开后重连（租约由调用方重新获取，不静默续租）。
 */

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import type {
	DaemonClient,
	DaemonCompletionEvent,
	DaemonHello,
	DaemonNotifyEvent,
	DaemonOp,
	DaemonResult,
	DaemonTunnel,
	DaemonUnitEvent,
	DaemonWelcome,
	OpenRequest,
	OpenResult,
	UnitRef,
} from './protocol';
import { compareDaemonBuilds, DAEMON_PROTOCOL_VERSION, DAEMON_WORKER_ARG } from './protocol';
import { clearTimedCache, createTimedCache, readTimedCache, writeTimedCache } from '../daemonCacheCore';
import { ensureDaemonDir, readOrCreateDaemonToken, resolveDaemonEndpoint } from './paths';
import { readStartFailure, resolveDaemonAddress, startBackoffError, startRetryAt } from './startFailureCore';
import { CompletionAckQueue } from './subscriptionAcks';
import {
	connectToEndpoint,
	describeEndpoint,
	type LineConnection,
} from './ipc';

/** 连接重试间隔（毫秒） */
const CONNECT_RETRY_MS = 50;

/** 默认连接预算（毫秒） */
const DEFAULT_CONNECT_TIMEOUT_MS = 30_000;

/** 常规请求超时（毫秒） */
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/** 凭据缓存有效期（毫秒） */
const TOKEN_CACHE_TTL_MS = 60_000;

/** 回执合并失败后的重试间隔（毫秒） */
const ACK_RETRY_MS = 250;

/** 回执合并最大重试次数 */
const MAX_ACK_RETRIES = 3;

/** 客户端选项 */
export interface UnifiedDaemonClientOptions {
	/** 运行时目录 */
	dir: string;
	/** 客户端构建标识 */
	build: string;
	/** 重入守护进程的命令（不含 worker 选择器） */
	exe?: string[];
	connectTimeoutMs?: number;
	requestTimeoutMs?: number;
	session?: string;
	project?: string;
	log?(message: string): void;
}

/** 订阅记录 */
interface Subscription {
	subscriptionId: string;
	completions: Set<(event: DaemonCompletionEvent) => void>;
	notifies: Set<(event: DaemonNotifyEvent) => void>;
}

/** 待结算请求 */
interface Pending {
	resolve(line: string): void;
	reject(error: Error): void;
	timer: NodeJS.Timeout;
	cleanup(): void;
}

/** 连接状态 */
interface Link {
	conn: LineConnection;
	welcome: DaemonWelcome;
}

/** 客户端隧道 */
class ClientTunnel implements DaemonTunnel {
	readonly unit: DaemonTunnel['unit'];
	readonly #conn: LineConnection;
	#pending: Uint8Array[] = [];
	#onData: ((chunk: Uint8Array) => void) | undefined;
	#onClose: ((reason: string | null) => void) | undefined;
	#closed = false;

	constructor(unit: DaemonTunnel['unit'], conn: LineConnection) {
		this.unit = unit;
		this.#conn = conn;
	}

	push(chunk: Uint8Array): void {
		if (this.#onData) this.#onData(chunk);
		else this.#pending.push(chunk);
	}

	ended(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#onClose?.(null);
	}

	send(data: string | Uint8Array): boolean {
		if (this.#closed) return false;
		const buffer = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
		return this.#conn.sendRaw(buffer);
	}

	drained(): Promise<void> {
		return this.#conn.drained();
	}

	start(onData: (chunk: Uint8Array) => void, onClose: (reason: string | null) => void): void {
		this.#onData = onData;
		this.#onClose = onClose;
		const pending = this.#pending;
		this.#pending = [];
		for (const chunk of pending) onData(chunk);
		if (this.#closed) onClose(null);
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#conn.end();
	}

	ref(): void {
		this.#conn.ref();
	}

	unref(): void {
		this.#conn.unref();
	}
}

/** 客户端实现 */
class UnifiedDaemonClient implements DaemonClient {
	readonly #options: UnifiedDaemonClientOptions;
	readonly #pending = new Map<string, Pending>();
	readonly #subscriptions = new Map<string, Subscription>();
	readonly #unitSinks = new Set<(event: DaemonUnitEvent) => void>();
	readonly #reconnectSinks = new Set<() => void>();
	readonly #tokenCache = createTimedCache<string>();
	readonly #ackQueue = new CompletionAckQueue();
	#link: Link | undefined;
	#connecting: Promise<Link> | undefined;
	#closed = false;
	#watching = false;
	#reconnectTimer: NodeJS.Timeout | undefined;
	#ackScheduled = false;
	#ackRetryTimer: NodeJS.Timeout | undefined;
	#ackRetryAttempts = 0;
	#hadLink = false;
	#upgradeAttempts = new Set<string>();

	constructor(options: UnifiedDaemonClientOptions) {
		this.#options = options;
	}

	get welcome(): DaemonWelcome {
		if (!this.#link) throw new Error('daemon client is not connected yet');
		return this.#link.welcome;
	}

	async connect(): Promise<void> {
		await this.#ensureLink();
	}

	async request<O extends DaemonOp>(operation: O, signal?: AbortSignal): Promise<DaemonResult<O['op']>> {
		const link = await this.#ensureLink();
		const id = randomUUID();
		const response = await this.#sendAndWait(
			link.conn,
			{ id, ...operation },
			signal,
			timeoutOf(operation, this.#options),
		);
		if (!response.ok) throw new Error(response.error);
		return response.result as DaemonResult<O['op']>;
	}

	async open(request: OpenRequest, signal?: AbortSignal): Promise<OpenResult> {
		return this.request({ op: 'open', ...request }, signal);
	}

	async release(lease: string): Promise<void> {
		await this.request({ op: 'release', lease });
	}

	async call<T>(
		module: string,
		method: string,
		params?: unknown,
		options?: { unit?: UnitRef; signal?: AbortSignal },
	): Promise<T> {
		const result = await this.request(
			{ op: 'call', module, method, params, unit: options?.unit },
			options?.signal,
		);
		return result.result as T;
	}

	async logs(
		unit: UnitRef,
		options?: {
			lines?: number;
			head?: boolean;
			grep?: string;
			follow?: boolean;
			cursor?: number;
			timeoutMs?: number;
		},
		signal?: AbortSignal,
	): Promise<DaemonResult<'logs'>> {
		return this.request(
			{
				op: 'logs',
				unit,
				lines: options?.lines ?? 200,
				head: options?.head ?? false,
				follow: options?.follow ?? false,
				...(options?.grep === undefined ? {} : { grep: options.grep }),
				...(options?.cursor === undefined ? {} : { cursor: options.cursor }),
				timeoutMs: options?.timeoutMs ?? 1_000,
			},
			signal,
		);
	}

	async attach(unit: UnitRef, channel?: string, signal?: AbortSignal): Promise<DaemonTunnel> {
		const link = await this.#dialWithHello();
		const id = randomUUID();
		try {
			const response = await new Promise<{ ok: true; result: unknown } | { ok: false; error: string }>(
				(resolve, reject) => {
					const timer = setTimeout(() => {
						reject(new Error('daemon attach request timed out'));
					}, DEFAULT_REQUEST_TIMEOUT_MS);
					timer.unref?.();
					const abort = (): void => {
						clearTimeout(timer);
						reject(new Error('daemon attach request aborted'));
					};
					signal?.addEventListener('abort', abort, { once: true });
					link.conn.start(
						(line) => {
							try {
								const parsed: unknown = JSON.parse(line);
								if (!isRecord(parsed) || parsed.id !== id) return;
								clearTimeout(timer);
								signal?.removeEventListener('abort', abort);
								if (parsed.ok === true) resolve({ ok: true, result: parsed.result });
								else resolve({ ok: false, error: typeof parsed.error === 'string' ? parsed.error : 'attach failed' });
							} catch (error) {
								reject(error instanceof Error ? error : new Error(String(error)));
							}
						},
						() => {
							clearTimeout(timer);
							signal?.removeEventListener('abort', abort);
							reject(new Error('daemon closed before attach reply'));
						},
					);
					link.conn.send(JSON.stringify({ id, op: 'attach', unit, channel }));
				},
			);
			if (!response.ok) throw new Error(response.error);
			const snapshot = response.result as { unit: DaemonTunnel['unit'] };
			const tunnel = new ClientTunnel(snapshot.unit, link.conn);
			link.conn.upgradeRaw((chunk) => tunnel.push(chunk));
			return tunnel;
		} catch (error) {
			link.conn.destroy();
			throw error;
		}
	}

	onCompletion(owner: string, sink: (event: DaemonCompletionEvent) => void): () => void {
		const subscription = this.#subscription(owner);
		subscription.completions.add(sink);
		return () => {
			subscription.completions.delete(sink);
		};
	}

	onNotify(owner: string, sink: (event: DaemonNotifyEvent) => void): () => void {
		const subscription = this.#subscription(owner);
		subscription.notifies.add(sink);
		return () => {
			subscription.notifies.delete(sink);
		};
	}

	onUnit(sink: (event: DaemonUnitEvent) => void): () => void {
		this.#unitSinks.add(sink);
		void this.#ensureWatch();
		return () => {
			this.#unitSinks.delete(sink);
		};
	}

	onReconnect(sink: () => void): () => void {
		this.#reconnectSinks.add(sink);
		return () => {
			this.#reconnectSinks.delete(sink);
		};
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		clearTimeout(this.#reconnectTimer);
		this.#reconnectTimer = undefined;
		clearTimeout(this.#ackRetryTimer);
		this.#ackRetryTimer = undefined;
		this.#ackRetryAttempts = 0;
		this.#ackQueue.clear();
		clearTimedCache(this.#tokenCache);
		this.#link?.conn.destroy();
		this.#link = undefined;
		for (const [id, pending] of this.#pending) {
			clearTimeout(pending.timer);
			pending.cleanup();
			pending.reject(new Error('daemon client closed'));
			this.#pending.delete(id);
		}
	}

	/** 取或创建订阅 */
	#subscription(owner: string): Subscription {
		let subscription = this.#subscriptions.get(owner);
		if (!subscription) {
			subscription = { subscriptionId: randomUUID(), completions: new Set(), notifies: new Set() };
			this.#subscriptions.set(owner, subscription);
			void this.#publishSubscription(owner, subscription);
		}
		return subscription;
	}

	/** 发布订阅 */
	async #publishSubscription(owner: string, subscription: Subscription): Promise<void> {
		try {
			await this.request({ op: 'subscribe', subscriptionId: subscription.subscriptionId, owners: [owner] });
		} catch {
			// 订阅失败不阻塞调用方；重连后会再次发布。
		}
	}

	/** 累积一条完成回执并调度批量提交 */
	#queueAck(owner: string, completionId: string): void {
		this.#ackQueue.add(owner, completionId);
		// 新回执到达说明链路仍活跃，重置重试预算。
		this.#ackRetryAttempts = 0;
		this.#scheduleAcks();
	}

	/** 调度回执批量提交（同一微任务只提交一次） */
	#scheduleAcks(): void {
		if (this.#ackScheduled || this.#closed) return;
		this.#ackScheduled = true;
		queueMicrotask(() => {
			this.#ackScheduled = false;
			void this.#flushAcks();
		});
	}

	/** 批量提交回执；失败时恢复并稍后重试 */
	async #flushAcks(): Promise<void> {
		if (this.#closed) return;
		const groups = this.#ackQueue.drain();
		if (!groups) return;
		const owners = groups.map((group) => group.owner);
		const acks = groups.flatMap((group) => group.completionIds);
		const subscriptionId = this.#subscriptionIdOf(owners);
		try {
			await this.request({ op: 'subscribe', subscriptionId, owners, acks });
			this.#ackRetryAttempts = 0;
		} catch {
			if (this.#closed) return;
			this.#ackQueue.restore(groups);
			this.#scheduleAckRetry();
		}
	}

	/** 取回执批次使用的订阅标识 */
	#subscriptionIdOf(owners: readonly string[]): string {
		for (const owner of owners) {
			const subscription = this.#subscriptions.get(owner);
			if (subscription) return subscription.subscriptionId;
		}
		return randomUUID();
	}

	/** 回执提交失败后的有界延迟重试；超出预算后等待下次事件或重连 */
	#scheduleAckRetry(): void {
		if (this.#ackRetryTimer || this.#closed || this.#ackRetryAttempts >= MAX_ACK_RETRIES) return;
		const delay = ACK_RETRY_MS * 2 ** this.#ackRetryAttempts;
		this.#ackRetryAttempts += 1;
		this.#ackRetryTimer = setTimeout(() => {
			this.#ackRetryTimer = undefined;
			this.#scheduleAcks();
		}, delay);
		this.#ackRetryTimer.unref?.();
	}

	/** 确保 watch 已发送 */
	async #ensureWatch(): Promise<void> {
		if (this.#watching || this.#closed) return;
		try {
			await this.request({ op: 'watch' });
			this.#watching = true;
		} catch {
			// 重连后由 #onLink 重新发送。
		}
	}

	/** 发送并等待响应 */
	#sendAndWait(
		conn: LineConnection,
		envelope: { id: string } & DaemonOp,
		signal: AbortSignal | undefined,
		timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
	): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
		if (signal?.aborted) throw new Error(`daemon ${envelope.op} request aborted`);
		return new Promise((resolve, reject) => {
			const id = envelope.id;
			const abort = (): void => this.#settle(id, new Error(`daemon ${envelope.op} request aborted`));
			const timer = setTimeout(() => {
				this.#settle(id, new Error(`daemon ${envelope.op} request timed out after ${timeoutMs}ms`));
			}, timeoutMs);
			timer.unref?.();
			const cleanup = (): void => {
				signal?.removeEventListener('abort', abort);
			};
			this.#pending.set(id, {
				resolve: (line) => resolve(parseResponse(line)),
				reject,
				timer,
				cleanup,
			});
			signal?.addEventListener('abort', abort, { once: true });
			conn.send(JSON.stringify(envelope));
		});
	}

	/** 结算待处理请求 */
	#settle(id: string, error: Error): void {
		const pending = this.#pending.get(id);
		if (!pending) return;
		clearTimeout(pending.timer);
		pending.cleanup();
		this.#pending.delete(id);
		pending.reject(error);
	}

	/** 确保连接可用 */
	#ensureLink(): Promise<Link> {
		if (this.#closed) return Promise.reject(new Error('daemon client is closed'));
		if (this.#link && !this.#link.conn.closed) return Promise.resolve(this.#link);
		if (this.#connecting) return this.#connecting;
		this.#connecting = this.#connect().finally(() => {
			this.#connecting = undefined;
		});
		return this.#connecting;
	}

	/** 建立连接（必要时拉起守护进程） */
	async #connect(): Promise<Link> {
		const deadline = Date.now() + (this.#options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS);
		let spawned = false;
		let lastError: unknown;
		for (;;) {
			try {
				const link = await this.#dialWithHello();
				this.#adoptLink(link);
				return link;
			} catch (error) {
				lastError = error;
			}
			if (Date.now() >= deadline) break;
			if (!spawned) {
				spawned = true;
				// info 最近一次失败仍在退避窗口内：拒绝本次 spawn，避免每次拨号都拉起守护进程
				const failure = await readStartFailure(this.#options.dir).catch(() => undefined);
				if (
					failure &&
					failure.address === resolveDaemonAddress(this.#options.dir) &&
					Date.now() < startRetryAt(failure)
				) {
					throw startBackoffError(failure, this.#options.dir);
				}
				this.#spawnDaemon();
			}
			await delay(CONNECT_RETRY_MS);
		}
		throw new Error(
			`failed to reach daemon at ${describeEndpoint(resolveDaemonEndpoint(this.#options.dir))}: ${
				lastError instanceof Error ? lastError.message : String(lastError)
			}`,
		);
	}

	/** 接管连接 */
	#adoptLink(link: Link): void {
		this.#link = link;
		link.conn.start(
			(line) => this.#onLine(line),
			() => this.#onClose(link),
		);
		if (this.#hadLink) {
			this.#watching = false;
			for (const sink of this.#reconnectSinks) sink();
			for (const [owner, subscription] of this.#subscriptions) {
				void this.#publishSubscription(owner, subscription);
			}
			if (this.#ackQueue.size > 0) {
				this.#ackRetryAttempts = 0;
				this.#scheduleAcks();
			}
			if (this.#unitSinks.size > 0) void this.#ensureWatch();
		}
		this.#hadLink = true;
		if (compareDaemonBuilds(this.#options.build, link.welcome.daemon.build) > 0) {
			void this.#requestUpgrade(link.welcome.daemon.build);
		}
	}

	/** 请求守护进程换届到当前客户端构建（每次目标构建只尝试一次） */
	async #requestUpgrade(targetBuild: string): Promise<void> {
		if (this.#upgradeAttempts.has(targetBuild)) return;
		this.#upgradeAttempts.add(targetBuild);
		try {
			await this.request({ op: 'upgrade' });
		} catch {
			// 换届失败不阻塞调用方：下次连接仍按构建比较重试。
			this.#upgradeAttempts.delete(targetBuild);
		}
	}

	/** 连接关闭 */
	#onClose(link: Link): void {
		if (this.#link === link) this.#link = undefined;
		this.#watching = false;
		for (const [id, pending] of this.#pending) {
			clearTimeout(pending.timer);
			pending.cleanup();
			pending.reject(new Error('daemon connection closed'));
			this.#pending.delete(id);
		}
		if (this.#closed) return;
		if (this.#unitSinks.size > 0 || this.#subscriptions.size > 0) this.#scheduleReconnect();
	}

	/** 延迟重连 */
	#scheduleReconnect(): void {
		if (this.#reconnectTimer || this.#closed) return;
		this.#reconnectTimer = setTimeout(() => {
			this.#reconnectTimer = undefined;
			void this.#ensureLink().catch(() => this.#scheduleReconnect());
		}, 250);
		this.#reconnectTimer.unref?.();
	}

	/** 处理一行 */
	#onLine(line: string): void {
		let parsed: unknown;
		try {
			parsed = JSON.parse(line);
		} catch {
			return;
		}
		if (!isRecord(parsed)) return;
		if (typeof parsed.id === 'string') {
			const pending = this.#pending.get(parsed.id);
			if (!pending) return;
			clearTimeout(pending.timer);
			pending.cleanup();
			this.#pending.delete(parsed.id);
			pending.resolve(line);
			return;
		}
		if (parsed.ev === 'unit') {
			const event = parsed as unknown as DaemonUnitEvent;
			for (const sink of this.#unitSinks) sink(event);
			return;
		}
		if (parsed.ev === 'completed') {
			const event = parsed as unknown as DaemonCompletionEvent;
			const subscription = this.#subscriptions.get(event.owner);
			for (const sink of subscription?.completions ?? []) sink(event);
			if (subscription) this.#queueAck(event.owner, event.completionId);
			return;
		}
		if (parsed.ev === 'notify') {
			const event = parsed as unknown as DaemonNotifyEvent;
			const subscription = this.#subscriptions.get(event.owner);
			for (const sink of subscription?.notifies ?? []) sink(event);
		}
	}

	/** 拨号并握手 */
	async #dialWithHello(): Promise<Link> {
		const endpoint = resolveDaemonEndpoint(this.#options.dir);
		const conn = await connectToEndpoint(endpoint, 2_000);
		try {
			const token = await this.#readToken();
			const welcome = await this.#handshake(conn, token);
			return { conn, welcome };
		} catch (error) {
			conn.destroy();
			throw error;
		}
	}

	/** 读取凭据（短 TTL 缓存，失败不缓存） */
	async #readToken(): Promise<string> {
		const cached = readTimedCache(this.#tokenCache);
		if (cached !== undefined) return cached;
		const token = await readOrCreateDaemonToken(this.#options.dir);
		writeTimedCache(this.#tokenCache, token, { ttlMs: TOKEN_CACHE_TTL_MS });
		return token;
	}

	/** hello 握手 */
	#handshake(conn: LineConnection, token: string): Promise<DaemonWelcome> {
		return new Promise<DaemonWelcome>((resolve, reject) => {
			let welcomed = false;
			const timer = setTimeout(() => {
				conn.destroy();
				reject(new Error('daemon did not answer the hello'));
			}, 5_000);
			timer.unref?.();
			conn.start(
				(line) => {
					if (welcomed) return;
					welcomed = true;
					clearTimeout(timer);
					try {
						const parsed: unknown = JSON.parse(line);
						if (isRecord(parsed) && typeof parsed.error === 'string') {
							// 鉴权失败说明缓存凭据可能已轮换，下一轮重新读取。
							if (parsed.error.includes('authentication')) clearTimedCache(this.#tokenCache);
							reject(new Error(parsed.error));
							return;
						}
						if (!isWelcome(parsed)) {
							reject(new Error('malformed daemon welcome'));
							return;
						}
						resolve(parsed);
					} catch (error) {
						reject(error instanceof Error ? error : new Error(String(error)));
					}
				},
				() => {
					if (!welcomed) {
						clearTimeout(timer);
						reject(new Error('daemon closed before welcome'));
					}
				},
			);
			const hello: DaemonHello = {
				v: DAEMON_PROTOCOL_VERSION,
				token,
				client: {
					pid: process.pid,
					build: this.#options.build,
					exe: this.#options.exe ?? [],
					session: this.#options.session,
					project: this.#options.project,
				},
			};
			conn.send(JSON.stringify(hello));
		});
	}

	/** 拉起守护进程 */
	#spawnDaemon(): void {
		const exe = this.#options.exe;
		if (!exe || exe.length === 0) return;
		try {
			ensureDaemonDir(this.#options.dir);
		} catch (error) {
			// 运行时目录不可用时只记录诊断，连接循环仍按预算重试，不阻断宿主启动。
			this.#options.log?.(
				`daemon runtime dir is unavailable: ${error instanceof Error ? error.message : String(error)}`,
			);
			return;
		}
		const [command, ...rest] = exe;
		const child = spawn(command, [...rest, DAEMON_WORKER_ARG], {
			// 常驻进程以运行时目录为工作目录，避免在 Windows 上占用项目目录。
			cwd: this.#options.dir,
			detached: true,
			windowsHide: true,
			stdio: 'ignore',
			env: {
				...process.env,
				ELECTRON_RUN_AS_NODE: '1',
				YUNA_DAEMON_UNIFIED: '1',
				YUNA_DAEMON_DIR: this.#options.dir,
				YUNA_DAEMON_BUILD: this.#options.build,
			},
		});
		// 拉起失败只记录诊断，连接循环继续重试，最终由调用方得到统一错误。
		child.once('error', (error) => {
			this.#options.log?.(`failed to spawn daemon: ${error.message}`);
		});
		child.unref();
	}
}

/** 创建客户端（不立即连接） */
export function createUnifiedDaemonClient(options: UnifiedDaemonClientOptions): DaemonClient {
	ensureDaemonDir(options.dir);
	return new UnifiedDaemonClient(options);
}

/** 计算请求超时 */
function timeoutOf(operation: DaemonOp, options: UnifiedDaemonClientOptions): number {
	const extra = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
	switch (operation.op) {
		case 'wait':
		case 'logs':
			return operation.timeoutMs + 5_000;
		case 'stop':
			return operation.timeoutMs + 5_000;
		case 'open':
			return (operation.proc?.ready?.timeoutMs ?? extra) + 5_000;
		default:
			return extra;
	}
}

/** 解析响应 */
function parseResponse(line: string): { ok: true; result: unknown } | { ok: false; error: string } {
	const parsed: unknown = JSON.parse(line);
	if (!isRecord(parsed)) return { ok: false, error: 'malformed daemon response' };
	if (parsed.ok === true) return { ok: true, result: parsed.result };
	return { ok: false, error: typeof parsed.error === 'string' ? parsed.error : 'daemon request failed' };
}

/** 欢迎帧校验 */
function isWelcome(value: unknown): value is DaemonWelcome {
	if (!isRecord(value) || typeof value.v !== 'number' || !isRecord(value.daemon)) return false;
	return typeof value.daemon.pid === 'number' && typeof value.daemon.build === 'string';
}

/** 是否记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

/** 延迟 */
function delay(ms: number): Promise<void> {
	return new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});
}
