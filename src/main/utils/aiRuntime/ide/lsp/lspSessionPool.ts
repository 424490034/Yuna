/**
 * lspSessionPool — 单工作区内的服务器会话池。
 *
 * 负责懒启动、并发去重、崩溃重建、动态能力订阅与整体停止；文档真值与路由
 * 归属由上层管理器持有，会话建立后通过 onSessionReady 回调补发文档状态。
 */
import type { FileEvent } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import {
	recordConnectionFailure,
	recordConnectionRecovery,
} from '../observability/connectionObservabilityCore';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import type { LspCapabilityRegistration, LspSessionHandle, LspSessionStarter } from './lspSessionTypes';
import type { LspSessionDaemon } from './lspSessionDaemon';
import type { OpenDocumentSnapshot } from './lspWorkspaceEditApply';

/** 会话池构造参数 */
export interface LspSessionPoolOptions {
	/** 生效的 server 配置 */
	servers: Record<string, ScopedLspServerConfig>;
	/** 工作区根 */
	workspaceRoot: string;
	/** 会话构造器 */
	startSession: LspSessionStarter;
	/** 打开缓冲快照查询 */
	getOpenDocument: (uri: string) => OpenDocumentSnapshot | null;
	/** 会话建立后的补发回调（补发 didOpen 等） */
	onSessionReady?: (serverId: string, session: LspSessionHandle) => Promise<void>;
	/** 进程级会话守护器（提供时按「根 + 服务器 + 配置」复用会话） */
	sessionDaemon?: LspSessionDaemon;
}

/** 服务器会话池 */
export class LspSessionPool {
	/** 生效配置 */
	private servers: Record<string, ScopedLspServerConfig>;
	/** 工作区根 */
	private readonly workspaceRoot: string;
	/** 会话构造器 */
	private readonly startSession: LspSessionStarter;
	/** 打开缓冲查询 */
	private readonly getOpenDocument: (uri: string) => OpenDocumentSnapshot | null;
	/** 会话建立回调 */
	private readonly onSessionReady?: (serverId: string, session: LspSessionHandle) => Promise<void>;
	/** 进程级会话守护器（缺省时每次直接构造会话） */
	private readonly daemon?: LspSessionDaemon;
	/** 已启动会话 */
	private readonly sessions = new Map<string, LspSessionHandle>();
	/** 会话建立时使用的配置（归还守护器引用时保持键一致） */
	private readonly sessionConfigs = new Map<string, ScopedLspServerConfig>();
	/** 启动中会话（并发去重） */
	private readonly starting = new Map<string, Promise<LspSessionHandle | null>>();
	/** 动态注册监听器 */
	private readonly registrationListeners = new Set<(serverId: string, registration: LspCapabilityRegistration) => void>();
	/** 动态注销监听器 */
	private readonly unregistrationListeners = new Set<(serverId: string, registration: LspCapabilityRegistration) => void>();
	/** 会话注册事件解绑函数 */
	private readonly sessionSubscriptions = new Map<string, Array<() => void>>();
	/** 是否已整体停止 */
	private stopped = false;
	/** 启动失败过的服务器（用于重连成功归因，防止把首启也计成重连） */
	private readonly failedServers = new Set<string>();
	/** 日志器 */
	private readonly logger = aiLogger;

	constructor(options: LspSessionPoolOptions) {
		this.servers = options.servers;
		this.workspaceRoot = options.workspaceRoot;
		this.startSession = options.startSession;
		this.getOpenDocument = options.getOpenDocument;
		this.onSessionReady = options.onSessionReady;
		this.daemon = options.sessionDaemon;
	}

	/** 当前生效配置 */
	getServers(): Record<string, ScopedLspServerConfig> {
		return this.servers;
	}

	/** 更新生效配置（下次路由即生效） */
	setServers(servers: Record<string, ScopedLspServerConfig>): void {
		this.servers = servers;
	}

	/** 取运行中的会话 */
	getSession(serverId: string): LspSessionHandle | undefined {
		return this.sessions.get(serverId);
	}

	/** 会话是否正在运行 */
	isSessionRunning(serverId: string): boolean {
		return this.sessions.get(serverId)?.isRunning() === true;
	}

	/** 订阅动态注册能力 */
	onRegistration(listener: (serverId: string, registration: LspCapabilityRegistration) => void): () => void {
		this.registrationListeners.add(listener);
		return () => this.registrationListeners.delete(listener);
	}

