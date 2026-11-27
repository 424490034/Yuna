/**
 * daemonClient — 应用侧的守护进程客户端。
 *
 * 职责：按需拉起守护进程（detached Node 子进程）、建立长连接、
 * 按请求标识关联响应、在连接断开时拒绝在途请求。
 * 守护进程不可用时抛出明确错误，由上层决定降级还是中断。
 */

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
	clearTimedCache,
	createTimedCache,
	readTimedCache,
	writeTimedCache,
	type TimedCache,
} from './daemonCacheCore';
import { readOrCreateCredential } from './credentialCore';
import { readEndpointPort, resolveDaemonEndpoint, type DaemonEndpoint } from './endpointCore';
import { errorMessage } from './errorMessageCore';
import { DaemonRequestRegistry, connectDaemonSocket, type DaemonSocket } from './protocolClient';
import { parseDaemonWireRequest } from './protocolCore';
import type { DaemonOperation, DaemonWireRequest } from './protocolTypes';
import { registerDaemonPresence } from './presenceCore';
import { canonicalProjectDir, daemonRuntimeDir } from './scopeCore';

/** 客户端选项 */
export type DaemonClientOptions = {
	/** 用户数据目录（运行时根） */
	userDataDir: string;
	/** 主项目根 */
	projectDir: string;
	/** 守护进程脚本路径（开发期源码 / 生产期打包资源） */
	brokerScriptPath: string;
	/** 连接超时（毫秒） */
	connectTimeoutMs?: number;
	/** 诊断输出 */
	log?: (message: string) => void;
};

/** 守护进程客户端 */
export type DaemonClient = {
	/** 发起一次请求 */
	request: (operation: DaemonOperation) => Promise<unknown>;
	/** 订阅守护进程推送的完成事件 */
	onCompletion: (handler: (notification: unknown) => void) => () => void;
	/** 关闭客户端 */
	close: () => void;
	/** 当前作用域的运行时目录 */
	runtimeDir: string;
};

/** 连接重试间隔（毫秒） */
const CONNECT_RETRY_MS = 50;

/** 守护进程连接与拉起的默认预算（毫秒） */
const DEFAULT_CONNECT_TIMEOUT_MS = 30_000;

/** 常规请求的默认超时（毫秒） */
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/** 凭据缓存有效期（毫秒） */
const TOKEN_CACHE_TTL_MS = 60_000;

/** 端点缓存有效期（毫秒）：端口文件变化后由连接失败提前失效 */
const ENDPOINT_CACHE_TTL_MS = 1_000;

/**
 * 按操作计算请求超时（毫秒）：等待类操作按其自身等待窗口放宽。
 * @param operation 操作
 * @returns 超时时长
 */
function requestTimeoutMs(operation: DaemonOperation): number {
	switch (operation.op) {
		case 'wait':
		case 'logs':
		case 'stop':
			return operation.timeoutMs + 5_000;
		case 'start':
			return (operation.spec.ready?.timeoutMs ?? 30_000) + 5_000;
		default:
			return DEFAULT_REQUEST_TIMEOUT_MS;
	}
}

/**
 * 计算作用域运行时目录。
 * @param userDataDir 用户数据目录
 * @param projectDir 主项目根
 * @returns 运行时目录
 */
export function resolveClientRuntimeDir(userDataDir: string, projectDir: string): string {
	return daemonRuntimeDir(userDataDir, canonicalProjectDir(projectDir));
}

/**
 * 拉起守护进程（detached Node 子进程）。
 * @param options 客户端选项
 * @param runtimeDir 作用域运行时目录
 */
function spawnBroker(options: DaemonClientOptions, runtimeDir: string): void {
	if (!fs.existsSync(options.brokerScriptPath)) {
		throw new Error(`daemon broker script is missing: ${options.brokerScriptPath}`);
	}
	// info 守护进程的 stderr 落盘到作用域目录：启动失败时可直接读到原因
	const logPath = path.join(runtimeDir, 'broker.log');
	const logFd = fs.openSync(logPath, 'a');
	let child;
	try {
		child = spawn(process.execPath, [options.brokerScriptPath], {
			detached: true,
			windowsHide: true,
			// info 常驻进程脱离调用方 cwd：Windows 上运行中的进程会占死其项目目录
			cwd: runtimeDir,
			stdio: ['ignore', 'ignore', logFd],
			env: {
				...process.env,
				ELECTRON_RUN_AS_NODE: '1',
				YUNA_DAEMON_PROJECT_DIR: options.projectDir,
				YUNA_DAEMON_RUNTIME_DIR: runtimeDir,
				YUNA_DAEMON_USER_DATA_DIR: options.userDataDir,
			},
		});
	} finally {
		fs.closeSync(logFd);
	}
	child.unref();
}

