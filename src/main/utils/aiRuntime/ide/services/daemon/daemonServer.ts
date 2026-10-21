/**
 * daemonServer — 守护进程主体：服务监管、持久化、崩溃恢复、重启退避、
 * 就绪握手、日志轮转与完成事件推送。
 *
 * 该模块运行在**独立于应用主进程**的 Node 子进程中（见 brokerEntry）。
 * 进程存活期间：接受客户端请求、维护作用域内的服务表、在服务结束时推送完成事件。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { createDaemonLogStore, type DaemonLogStore } from './daemonLogStore';
import {
	advanceFailureCount,
	computeRestartDelay,
	DAEMON_META_FILE,
	DAEMON_SPEC_FILE,
	isTerminalState,
	parseDaemonMeta,
	serializeDaemonMeta,
	serializeDaemonSpec,
	shouldRestart,
	type ManagedDaemon,
} from './daemonStateCore';
import { parseDaemonSpec, parseDaemonSnapshot, parseDaemonWireRequest } from './protocolCore';
import type {
	DaemonCompletionNotification,
	DaemonOperation,
	DaemonSnapshot,
	DaemonSpec,
	DaemonWireRequest,
} from './protocolTypes';
import { matchReadinessLog, probePort, resolveServiceSpawnPlan } from './serviceSpawn';
import { killProcessTree, terminateProcessTree } from './processTree';
import { hasLiveDaemonPresence, pruneDeadDaemonPresence } from './presenceCore';
import { daemonServiceDir, safeServiceName } from './scopeCore';

/** 守护进程选项 */
export type DaemonServerOptions = {
	/** 主项目根 */
	projectDir: string;
	/** 作用域运行时目录 */
	runtimeDir: string;
	/** 作用域凭据 */
	token: string;
	/** 重启退避基线（毫秒） */
	restartBackoffBaseMs?: number;
	/** 空闲退出宽限期（毫秒） */
	idleGraceMs?: number;
	/** 输出诊断信息 */
	log?: (message: string) => void;
};

/** 服务表条目（对外快照） */
export type DaemonListEntry = {
	/** 快照 */
	snapshot: DaemonSnapshot;
	/** 启动规格 */
	spec: DaemonSpec;
};

/** 守护进程主体 */
export type DaemonServer = {
	/** 处理一条请求并返回结果载荷 */
	handle: (request: DaemonWireRequest) => Promise<unknown>;
	/** 登记客户端连接（用于空闲退出判定与完成事件推送） */
	attachClient: (sender: (line: string) => void) => () => void;
	/** 关闭守护进程 */
	shutdown: () => Promise<void>;
	/** 当前服务表（测试用） */
	services: () => DaemonListEntry[];
};

/** 空闲退出缺省宽限期（毫秒） */
const DEFAULT_IDLE_GRACE_MS = 3000;

/** 停止服务上界（毫秒） */
const STOP_TIMEOUT_MS = 5000;

/** 就绪轮询间隔（毫秒） */
const READY_POLL_INTERVAL_MS = 100;

/** 就绪滚动缓冲上限（字符） */
const READINESS_BUFFER_CHARS = 64 * 1024;

/**
 * 创建守护进程主体。
 * @param options 守护进程选项
 * @returns 守护进程主体
 */
