/**
 * lspSessionDaemon — 进程级语言服务器会话复用与空闲回收。
 *
 * 复用键为「工作区根 + serverId + 配置指纹」：同一键上的会话在空闲保留期内复用
 * 已有进程与 initialize 结果，不重复 spawn / 握手；不同根、配置或语言各自隔离。
 * 引用计数为 0 的空闲条目由 TTL 巡检回收，进程退出时同步终止子进程。
 */
import { setInterval as nodeSetInterval } from 'node:timers';
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { FileEvent } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import { recordConnectionFailure } from '../observability/connectionObservabilityCore';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { alignServerIdleTimeoutMs } from './lspServerProcess';
import type { LspSessionContext, LspSessionHandle, LspSessionStarter } from './lspSessionTypes';

/** 空闲保留默认阈值（毫秒；语言服务器冷启动代价高） */
export const LSP_DAEMON_IDLE_TTL_MS = 10 * 60 * 1000;

/** 空闲巡检默认间隔（毫秒） */
const LSP_DAEMON_SWEEP_INTERVAL_MS = 60 * 1000;

/** 空闲心跳默认上限（毫秒；心跳仅用于延迟子进程 idle 退出） */
const LSP_DAEMON_KEEPALIVE_MAX_INTERVAL_MS = 60 * 1000;

/**
 * 推导空闲心跳间隔：缺省取 TTL 的一半并封顶，保证回收前至少一次心跳。
 * @param idleTtlMs 空闲保留阈值
 * @param override 显式覆盖值（0 表示关闭心跳）
 * @returns 心跳间隔（毫秒）
 */
function resolveKeepAliveIntervalMs(idleTtlMs: number, override?: number): number {
	if (override !== undefined) {
		return Math.max(0, override);
	}
	if (idleTtlMs <= 0) {
		return 0;
	}
	return Math.max(1, Math.min(Math.floor(idleTtlMs / 2), LSP_DAEMON_KEEPALIVE_MAX_INTERVAL_MS));
}

/** 进程退出同步释放回调集合（模块级单例监听，避免重复挂载） */
const exitDisposers = new Set<() => void>();

/** 进程退出监听是否已挂载 */
let exitHookInstalled = false;

/**
 * 登记进程退出同步释放回调。
 * @param disposer 退出时同步执行的释放函数
 * @returns 解绑函数
 */
export function registerLspDaemonExitDisposer(disposer: () => void): () => void {
	if (!exitHookInstalled) {
		process.once('exit', () => {
			for (const item of [...exitDisposers]) {
				try {
					item();
				} catch {
					// info 退出阶段不再抛出，确保其余条目仍被释放
				}
			}
			exitDisposers.clear();
		});
		exitHookInstalled = true;
	}
	exitDisposers.add(disposer);
	return () => {
		exitDisposers.delete(disposer);
	};
}

/** 会话复用键 */
export interface LspDaemonSessionKey {
	/** 工作区根（空串表示无工作区） */
	workspaceRoot: string;
	/** 服务器标识 */
	serverId: string;
	/** 配置指纹（键排序后的稳定序列化） */
	configFingerprint: string;
}

/** 获取会话入参 */
export interface LspDaemonAcquireInput {
	/** 工作区根 */
	workspaceRoot: string;
	/** 服务器标识 */
	serverId: string;
	/** 生效配置 */
	config: ScopedLspServerConfig;
	/** 会话上下文（打开缓冲查询） */
	context?: LspSessionContext;
}

/** 会话释放入参 */
export interface LspDaemonReleaseInput {
	/** 工作区根 */
	workspaceRoot: string;
	/** 服务器标识 */
	serverId: string;
	/** 生效配置 */
	config: ScopedLspServerConfig;
}

/** 会话上下文持有者（复用会话的反向请求始终读取最新使用方状态） */
interface LspContextHolder {
	/** 当前上下文 */
	context?: LspSessionContext;
}

/** 会话复用条目 */
interface LspDaemonEntry {
	/** 复用键 */
	key: LspDaemonSessionKey;
	/** 会话句柄（内部真实实例，供停止与同步释放） */
	handle: LspSessionHandle;
	/** 对外会话（记录协议活动后原样委托） */
	exposed: LspSessionHandle;
	/** 上下文持有者（每次获取时刷新） */
	holder: LspContextHolder;
	/** 引用计数（>0 表示有活跃使用者） */
	refs: number;
	/** 最近使用时间 */
	lastUsedAt: number;
	/** 最近协议活动时间（请求/通知/文件变更） */
	lastActivityAt: number;
	/** 心跳定时器（活跃与空闲共用同一计时器） */
	keepAliveTimer: ReturnType<typeof setInterval> | null;
}