	/** 订阅动态注销能力 */
	onUnregistration(listener: (serverId: string, registration: LspCapabilityRegistration) => void): () => void {
		this.unregistrationListeners.add(listener);
		return () => this.unregistrationListeners.delete(listener);
	}

	/** 确保会话可用：复用运行中会话，并发启动只执行一次，失败返回 null */
	async ensureSession(serverId: string, config: ScopedLspServerConfig): Promise<LspSessionHandle | null> {
		if (this.stopped) {
			return null;
		}
		const existing = this.sessions.get(serverId);
		if (existing?.isRunning()) {
			return existing;
		}
		if (existing) {
			// info 失效会话先记录失败原因，再摘除订阅并归还引用，随后按需重建
			const failure = existing.failureReason?.() ?? null;
			if (failure) {
				this.logger.warn(`[ide-lsp] ${serverId} 会话已失效，按需重建: ${failure.message}`);
			}
			this.sessions.delete(serverId);
			this.disposeSessionSubscriptions(serverId);
			this.releaseDaemonRef(serverId);
		}
		const pending = this.starting.get(serverId);
		if (pending) {
			return pending;
		}
		const task = this.launchSession(serverId, config);
		this.starting.set(serverId, task);
		return task;
	}

	/** 向指定服务器投递外部文件变更 */
	async notifyWatchedFiles(serverId: string, changes: FileEvent[]): Promise<boolean> {
		const session = this.sessions.get(serverId);
		if (!session?.isRunning() || !session.notifyWatchedFiles) {
			return false;
		}
		try {
			await session.notifyWatchedFiles(changes);
			return true;
		} catch (err: unknown) {
			this.logger.error(`[ide-lsp] ${serverId} 文件变更通知失败: ${String(err)}`);
			recordConnectionFailure({ surface: 'lsp', error: err, stage: 'diagnostics' });
			return false;
		}
	}

	/**
	 * 释放无文档占用的会话：进程保留在守护器中进入空闲保留期，下次按同配置复用。
	 * @param activeServerIds 仍有打开文档的服务器标识
	 */
	releaseIdle(activeServerIds: ReadonlySet<string>): void {
		if (!this.daemon) {
			return;
		}
		for (const serverId of [...this.sessions.keys()]) {
			if (activeServerIds.has(serverId)) {
				continue;
			}
			this.releaseServer(serverId);
		}
	}

	/** 关闭工作区时释放全部会话引用（保留空闲进程供复用，由守护器 TTL 回收） */
	async releaseAll(): Promise<void> {
		if (!this.daemon) {
			return;
		}
		const starts = [...this.starting.values()];
		await Promise.all(starts.map((pending) => pending.then(() => undefined, () => undefined)));
		for (const serverId of [...this.sessions.keys()]) {
			this.releaseServer(serverId);
		}
	}

	/** 释放单个会话引用并摘除本地登记（守护器保留空闲进程） */
	releaseServer(serverId: string): void {
		const session = this.sessions.get(serverId);
		if (!session || !this.daemon) {
			return;
		}
		this.sessions.delete(serverId);
		this.disposeSessionSubscriptions(serverId);
		this.releaseDaemonRef(serverId);
		this.sessionConfigs.delete(serverId);
	}

	/** 停止全部会话（含启动中的会话），幂等且可再次开启 */
	async stopAll(): Promise<void> {
		this.stopped = true;
		const starts = [...this.starting.values()];
		const handles = [...this.sessions.values()];
		this.sessions.clear();
		this.sessionConfigs.clear();
		this.clearSessionSubscriptions();
		await Promise.all([
			...handles.map((session) => this.stopQuietly(session)),
			...starts.map((pending) => pending.then(() => undefined, () => undefined)),
		]);
		// info 硬停需连同空闲保留条目一起释放，避免退出后残留子进程
		await this.daemon?.disposeRoot(this.workspaceRoot);
		this.stopped = false;
	}

	/** 重启单个会话：停止旧实例并更新该服务器配置，由调用方按需重建 */
	async restartServer(serverId: string, config: ScopedLspServerConfig): Promise<void> {
		const pending = this.starting.get(serverId);
		await pending?.then(
			() => undefined,
			() => undefined
		);
		const existing = this.sessions.get(serverId);
		this.sessions.delete(serverId);
		this.sessionConfigs.delete(serverId);
		this.disposeSessionSubscriptions(serverId);
		if (existing) {
			await this.stopQuietly(existing);
		}
		// info 配置变更必须隔离旧进程：连同该服务器的空闲保留条目一起释放
		await this.daemon?.disposeServer(this.workspaceRoot, serverId);
		this.servers = { ...this.servers, [serverId]: config };
	}