export function createDaemonServer(options: DaemonServerOptions): DaemonServer {
	const restartBase = options.restartBackoffBaseMs ?? 1000;
	const idleGrace = options.idleGraceMs ?? DEFAULT_IDLE_GRACE_MS;
	const log = options.log ?? ((): void => undefined);
	const records = new Map<string, ManagedDaemon>();
	const children = new Map<string, ChildProcess>();
	const logStores = new Map<string, DaemonLogStore>();
	const clients = new Set<(line: string) => void>();
	const pendingCompletions = new Map<string, DaemonCompletionNotification[]>();
	let shuttingDown = false;
	let idleTimer: NodeJS.Timeout | null = null;

	/** 取服务目录 */
	const serviceDirOf = (name: string): string =>
		daemonServiceDir(options.runtimeDir, safeServiceName(name));

	/** 取日志存储 */
	const logStoreOf = (name: string): DaemonLogStore => {
		let store = logStores.get(name);
		if (!store) {
			store = createDaemonLogStore(serviceDirOf(name));
			logStores.set(name, store);
		}
		return store;
	};

	/** 原子写文件（临时文件 + rename） */
	const writeFileAtomic = (filePath: string, content: string): void => {
		const tempPath = `${filePath}.${process.pid}.tmp`;
		fs.writeFileSync(tempPath, content, 'utf8');
		fs.renameSync(tempPath, filePath);
	};

	/** 持久化服务记录（规格先于快照） */
	const persist = (record: ManagedDaemon): void => {
		const spec = serializeDaemonSpec(record.spec);
		const meta = serializeDaemonMeta(record);
		if (spec === record.persistedSpec && meta === record.persistedMeta) {
			return;
		}
		record.persistedSpec = spec;
		record.persistedMeta = meta;
		const dir = serviceDirOf(record.spec.name);
		try {
			fs.mkdirSync(dir, { recursive: true });
			// info 规格先于快照：恢复时不允许读到没有规格的快照
			writeFileAtomic(path.join(dir, DAEMON_SPEC_FILE), spec);
			writeFileAtomic(path.join(dir, DAEMON_META_FILE), meta);
		} catch (err) {
			log(`failed to persist daemon ${record.spec.name}: ${String(err)}`);
			record.persistedSpec = undefined;
			record.persistedMeta = undefined;
		}
	};

	/** 推进就绪状态 */
	const updateReadiness = (record: ManagedDaemon, text: string): void => {
		if (!record.spec.ready || record.snapshot.state !== 'starting') {
			return;
		}
		record.readinessBuffer = (record.readinessBuffer + text).slice(-READINESS_BUFFER_CHARS);
		if (!record.logReady && record.readyPattern) {
			const matched = matchReadinessLog(record.readinessBuffer, record.spec.ready.log ?? '');
			if (matched.matched) {
				record.logReady = true;
				record.snapshot.readyMatch = matched.match ?? undefined;
			}
		}
		if (record.logReady && record.portReady) {
			record.snapshot.state = 'ready';
			record.snapshot.readyAt = Date.now();
			persist(record);
		}
	};

	/** 同步尚未满足的就绪条件 */
	const syncReadyPending = (record: ManagedDaemon): void => {
		const pending: ('log' | 'port')[] = [];
		if (record.spec.ready?.log && !record.logReady) {
			pending.push('log');
		}
		if (record.spec.ready?.port && !record.portReady) {
			pending.push('port');
		}
		record.snapshot.readyPending = pending.length > 0 ? pending : undefined;
	};

	/** 端口探测循环 */
	const startPortProbe = (record: ManagedDaemon, generation: number): void => {
		const port = record.spec.ready?.port;
		if (!port) {
			record.portReady = true;
			syncReadyPending(record);
			updateReadiness(record, '');
			return;
		}
		const host = record.spec.ready?.host ?? '127.0.0.1';
		const timer = setInterval(() => {
			if (record.generation !== generation || isTerminalState(record.snapshot.state)) {
				clearInterval(timer);
				return;
			}
			void probePort(host, port, 500).then((ok) => {
				if (ok) {
					record.portReady = true;
					syncReadyPending(record);
					updateReadiness(record, '');
				}
			});
		}, READY_POLL_INTERVAL_MS);
		timer.unref?.();
	};

	/** 拉起服务进程 */
	const launch = (record: ManagedDaemon): void => {
		const generation = record.generation + 1;
		record.generation = generation;
		record.snapshot.id = `${record.spec.name}-${generation}-${Date.now()}`;
		record.snapshot.state = 'starting';
		record.snapshot.startedAt = Date.now();
		record.snapshot.readyAt = undefined;
		record.snapshot.readyMatch = undefined;
		// info 未声明的就绪条件视为已满足：只给 log 时不等待端口，只给 port 时不等待日志
		record.logReady = !record.spec.ready?.log;
		record.portReady = record.spec.ready?.port === undefined;
		record.readinessBuffer = '';
		syncReadyPending(record);
		let plan;
		try {
			plan = resolveServiceSpawnPlan({
				spec: record.spec,
				platform: process.platform,
			});
		} catch (err) {
			record.snapshot.state = 'failed';
			record.snapshot.exitedAt = Date.now();
			record.snapshot.exitReason = err instanceof Error ? err.message : String(err);
			persist(record);
			return;
		}
		const store = logStoreOf(record.spec.name);
		const child = spawn(plan.command, plan.args, {
			cwd: plan.options.cwd,
			env: { ...process.env, ...plan.options.env },
			// info POSIX 受监管形态自成进程组（停止时整组终止）
			detached: plan.options.detached || plan.options.detachedOnPosix === true,
			windowsHide: plan.options.windowsHide,
			stdio: plan.options.detached ? 'ignore' : ['pipe', 'pipe', 'pipe'],
			...(plan.options.windowsVerbatimArguments
				? { windowsVerbatimArguments: true }
				: {}),
		});
		children.set(record.spec.name, child);
		record.snapshot.pid = child.pid;
		// info 未声明就绪条件 → 拉起即运行；声明了但无可观测条件（例如只给 timeout）→ 拉起即就绪
		if (!record.spec.ready) {
			record.snapshot.state = 'running';
		} else if (record.logReady && record.portReady) {
			record.snapshot.state = 'ready';
			record.snapshot.readyAt = Date.now();
		}
		persist(record);
		if (plan.options.stdio === 'pipe') {
			const onChunk = (chunk: Buffer): void => {
				const text = chunk.toString('utf8');
				store.append(text);
				record.outputBytes = store.bytes();
				updateReadiness(record, text);
			};
			child.stdout?.on('data', onChunk);
			child.stderr?.on('data', onChunk);
		}
		child.on('exit', (code) => {
			settle(record, generation, code ?? undefined, undefined);
		});
		child.on('error', (err) => {
			settle(record, generation, undefined, err);
		});
		if (record.spec.ready) {
			startPortProbe(record, generation);
		}
	};

	/** 服务结束结算（退出 / 异常） */
	const settle = (
		record: ManagedDaemon,
		generation: number,
		exitCode: number | undefined,
		error: Error | undefined,
	): void => {
		if (record.generation !== generation) {
			// info 旧代次的迟到回调：不得污染新代次状态
			return;
		}
		children.delete(record.spec.name);
		const failed = error !== undefined || (exitCode !== undefined && exitCode !== 0);
		if (
			shouldRestart({
				policy: record.spec.restart,
				stopRequested: record.stopRequested,
				exitCode,
				hasError: error !== undefined,
				shuttingDown,
			})
		) {
			const uptime = Date.now() - record.snapshot.startedAt;
			record.consecutiveFailures = advanceFailureCount(record.consecutiveFailures, uptime);
			record.snapshot.restartCount += 1;
			record.snapshot.state = 'restarting';
			const delay = computeRestartDelay(record.consecutiveFailures, restartBase);
			logStoreOf(record.spec.name).append(
				`\n[service exited${exitCode === undefined ? '' : ` with code ${exitCode}`}; restarting in ${delay}ms]\n`,
			);
			persist(record);
			const timer = setTimeout(() => {
				launch(record);
			}, delay);
			timer.unref?.();
			return;
		}
		record.snapshot.state = failed && !record.stopRequested ? 'failed' : 'exited';
		record.snapshot.exitedAt = Date.now();
		if (exitCode !== undefined) {
			record.snapshot.exitCode = exitCode;
		}
		if (error) {
			record.snapshot.exitReason = error.message;
		}
		persist(record);
		pushCompletion(record);
		scheduleIdleShutdown();
	};

	/** 推送完成事件（并落盘待投递） */
	const pushCompletion = (record: ManagedDaemon): void => {
		const owner = record.snapshot.owner;
		if (!owner || record.stopRequested) {
			return;
		}
		const notification: DaemonCompletionNotification = {
			event: 'daemon-completed',
			completionId: `${record.spec.name}-${record.snapshot.id}-${record.snapshot.startedAt}`,
			owner,
			daemon: { ...record.snapshot },
		};
		const list = pendingCompletions.get(owner) ?? [];
		list.push(notification);
		pendingCompletions.set(owner, list);
		for (const sender of clients) {
			sender(JSON.stringify(notification));
		}
	};

	/** 空闲退出调度 */
	const scheduleIdleShutdown = (): void => {
		if (idleTimer) {
			clearTimeout(idleTimer);
			idleTimer = null;
		}
		if (clients.size > 0) {
			return;
		}
		const hasPersist = [...records.values()].some(
			(record) => record.spec.persist && !isTerminalState(record.snapshot.state),
		);
		if (hasPersist) {
			return;
		}
		// info 仍有客户端在场时不退出：其监管的受管服务随之存活
		if (hasLiveDaemonPresence(options.runtimeDir)) {
			return;
		}
		idleTimer = setTimeout(() => {
			void shutdown();
		}, idleGrace);
		idleTimer.unref?.();
	};

	/** 停止服务 */
	const stopRecord = async (record: ManagedDaemon, timeoutMs: number): Promise<DaemonSnapshot> => {
		record.stopRequested = true;
		record.snapshot.state = 'stopping';
		const child = children.get(record.spec.name);
		if (child && child.pid) {
			// info 终止整棵进程树：真实命令是 cmd/bash 的孙进程，只杀直接子进程会留下它
			terminateProcessTree(child.pid);
		}
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			if (!children.has(record.spec.name)) {
				break;
			}
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		if (children.has(record.spec.name)) {
			const alive = children.get(record.spec.name);
			if (alive?.pid) {
				killProcessTree(alive.pid);
			}
			record.snapshot.state = 'exited';
			record.snapshot.exitedAt = Date.now();
			record.snapshot.exitReason = 'force killed after stop timeout';
			children.delete(record.spec.name);
			persist(record);
		}
		return { ...record.snapshot };
	};

	/** 启动服务 */
	const startService = async (
		spec: DaemonSpec,
		options: { owner?: string; replace?: boolean; awaitReady?: boolean },
	): Promise<{ daemon: DaemonSnapshot; readyTimedOut: boolean }> => {
		const existing = records.get(spec.name);
		if (existing && !isTerminalState(existing.snapshot.state)) {
			if (!options.replace) {
				throw new Error(`service ${spec.name} already exists`);
			}
			await stopRecord(existing, STOP_TIMEOUT_MS);
		}
		const record: ManagedDaemon = {
			spec,
			snapshot: {
				name: spec.name,
				id: `${spec.name}-0`,
				state: 'starting',
				createdAt: Date.now(),
				startedAt: Date.now(),
				restartCount: existing?.snapshot.restartCount ?? 0,
				outputBytes: 0,
				owner: options.owner,
				persist: spec.persist,
				detached: spec.detached,
			},
			consecutiveFailures: 0,
			stopRequested: false,
			generation: 0,
			logReady: false,
			portReady: false,
			readinessBuffer: '',
			outputBytes: 0,
		};
		if (spec.ready?.log) {
			try {
				record.readyPattern = new RegExp(spec.ready.log, 'u');
			} catch (err) {
				throw new Error(
					`invalid readiness regex: ${err instanceof Error ? err.message : String(err)}`,
				);
			}
		}
		records.set(spec.name, record);
		launch(record);
		let readyTimedOut = false;
		if (spec.ready && options.awaitReady !== false) {
			const deadline = Date.now() + spec.ready.timeoutMs;
			while (Date.now() < deadline) {
				if (record.snapshot.readyAt !== undefined || isTerminalState(record.snapshot.state)) {
					break;
				}
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
			readyTimedOut = record.snapshot.readyAt === undefined;
		}
		return { daemon: { ...record.snapshot }, readyTimedOut };
	};

	/** 执行操作 */
	const runOperation = async (operation: DaemonOperation): Promise<unknown> => {
		switch (operation.op) {
			case 'ping':
				return { op: 'ping', projectDir: options.projectDir };
			case 'list':
				return {
					op: 'list',
					daemons: [...records.values()].map((record) => ({ ...record.snapshot })),
				};
			case 'start': {
				const result = await startService(operation.spec, {
					owner: operation.owner,
					replace: operation.replace,
					awaitReady: operation.awaitReady,
				});
				return { op: 'start', daemon: result.daemon, readyTimedOut: result.readyTimedOut };
			}
			case 'describe': {
				const record = records.get(operation.name);
				if (!record) {
					throw new Error(`service ${operation.name} not found`);
				}
				return { op: 'describe', daemon: { ...record.snapshot }, spec: record.spec };
			}
			case 'stop': {
				const record = records.get(operation.name);
				if (!record) {
					throw new Error(`service ${operation.name} not found`);
				}
				const daemon = await stopRecord(record, operation.timeoutMs);
				return { op: 'stop', daemon };
			}
			case 'restart': {
				const record = records.get(operation.name);
				if (!record) {
					throw new Error(`service ${operation.name} not found`);
				}
				await stopRecord(record, STOP_TIMEOUT_MS);
				logStoreOf(record.spec.name).rotate();
				record.stopRequested = false;
				record.consecutiveFailures = 0;
				launch(record);
				return { op: 'restart', daemon: { ...record.snapshot } };
			}
			case 'mode': {
				const record = records.get(operation.name);
				if (!record) {
					throw new Error(`service ${operation.name} not found`);
				}
				if (record.spec.detached && operation.mode === 'session') {
					throw new Error(
						`service ${operation.name} runs detached and cannot return to session scope; stop it and register it again`,
					);
				}
				if (operation.mode === 'detached' && !record.spec.detached) {
					throw new Error(
						`switching ${operation.name} to detached requires a relaunch; stop it and register it again`,
					);
				}
				record.spec = { ...record.spec, persist: operation.mode === 'persist' };
				record.snapshot.persist = record.spec.persist;
				persist(record);
				return { op: 'mode', daemon: { ...record.snapshot } };
			}
			case 'logs': {
				const record = records.get(operation.name);
				if (!record) {
					throw new Error(`service ${operation.name} not found`);
				}
				const store = logStoreOf(operation.name);
				return {
					op: 'logs',
					name: operation.name,
					text: store.read(),
					cursor: record.outputBytes,
					timedOut: false,
					state: record.snapshot.state,
				};
			}
			case 'wait': {
				const record = records.get(operation.name);
				if (!record) {
					throw new Error(`service ${operation.name} not found`);
				}
				const deadline = Date.now() + operation.timeoutMs;
				while (Date.now() < deadline) {
					const ready = record.snapshot.readyAt !== undefined;
					const exited = isTerminalState(record.snapshot.state);
					if (operation.for === 'ready' ? ready || exited : exited) {
						break;
					}
					await new Promise((resolve) => setTimeout(resolve, 50));
				}
				return {
					op: 'wait',
					daemon: { ...record.snapshot },
					timedOut: record.snapshot.readyAt === undefined && operation.for === 'ready',
				};
			}
			case 'send': {
				const record = records.get(operation.name);
				if (!record) {
					throw new Error(`service ${operation.name} not found`);
				}
				const child = children.get(operation.name);
				if (operation.signal) {
					if (child?.pid) {
						try {
							process.kill(child.pid, operation.signal);
						} catch {
							// info 进程已退出：信号投递失败按已退出处理
						}
					}
				} else if (child?.stdin && operation.data) {
					child.stdin.write(operation.data.endsWith('\n') ? operation.data : `${operation.data}\n`);
				}
				return { op: 'send', daemon: { ...record.snapshot } };
			}
			case 'cancel':
				return { op: 'cancel', cancelled: false };
			case 'shutdown':
				await shutdown();
				return { op: 'shutdown' };
			default:
				throw new Error(`unknown daemon operation`);
		}
	};

	/** 关闭守护进程 */
	const shutdown = async (): Promise<void> => {
		if (shuttingDown) {
			return;
		}
		shuttingDown = true;
		for (const record of records.values()) {
			if (!isTerminalState(record.snapshot.state) && !record.spec.detached) {
				await stopRecord(record, STOP_TIMEOUT_MS);
			}
		}
		for (const store of logStores.values()) {
			store.close();
		}
	};

	/** 崩溃恢复：扫描作用域目录重建服务表 */
	const recover = (): void => {
		const root = path.join(options.runtimeDir, 'daemons');
		let entries: string[] = [];
		try {
			entries = fs.readdirSync(root);
		} catch {
			// info 作用域目录尚无服务：无需恢复
			return;
		}
		for (const entry of entries) {
			const dir = path.join(root, entry);
			let spec: DaemonSpec;
			let snapshot: DaemonSnapshot;
			try {
				spec = parseDaemonSpec(
					JSON.parse(fs.readFileSync(path.join(dir, DAEMON_SPEC_FILE), 'utf8')),
				);
				const meta = parseDaemonMeta(fs.readFileSync(path.join(dir, DAEMON_META_FILE), 'utf8'));
				if (!meta) {
					continue;
				}
				snapshot = parseDaemonSnapshot(meta.snapshot);
			} catch {
				// info 记录损坏：跳过该条（不猜测其内容）
				continue;
			}
			const record: ManagedDaemon = {
				spec,
				snapshot,
				consecutiveFailures: 0,
				stopRequested: false,
				generation: 0,
				logReady: snapshot.readyAt !== undefined,
				portReady: snapshot.readyAt !== undefined,
				readinessBuffer: '',
				outputBytes: 0,
			};
			if (isTerminalState(snapshot.state)) {
				records.set(spec.name, record);
				continue;
			}
			if (spec.detached) {
				// info 脱离型：按进程标识探活，活着则接管
				let alive = false;
				if (snapshot.pid) {
					try {
						process.kill(snapshot.pid, 0);
						alive = true;
					} catch {
						alive = false;
					}
				}
				if (alive) {
					// info 已达成过就绪的服务保持 ready；否则按是否声明就绪条件区分
					record.snapshot.state =
						snapshot.readyAt !== undefined ? 'ready' : spec.ready ? 'starting' : 'running';
					records.set(spec.name, record);
					continue;
				}
				record.snapshot.state = 'exited';
				record.snapshot.exitedAt = Date.now();
				record.snapshot.exitReason = 'previous daemon exited';
				records.set(spec.name, record);
				persist(record);
				continue;
			}
			// info 受监管型：上一个守护进程已退出，其进程一并终止
			if (snapshot.pid) {
				killProcessTree(snapshot.pid);
			}
			record.snapshot.state = 'exited';
			record.snapshot.exitedAt = Date.now();
			record.snapshot.exitReason = 'previous daemon exited';
			records.set(spec.name, record);
			persist(record);
		}
	};

	recover();
	pruneDeadDaemonPresence(options.runtimeDir);

	return {
		handle: async (request: DaemonWireRequest) => {
			if (request.token !== options.token) {
				throw new Error('daemon authentication failed');
			}
			return runOperation(request.operation);
		},
		attachClient: (sender: (line: string) => void) => {
			clients.add(sender);
			if (idleTimer) {
				clearTimeout(idleTimer);
				idleTimer = null;
			}
			return () => {
				clients.delete(sender);
				scheduleIdleShutdown();
			};
		},
		shutdown,
		services: () =>
			[...records.values()].map((record) => ({
				snapshot: { ...record.snapshot },
				spec: record.spec,
			})),
	};
}

/**
 * 解析并分发一条线上请求（供协议层调用）。
 * @param raw 原始行文本
 * @returns 解析结果或 null（解析失败时返回 null，由调用方构造失败响应）
 */
export function parseIncomingRequest(raw: string): DaemonWireRequest | null {
	try {
		return parseDaemonWireRequest(JSON.parse(raw));
	} catch {
		// info 请求不可解析：由调用方回失败响应
		return null;
	}
}