/** 启动中任务（并发去重与按根/服务器清理需要保留键） */
interface LspDaemonStarting {
	/** 复用键 */
	key: LspDaemonSessionKey;
	/** 启动任务 */
	promise: Promise<LspDaemonEntry | null>;
}

/** 守护器运行期统计（soak/观测用） */
export interface LspDaemonStats {
	/** 已建立条目数 */
	entries: number;
	/** 启动中任务数 */
	starting: number;
	/** 活跃心跳定时器数 */
	keepAliveTimers: number;
	/** 空闲巡检定时器是否运行 */
	sweepRunning: boolean;
}

/** 会话守护器构造参数 */
export interface LspSessionDaemonOptions {
	/** 会话构造器 */
	startSession: LspSessionStarter;
	/** 当前时间（测试注入） */
	now?: () => number;
	/** 空闲保留阈值（毫秒，缺省 10 分钟） */
	idleTtlMs?: number;
	/** 是否自动巡检（测试可关闭后手动 sweep） */
	autoSweep?: boolean;
	/** 巡检间隔（毫秒，缺省 60 秒） */
	sweepIntervalMs?: number;
	/** 空闲心跳间隔（毫秒，缺省按 TTL 推导；0 关闭心跳） */
	keepAliveIntervalMs?: number;
	/** 子进程空闲回收阈值（毫秒，缺省由 TTL 推导） */
	serverIdleTimeoutMs?: number;
}

/** 对象键排序后的稳定序列化（数组保持顺序，undefined 字段忽略） */
function stableValue(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((item) => stableValue(item));
	}
	if (value !== null && typeof value === 'object') {
		const source = value as Record<string, unknown>;
		const result: Record<string, unknown> = {};
		for (const key of Object.keys(source).sort()) {
			if (source[key] !== undefined) {
				result[key] = stableValue(source[key]);
			}
		}
		return result;
	}
	return value;
}

/**
 * 计算服务器配置指纹（同一配置得到稳定字符串）。
 * @param config 服务器配置
 * @returns 配置指纹
 */
export function lspConfigFingerprint(config: ScopedLspServerConfig): string {
	return JSON.stringify(stableValue(config));
}

/**
 * 由工作区根、服务器与配置生成复用键。
 * @param input 复用入参
 * @returns 复用键
 */
export function lspDaemonKeyOf(input: LspDaemonAcquireInput | LspDaemonReleaseInput): LspDaemonSessionKey {
	return {
		workspaceRoot: input.workspaceRoot,
		serverId: input.serverId,
		configFingerprint: lspConfigFingerprint(input.config),
	};
}

/** 复用键转为 Map 键（避免分隔符碰撞，使用不可见分隔） */
function keyId(key: LspDaemonSessionKey): string {
	return `${key.workspaceRoot}\u0000${key.serverId}\u0000${key.configFingerprint}`;
}

/**
 * 包装会话能力：真实协议收发时回报活动，其余能力原样委托。
 * 仅上报主动发起的请求与通知；保活本身与转发的 watched-file 变更
 * 不代表使用方活动，避免外部改文件把空闲会话永久钉活。
 * @param handle 原始会话
 * @param onActivity 协议活动回调
 * @returns 带活动追踪的会话
 */