/**
 * 解析当前可用的端点（TCP 形态需先读端口文件）。
 * @param runtimeDir 作用域运行时目录
 * @param cache 端点短 TTL 缓存
 * @returns 端点；端口文件尚未写入时为 null
 */
function resolveLiveEndpoint(runtimeDir: string, cache: TimedCache<DaemonEndpoint>): DaemonEndpoint | null {
	const endpoint = resolveDaemonEndpoint(runtimeDir);
	if (endpoint.kind === 'unix') {
		return endpoint;
	}
	const cached = readTimedCache(cache);
	if (cached) {
		return cached;
	}
	const port = readEndpointPort(endpoint.portFile);
	if (!port) {
		// 端口文件尚未就绪属于暂时状态，不写入缓存。
		return null;
	}
	const live: DaemonEndpoint = { ...endpoint, port };
	writeTimedCache(cache, live, { ttlMs: ENDPOINT_CACHE_TTL_MS });
	return live;
}

/**
 * 创建守护进程客户端。
 * @param options 客户端选项
 * @returns 客户端实例
 */
export async function createDaemonClient(options: DaemonClientOptions): Promise<DaemonClient> {
	const runtimeDir = resolveClientRuntimeDir(options.userDataDir, options.projectDir);
	fs.mkdirSync(runtimeDir, { recursive: true });
	const timeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
	const registry = new DaemonRequestRegistry();
	const completionHandlers = new Set<(notification: unknown) => void>();
	const tokenCache = createTimedCache<string>();
	const endpointCache = createTimedCache<DaemonEndpoint>();
	// info 在场标记代表「本应用进程在此作用域内存活」（与连接是否打开无关）：
	// info 守护进程据此决定能否空闲退出——连接短暂断开不应导致受监管服务被停掉。
	// info 标记随进程消亡而失效（守护进程按 PID 存活探测回收），不随客户端关闭而删除。
	registerDaemonPresence(runtimeDir);
	let socket: DaemonSocket | null = null;
	let closed = false;

	/** 读取凭据：短 TTL 缓存，读取失败不缓存 */
	const readToken = async (): Promise<string> => {
		const cached = readTimedCache(tokenCache);
		if (cached !== undefined) return cached;
		const token = await readOrCreateCredential(path.join(runtimeDir, 'token'));
		writeTimedCache(tokenCache, token, { ttlMs: TOKEN_CACHE_TTL_MS });
		return token;
	};

	/** 建立连接（必要时拉起守护进程） */
	const connect = async (): Promise<DaemonSocket> => {
		if (socket && socket.isOpen()) {
			return socket;
		}
		const deadline = Date.now() + timeoutMs;
		let lastError: unknown = null;
		let spawnAttempted = false;
		for (;;) {
			if (closed) {
				throw new Error('daemon client is closed');
			}
			const endpoint = resolveLiveEndpoint(runtimeDir, endpointCache);
			if (endpoint) {
				try {
					const connected = await connectDaemonSocket(endpoint, { timeoutMs: 2000 });
					socket = connected;
					connected.onLine((line) => {
						handleLine(line);
					});
					return connected;
				} catch (err) {
					// 连接失败可能是端口已更换：清掉端点缓存后按新端口重试。
					lastError = err;
					clearTimedCache(endpointCache);
				}
			}
			if (Date.now() >= deadline) {
				break;
			}
			// info 连接失败即尝试拉起守护进程（端口文件可能是上一次运行的残留）
			if (!spawnAttempted) {
				spawnAttempted = true;
				try {
					spawnBroker(options, runtimeDir);
				} catch (err) {
					lastError = err;
				}
			}
			await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS));
		}
		throw new Error(
			`failed to reach the daemon broker in ${runtimeDir} after ${timeoutMs}ms: ${errorMessage(lastError)}`,
		);
	};

	/** 处理一行线上数据（响应或推送事件） */
	const handleLine = (line: string): void => {
		let parsed: unknown;
		try {
			parsed = JSON.parse(line);
		} catch {
			// info 不可解析的行：忽略（不猜测其含义）
			return;
		}
		if (typeof parsed !== 'object' || parsed === null) {
			return;
		}
		const record = parsed as { id?: unknown; ok?: unknown; result?: unknown; error?: unknown };
		if (typeof record.id === 'string' && record.id !== '') {
			registry.settle(record.id, line);
			return;
		}
		if (record.ok === undefined && 'event' in record) {
			for (const handler of completionHandlers) {
				handler(parsed);
			}
			// info 回执：消费方已处理该完成事件，守护进程据此移除待投递项
			const completionId = (parsed as { completionId?: unknown }).completionId;
			if (typeof completionId === 'string' && completionId) {
				pendingAcks.add(completionId);
				scheduleAckFlush();
			}
		}
	};

	/** 待回执的完成事件标识 */
	const pendingAcks = new Set<string>();
	/** 是否已调度回执批次 */
	let ackFlushScheduled = false;

	/** 调度回执批次（同一微任务内合并全部待回执项） */
	const scheduleAckFlush = (): void => {
		if (ackFlushScheduled || closed) return;
		ackFlushScheduled = true;
		queueMicrotask(() => {
			ackFlushScheduled = false;
			void flushAcks();
		});
	};

	/** 发送完成事件回执（批量、重复标识幂等） */
	const flushAcks = async (): Promise<void> => {
		if (pendingAcks.size === 0) {
			return;
		}
		const acks = [...pendingAcks];
		pendingAcks.clear();
		try {
			const connected = await connect();
			const token = await readToken();
			connected.send(
				JSON.stringify({
					id: randomUUID(),
					token,
					operation: { op: 'ping' },
					completionAcks: acks,
				} satisfies DaemonWireRequest),
			);
		} catch {
			// info 回执失败：守护进程重启后仍会重放该完成事件（未回执项不丢）
			for (const item of acks) {
				pendingAcks.add(item);
			}
		}
	};

	/** 发起一次请求 */
	const request = async (operation: DaemonOperation): Promise<unknown> => {
		const id = randomUUID();
		const token = await readToken();
		const envelope: DaemonWireRequest = { id, token, operation };
		const connected = await connect();
		const waiter = registry.register(id);
		connected.send(JSON.stringify(envelope));
		// info 请求超时守护：连接异常断开时响应永不到达，调用方会一直挂起
		const timeoutMs = requestTimeoutMs(operation);
		const line = await Promise.race([
			waiter.promise,
			new Promise<never>((_resolve, rejectRace) => {
				const timer = setTimeout(() => {
					rejectRace(
						new Error(
							`daemon request timed out after ${timeoutMs}ms: ${operation.op}`,
						),
					);
				}, timeoutMs);
				timer.unref?.();
			}),
		]);
		const parsed = JSON.parse(line) as { ok: boolean; result?: unknown; error?: string };
		if (!parsed.ok) {
			// 鉴权失败说明缓存凭据可能已轮换，下个请求重新读取。
			if (parsed.error?.includes('authentication')) clearTimedCache(tokenCache);
			throw new Error(parsed.error ?? 'daemon request failed');
		}
		return parsed.result;
	};

	return {
		request,
		onCompletion: (handler: (notification: unknown) => void) => {
			completionHandlers.add(handler);
			return () => {
				completionHandlers.delete(handler);
			};
		},
		close: () => {
			closed = true;
			pendingAcks.clear();
			clearTimedCache(tokenCache);
			clearTimedCache(endpointCache);
			socket?.close();
			registry.rejectAll('daemon client closed');
		},
		runtimeDir,
	};
}

/**
 * 校验一条线上请求（供客户端侧自检使用）。
 * @param raw 原始行文本
 * @returns 解析结果或 null
 */
export function parseClientRequest(raw: string): DaemonWireRequest | null {
	try {
		return parseDaemonWireRequest(JSON.parse(raw));
	} catch {
		// info 不可解析：返回 null
		return null;
	}
}