	/** 按新配置重启：停止旧会话并切换配置，由调用方按需预热 */
	async restart(servers: Record<string, ScopedLspServerConfig>): Promise<void> {
		const starts = [...this.starting.values()];
		await Promise.all(starts.map((pending) => pending.then(() => undefined, () => undefined)));
		const handles = [...this.sessions.values()];
		this.sessions.clear();
		this.sessionConfigs.clear();
		this.clearSessionSubscriptions();
		await Promise.all(handles.map((session) => this.stopQuietly(session)));
		// info 整表重载视为该根下配置变更：旧配置的空闲条目不再复用
		await this.daemon?.disposeRoot(this.workspaceRoot);
		this.servers = servers;
	}

	/** 启动会话并登记；失败仅记录日志并返回 null（失败隔离） */
	private async launchSession(serverId: string, config: ScopedLspServerConfig): Promise<LspSessionHandle | null> {
		const context = { getOpenDocument: (uri: string) => this.getOpenDocument(uri) };
		try {
			const session = this.daemon
				? await this.daemon.acquire({ workspaceRoot: this.workspaceRoot, serverId, config, context })
				: await this.startSession(serverId, config, this.workspaceRoot, context);
			if (!session) {
				this.failedServers.add(serverId);
				return null;
			}
			if (this.stopped) {
				// info 已整体停止：守护器场景只归还引用，避免误杀其他复用方
				if (this.daemon) {
					this.daemon.release({ workspaceRoot: this.workspaceRoot, serverId, config });
				} else {
					await this.stopQuietly(session);
				}
				return null;
			}
			this.sessions.set(serverId, session);
			this.sessionConfigs.set(serverId, config);
			this.disposeSessionSubscriptions(serverId);
			this.subscribeSessionEvents(serverId, session);
			await this.onSessionReady?.(serverId, session);
			// info 先失败后成功视为重连恢复：只统计真实恢复，首启不计入
			if (this.failedServers.delete(serverId)) {
				recordConnectionRecovery({ surface: 'lsp' });
			}
			return session;
		} catch (err: unknown) {
			this.failedServers.add(serverId);
			recordConnectionFailure({ surface: 'lsp', error: err, stage: 'launch' });
			this.logger.error(`[ide-lsp] ${serverId} 会话启动失败: ${String(err)}`);
			return null;
		} finally {
			this.starting.delete(serverId);
		}
	}

	/** 订阅会话动态能力变化 */
	private subscribeSessionEvents(serverId: string, session: LspSessionHandle): void {
		const disposers: Array<() => void> = [];
		if (session.onRegistration) {
			disposers.push(
				session.onRegistration((registration) => {
					for (const listener of this.registrationListeners) {
						listener(serverId, registration);
					}
				})
			);
		}
		if (session.onUnregistration) {
			disposers.push(
				session.onUnregistration((registration) => {
					for (const listener of this.unregistrationListeners) {
						listener(serverId, registration);
					}
				})
			);
		}
		this.sessionSubscriptions.set(serverId, disposers);
	}

	/** 释放全部会话订阅 */
	private clearSessionSubscriptions(): void {
		for (const serverId of [...this.sessionSubscriptions.keys()]) {
			this.disposeSessionSubscriptions(serverId);
		}
	}

	/** 释放单个会话订阅 */
	private disposeSessionSubscriptions(serverId: string): void {
		for (const dispose of this.sessionSubscriptions.get(serverId) ?? []) {
			dispose();
		}
		this.sessionSubscriptions.delete(serverId);
	}

	/** 归还守护器引用（按会话建立时的配置保持键一致） */
	private releaseDaemonRef(serverId: string): void {
		const config = this.sessionConfigs.get(serverId);
		if (!this.daemon || !config) {
			return;
		}
		this.daemon.release({ workspaceRoot: this.workspaceRoot, serverId, config });
	}

	/** 关闭单个会话并吞掉异常 */
	private async stopQuietly(session: LspSessionHandle): Promise<void> {
		try {
			await session.stop();
		} catch (err: unknown) {
			this.logger.error(`[ide-lsp] 关闭会话失败: ${String(err)}`);
		}
	}
}