function createActivityAwareHandle(handle: LspSessionHandle, onActivity: () => void): LspSessionHandle {
	const wrapped: LspSessionHandle = {
		isRunning: () => handle.isRunning(),
		request: <P, R, E>(type: RequestType<P, R, E>, params: RequestParam<P>, timeoutMs?: number) => {
			onActivity();
			return handle.request(type, params, timeoutMs);
		},
		notify: <P>(type: NotificationType<P>, params: RequestParam<P>) => {
			onActivity();
			return handle.notify(type, params);
		},
		stop: () => handle.stop(),
	};
	if (handle.keepAlive) {
		wrapped.keepAlive = () => handle.keepAlive?.();
	}
	if (handle.disposeSync) {
		wrapped.disposeSync = () => handle.disposeSync?.();
	}
	if (handle.supportsPullDiagnostics) {
		wrapped.supportsPullDiagnostics = () => handle.supportsPullDiagnostics?.() ?? false;
	}
	if (handle.failureReason) {
		wrapped.failureReason = () => handle.failureReason?.() ?? null;
	}
	if (handle.onRegistration) {
		wrapped.onRegistration = (listener) => handle.onRegistration?.(listener) ?? (() => undefined);
	}
	if (handle.onUnregistration) {
		wrapped.onUnregistration = (listener) => handle.onUnregistration?.(listener) ?? (() => undefined);
	}
	if (handle.notifyWatchedFiles) {
		wrapped.notifyWatchedFiles = (changes: FileEvent[]) =>
			handle.notifyWatchedFiles?.(changes) ?? Promise.resolve();
	}
	if (handle.waitForProjectLoaded) {
		wrapped.waitForProjectLoaded = () => handle.waitForProjectLoaded?.() ?? Promise.resolve();
	}
	return wrapped;
}

/** 进程级会话守护器 */
export class LspSessionDaemon {
	/** 构造参数 */
	private readonly options: LspSessionDaemonOptions;
	/** 当前时间 */
	private readonly now: () => number;
	/** 空闲保留阈值 */
	private readonly idleTtlMs: number;
	/** 空闲心跳间隔（0 表示关闭） */
	private readonly keepAliveIntervalMs: number;
	/** 子进程空闲回收阈值（由守护器按 TTL 下发） */
	private readonly serverIdleTimeoutMs: number;
	/** 已建立条目（复用键 id → 条目） */
	private readonly entries = new Map<string, LspDaemonEntry>();
	/** 启动中任务（复用键 id → 任务） */
	private readonly starting = new Map<string, LspDaemonStarting>();
	/** 空闲巡检定时器 */
	private sweepTimer: ReturnType<typeof setInterval> | null = null;
	/** 退出同步释放解绑函数 */
	private readonly unregisterExit: () => void;
	/** 日志器 */
	private readonly logger = aiLogger;

	constructor(options: LspSessionDaemonOptions) {
		this.options = options;
		this.now = options.now ?? Date.now;
		this.idleTtlMs = Math.max(0, options.idleTtlMs ?? LSP_DAEMON_IDLE_TTL_MS);
		this.keepAliveIntervalMs = resolveKeepAliveIntervalMs(this.idleTtlMs, options.keepAliveIntervalMs);
		this.serverIdleTimeoutMs = Math.max(
			0,
			options.serverIdleTimeoutMs ?? alignServerIdleTimeoutMs(this.idleTtlMs, this.keepAliveIntervalMs)
		);
		this.unregisterExit = registerLspDaemonExitDisposer(() => this.disposeSync());
	}

	/** 获取会话：同键运行中复用并增加引用，崩溃或缺失时重建 */
	async acquire(input: LspDaemonAcquireInput): Promise<LspSessionHandle | null> {
		const key = lspDaemonKeyOf(input);
		const id = keyId(key);
		const existing = this.entries.get(id);
		if (existing) {
			if (existing.handle.isRunning()) {
				// info 转入活跃使用：定时器保留，改由协议活动决定是否补心跳
				existing.holder.context = input.context;
				existing.refs += 1;
				existing.lastUsedAt = this.now();
				// info 接入即视为活跃起点，避免复用空闲条目时立刻补一次心跳
				existing.lastActivityAt = this.now();
				this.ensureKeepAliveTimer(existing);
				return existing.exposed;
			}
			// info 已崩溃的条目先摘除，再走重建路径
			await this.dropEntry(id, existing);
		}
		let pending = this.starting.get(id)?.promise;
		if (!pending) {
			pending = this.launch(input, key, id);
			this.starting.set(id, { key, promise: pending });
		}
		const entry = await pending;
		if (!entry || this.entries.get(id) !== entry) {
			return null;
		}
		entry.holder.context = input.context;
		entry.refs += 1;
		entry.lastUsedAt = this.now();
		entry.lastActivityAt = this.now();
		this.ensureKeepAliveTimer(entry);
		return entry.exposed;
	}

	/** 释放一次引用（引用归零后条目进入空闲保留期并立即补一次心跳） */
	release(input: LspDaemonReleaseInput): void {
		const id = keyId(lspDaemonKeyOf(input));
		const entry = this.entries.get(id);
		if (!entry) {
			return;
		}
		entry.refs = Math.max(0, entry.refs - 1);
		entry.lastUsedAt = this.now();
		if (entry.refs === 0) {
			this.ensureKeepAliveTimer(entry);
			// info 释放瞬间立即心跳，覆盖“上次活动早于释放”导致的提前到期
			this.touchQuietly(entry);
		}
	}

	/** 回收空闲超过阈值或已崩溃且无引用的条目，返回回收数量 */
	async sweep(now = this.now()): Promise<number> {
		const targets: Array<{ id: string; entry: LspDaemonEntry }> = [];
		for (const [id, entry] of this.entries) {
			if (entry.refs > 0) {
				continue;
			}
			// info 空闲会话已崩溃时立即剔除，避免心跳定时器空转到 TTL
			if (!entry.handle.isRunning()) {
				targets.push({ id, entry });
				continue;
			}
			if (now - entry.lastUsedAt < this.idleTtlMs) {
				continue;
			}
			targets.push({ id, entry });
		}
		for (const { id, entry } of targets) {
			await this.dropEntry(id, entry);
		}
		if (this.entries.size === 0) {
			this.stopSweepTimer();
		}
		return targets.length;
	}

	/** 读取守护器运行期统计（soak/观测用） */
	getStats(): LspDaemonStats {
		let keepAliveTimers = 0;
		for (const entry of this.entries.values()) {
			if (entry.keepAliveTimer) {
				keepAliveTimers += 1;
			}
		}
		return {
			entries: this.entries.size,
			starting: this.starting.size,
			keepAliveTimers,
			sweepRunning: this.sweepTimer !== null,
		};
	}

	/** 强制释放指定根下的全部条目（重启或关闭工作区硬停时使用） */
	async disposeRoot(workspaceRoot: string): Promise<void> {
		await this.awaitStarting((key) => key.workspaceRoot === workspaceRoot);
		await this.dropWhere((key) => key.workspaceRoot === workspaceRoot);
	}

	/** 强制释放指定根与服务器的全部条目（单服务器重启时使用） */
	async disposeServer(workspaceRoot: string, serverId: string): Promise<void> {
		await this.awaitStarting((key) => key.workspaceRoot === workspaceRoot && key.serverId === serverId);
		await this.dropWhere((key) => key.workspaceRoot === workspaceRoot && key.serverId === serverId);
	}

	/** 关闭守护器：解绑退出钩子、停止巡检并释放全部条目 */
	async disposeAll(): Promise<void> {
		this.stopSweepTimer();
		this.unregisterExit();
		await this.awaitStarting(() => true);
		await this.dropWhere(() => true);
	}

	/** 进程退出同步释放（终止子进程，不能等待异步关闭） */
	disposeSync(): void {
		this.stopSweepTimer();
		this.unregisterExit();
		const entries = [...this.entries.values()];
		this.entries.clear();
		for (const entry of entries) {
			this.stopKeepAlive(entry);
			try {
				entry.handle.disposeSync?.();
			} catch {
				// info 退出阶段同步释放失败不再抛出
			}
		}
	}

	/** 启动新会话并登记条目；失败仅记录并返回 null（失败隔离） */
	private async launch(
		input: LspDaemonAcquireInput,
		key: LspDaemonSessionKey,
		id: string
	): Promise<LspDaemonEntry | null> {
		// info 上下文经持有者间接读取：会话复用于新使用方时反向请求仍取最新打开缓冲
		const holder: LspContextHolder = { context: input.context };
		const context: LspSessionContext = {
			getOpenDocument: (uri) => holder.context?.getOpenDocument?.(uri) ?? null,
			// info 下发给启动器的空闲阈值严格晚于守护器 TTL，避免复用窗口内子进程先退出
			serverIdleTimeoutMs: this.serverIdleTimeoutMs,
		};
		try {
			const handle = await this.options.startSession(input.serverId, input.config, input.workspaceRoot, context);
			if (!handle.isRunning()) {
				await this.stopQuietly(handle);
				return null;
			}
			const entry: LspDaemonEntry = {
				key,
				handle,
				exposed: handle,
				holder,
				refs: 0,
				lastUsedAt: this.now(),
				lastActivityAt: this.now(),
				keepAliveTimer: null,
			};
			// info 对外句柄回报协议活动，供活跃与空闲共用同一个心跳定时器判断
			entry.exposed = createActivityAwareHandle(handle, () => this.noteActivity(entry));
			this.entries.set(id, entry);
			this.ensureSweepTimer();
			this.ensureKeepAliveTimer(entry);
			return entry;
		} catch (err: unknown) {
			recordConnectionFailure({ surface: 'lsp', error: err, stage: 'launch' });
			this.logger.error(`[ide-lsp] ${key.serverId} 会话启动失败: ${String(err)}`);
			return null;
		} finally {
			this.starting.delete(id);
		}
	}

	/** 等待匹配的启动中任务结束 */
	private async awaitStarting(match: (key: LspDaemonSessionKey) => boolean): Promise<void> {
		const pending = [...this.starting.values()]
			.filter((item) => match(item.key))
			.map((item) => item.promise.then(() => undefined, () => undefined));
		if (pending.length > 0) {
			await Promise.all(pending);
		}
	}

	/** 按条件强制释放条目 */
	private async dropWhere(match: (key: LspDaemonSessionKey) => boolean): Promise<void> {
		const targets = [...this.entries.entries()].filter(([, entry]) => match(entry.key));
		for (const [id, entry] of targets) {
			await this.dropEntry(id, entry);
		}
	}

	/** 摘除条目并关闭会话 */
	private async dropEntry(id: string, entry: LspDaemonEntry): Promise<void> {
		if (this.entries.get(id) !== entry) {
			return;
		}
		this.entries.delete(id);
		this.stopKeepAlive(entry);
		await this.stopQuietly(entry.handle);
	}

	/** 记录一次协议活动（请求、通知与文件变更通知触发） */
	private noteActivity(entry: LspDaemonEntry): void {
		entry.lastActivityAt = this.now();
	}

	/** 启动心跳定时器（幂等：已存在则复用，避免重复计时器） */
	private ensureKeepAliveTimer(entry: LspDaemonEntry): void {
		if (this.keepAliveIntervalMs <= 0 || !entry.handle.keepAlive || entry.keepAliveTimer) {
			return;
		}
		const timer = nodeSetInterval(() => {
			this.heartbeatTick(entry);
		}, this.keepAliveIntervalMs);
		// info 心跳不阻止进程退出
		timer.unref?.();
		entry.keepAliveTimer = timer;
	}

	/** 心跳节拍：空闲条目无条件补心跳，活跃条目仅在协议活动过期后补心跳 */
	private heartbeatTick(entry: LspDaemonEntry): void {
		if (!entry.handle.isRunning()) {
			return;
		}
		if (entry.refs === 0 || this.now() - entry.lastActivityAt >= this.keepAliveIntervalMs) {
			this.touchQuietly(entry);
		}
	}

	/** 停止心跳定时器 */
	private stopKeepAlive(entry: LspDaemonEntry): void {
		if (!entry.keepAliveTimer) {
			return;
		}
		clearInterval(entry.keepAliveTimer);
		entry.keepAliveTimer = null;
	}

	/** 执行一次心跳并吞掉异常（外部 server 可能已提前退出） */
	private touchQuietly(entry: LspDaemonEntry): void {
		try {
			entry.handle.keepAlive?.();
		} catch (err: unknown) {
			this.logger.error(`[ide-lsp] ${entry.key.serverId} 空闲心跳失败: ${String(err)}`);
		}
	}

	/** 关闭会话并吞掉异常 */
	private async stopQuietly(handle: LspSessionHandle): Promise<void> {
		try {
			await handle.stop();
		} catch (err: unknown) {
			this.logger.error(`[ide-lsp] 关闭复用会话失败: ${String(err)}`);
		}
	}

	/** 启动空闲巡检（幂等；关闭自动巡检时跳过） */
	private ensureSweepTimer(): void {
		if (this.options.autoSweep === false || this.sweepTimer) {
			return;
		}
		const interval = Math.max(1, this.options.sweepIntervalMs ?? LSP_DAEMON_SWEEP_INTERVAL_MS);
		const timer = setInterval(() => {
			void this.sweep();
		}, interval);
		// info 巡检不阻止进程退出
		timer.unref?.();
		this.sweepTimer = timer;
	}

	/** 停止空闲巡检 */
	private stopSweepTimer(): void {
		if (!this.sweepTimer) {
			return;
		}
		clearInterval(this.sweepTimer);
		this.sweepTimer = null;
	}
}
