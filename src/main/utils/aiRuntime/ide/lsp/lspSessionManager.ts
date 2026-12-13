/**
 * lspSessionManager — 多语言服务器会话管理与会话路由。
 *
 * 职责：
 * 1. 按 `extensionToLanguage` 把文件归属到主服务器与 linter；未命中静默跳过
 * 2. 文档生命周期：didOpen / didChange / didClose 发往全部归属会话
 * 3. 语义请求只发主服务器；诊断拉取与外部文件变更可面向全部归属会话
 *
 * 会话池负责启动、崩溃重建与停止，本模块只做路由、文档状态与请求编排。
 */
import fs from 'node:fs/promises';
import type { RequestParam, RequestType } from 'vscode-jsonrpc/node';
import { DidOpenTextDocumentNotification } from 'vscode-languageserver-protocol';
import type { FileEvent } from 'vscode-languageserver-protocol';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { routesForUri, safeNotifySession } from './lspSessionSyncSupport';
import { replaySessionDocuments } from './lspDocumentState';
import { LspDocumentState } from './lspDocumentState';
import type { LspCapabilityRegistration, LspSessionStarter } from './lspSessionTypes';
import type { LspSessionDaemon } from './lspSessionDaemon';
import { LspSessionPool } from './lspSessionPool';
import { LspSessionDocuments } from './lspSessionDocuments';
import type { DiskReadResult, DiskReconcileAction, SweepReconcileResult } from './lspDocumentLifecycle';
import type { DiskReconcileOptions } from './lspDocumentLifecycle';
import { listCargoManifests } from './lspProjectMarkers';
import type { LspServerReloadOutcome } from './lspServerReload';
import { reloadManagedServer, restartServersWithDocuments } from './lspSessionReloadOps';
import { lspServerFamilyOf } from './lspServerReloadCore';
import { requestEachForDocument, requestPrimaryForDocument } from './lspRequestDispatch';
import type { LspRequestEachOptions, LspSessionRequestOutcome } from './lspRequestDispatch';

// info 共享会话契约由独立模块维护，此处再导出保持既有引用路径稳定
export type { LspSessionContext, LspSessionHandle, LspSessionStarter } from './lspSessionTypes';

/** 会话管理器构造参数 */
export interface LspSessionManagerOptions {
	/** 生效的 server 配置（合并表，键为 serverId） */
	servers: Record<string, ScopedLspServerConfig>;
	/** 工作区根（空串表示无工作区） */
	workspaceRoot: string;
	/** 会话构造器 */
	startSession: LspSessionStarter;
	/** 磁盘读取（缺省读文件系统） */
	readDiskText?: (absPath: string) => Promise<DiskReadResult>;
	/** 当前时间（测试注入） */
	now?: () => number;
	/** 空闲关闭阈值（毫秒，缺省 5 分钟） */
	idleDocumentMs?: number;
	/** 文档对账巡检间隔（毫秒，缺省 60 秒；0 表示关闭周期巡检） */
	documentMaintenanceIntervalMs?: number;
	/** 进程级会话守护器（提供时按同根同配置复用空闲会话） */
	sessionDaemon?: LspSessionDaemon;
}

/** 默认空闲关闭阈值：服务器只为有打开文档的项目保留索引 */
const DEFAULT_IDLE_DOCUMENT_MS = 5 * 60 * 1000;

/** 默认文档对账巡检间隔：周期性补发外部改动并回收空闲文档 */
const DEFAULT_DOCUMENT_MAINTENANCE_MS = 60 * 1000;

/**
 * 默认磁盘读取：缺失与不可读分开上报。
 * @param absPath 绝对路径
 * @returns 读取结果
 */
async function readDiskTextDefault(absPath: string): Promise<DiskReadResult> {
	try {
		return { kind: 'text', text: await fs.readFile(absPath, 'utf8') };
	} catch (error: unknown) {
		const code = (error as { code?: string } | null)?.code;
		if (code === 'ENOENT' || code === 'ENOTDIR') {
			return { kind: 'missing' };
		}
		return { kind: 'unreadable', error: String(error) };
	}
}

/** 多语言服务器会话管理器 */
export class LspSessionManager {
	/** 会话池 */
	private readonly pool: LspSessionPool;
	/** 文档状态（文本、归属、已投递、空闲与在途写入） */
	private readonly state = new LspDocumentState();
	/** 文档操作门面 */
	private readonly documents: LspSessionDocuments;
	/** 当前时间 */
	private readonly now: () => number;
	/** 工作区根 */
	private readonly workspaceRoot: string;
	/** 文档对账巡检间隔（毫秒，0 表示关闭周期巡检） */
	private readonly maintenanceIntervalMs: number;
	/** 周期巡检定时器（有打开文档时运行，unref 不阻止进程退出） */
	private maintenanceTimer: ReturnType<typeof setInterval> | null = null;
	/** 巡检在途标记（避免慢磁盘读叠加重入） */
	private maintenanceInFlight = false;
	/** initialize 时 rust-analyzer 看到的 Cargo.toml 集合 */
	private readonly initialCargoManifests = new Map<string, readonly string[]>();
	constructor(options: LspSessionManagerOptions) {
		this.workspaceRoot = options.workspaceRoot;
		this.now = options.now ?? Date.now;
		this.maintenanceIntervalMs = Math.max(
			0,
			options.documentMaintenanceIntervalMs ?? DEFAULT_DOCUMENT_MAINTENANCE_MS
		);
		this.pool = new LspSessionPool({
			servers: options.servers,
			workspaceRoot: options.workspaceRoot,
			startSession: options.startSession,
			...(options.sessionDaemon ? { sessionDaemon: options.sessionDaemon } : {}),
			getOpenDocument: (uri) => this.state.getOpenDocument(uri),
			onSessionReady: async (serverId, session) => {
				await replaySessionDocuments({
					serverId,
					session,
					state: this.state,
					getRoutes: (uri) => routesForUri(this.pool.getServers(), uri),
					notify: (target, params) => safeNotifySession(target, DidOpenTextDocumentNotification.type, params),
				});
				// info 记录 crate 集合，供 reload 判断是否需要重启
				if (lspServerFamilyOf(this.pool.getServers()[serverId]?.command ?? '') === 'rust') {
					this.initialCargoManifests.set(serverId, await listCargoManifests(this.workspaceRoot));
				}
			},
		});
		this.documents = new LspSessionDocuments({
			state: this.state,
			pool: this.pool,
			routesFor: (uri) => routesForUri(this.pool.getServers(), uri),
			notify: (session, type, params) => safeNotifySession(session, type, params),
			readDiskText: options.readDiskText ?? readDiskTextDefault,
			now: this.now,
			idleMs: options.idleDocumentMs ?? DEFAULT_IDLE_DOCUMENT_MS,
		});
	}

	/** 更新生效配置（下次路由即生效；已启动会话不受影响） */
	setServers(servers: Record<string, ScopedLspServerConfig>): void {
		this.pool.setServers(servers);
	}

	/** 当前生效配置（热重载回退时使用） */
	getServers(): Record<string, ScopedLspServerConfig> {
		return this.pool.getServers();
	}

	/** 订阅服务器动态注册能力 */
	onRegistration(listener: (serverId: string, registration: LspCapabilityRegistration) => void): () => void {
		return this.pool.onRegistration(listener);
	}

	/** 订阅服务器动态注销能力 */
	onUnregistration(listener: (serverId: string, registration: LspCapabilityRegistration) => void): () => void {
		return this.pool.onUnregistration(listener);
	}

	/** 会话是否正在运行 */
	isSessionRunning(serverId: string): boolean {
		return this.pool.isSessionRunning(serverId);
	}

	/** 打开文档并同步到全部归属会话；打开前先回收空闲文档 */
	async openDocument(uri: string, text: string): Promise<boolean> {
		await this.documents.closeIdle();
		const handled = await this.documents.open(uri, text);
		if (handled) {
			this.documents.markUsed(uri);
			// info 首个文档打开后启动周期巡检，不再依赖下一次 open 才触发对账
			this.ensureMaintenanceTimer();
		}
		return handled;
	}

	/** 同步文档变更（发往全部归属会话） */
	async changeDocument(uri: string, text: string): Promise<boolean> {
		const handled = await this.documents.change(uri, text);
		if (handled) {
			this.documents.markUsed(uri);
		}
		return handled;
	}

	/** 关闭文档并通知全部归属会话；没有文档的服务器转入空闲复用 */
	async closeDocument(uri: string): Promise<boolean> {
		const handled = await this.documents.close(uri);
		this.releaseIdleSessions();
		return handled;
	}

	/** 关闭空闲超过阈值的文档，返回关闭的 uri */
	async closeIdleDocuments(now?: number): Promise<string[]> {
		const closed = await this.documents.closeIdle(now);
		this.releaseIdleSessions();
		return closed;
	}

	/** 按磁盘内容对账单个已打开文档 */
	async reconcileDocumentFromDisk(
		uri: string,
		absPath: string,
		options?: DiskReconcileOptions
	): Promise<DiskReconcileAction> {
		const action = await this.documents.reconcile(uri, absPath, options);
		if (action === 'didClose') {
			this.releaseIdleSessions();
		}
		return action;
	}

	/** 巡检全部已打开文档与磁盘的一致性 */
	async sweepOpenDocumentsFromDisk(): Promise<SweepReconcileResult> {
		const result = await this.documents.sweep();
		if (result.closed > 0) {
			this.releaseIdleSessions();
		}
		return result;
	}

	/** 登记在途磁盘写入（写入期间缓冲领先磁盘，对账跳过） */
	beginPendingDiskWrite(uri: string): void {
		this.documents.beginPendingDiskWrite(uri);
	}

	/** 解除在途磁盘写入 */
	endPendingDiskWrite(uri: string): void {
		this.documents.endPendingDiskWrite(uri);
	}

	/** 热重载单个服务器；服务器不存在或无法启动时返回 null */
	async reloadServer(serverId: string): Promise<LspServerReloadOutcome | null> {
		return reloadManagedServer({
			serverId,
			pool: this.pool,
			workspaceRoot: this.workspaceRoot,
			initialCargoManifests: this.initialCargoManifests.get(serverId) ?? [],
			state: this.state,
			notify: (session, type, params) => safeNotifySession(session, type, params),
		});
	}
	/** 向文档主会话发送请求；无归属或会话不可用时返回 null */
	async requestForDocument<P, R, E>(
		uri: string,
		type: RequestType<P, R, E>,
		params: RequestParam<P>,
		timeoutMs?: number
	): Promise<R | null> {
		this.documents.markUsed(uri);
		return requestPrimaryForDocument({ pool: this.pool, route: routesForUri(this.pool.getServers(), uri)[0], type, params, timeoutMs });
	}

	/** 文档主服务器的索引进度描述；无归属或会话未启动返回 undefined */
	describeDocumentProgress(uri: string): string | undefined {
		const route = routesForUri(this.pool.getServers(), uri)[0];
		if (!route) {
			return undefined;
		}
		return this.pool.getSession(route.serverId)?.describeActiveProgress?.();
	}
	/** 向文档全部归属会话分发请求（失败隔离；可选会话过滤） */
	async requestEachForDocument<P>(uri: string, options: LspRequestEachOptions<P>): Promise<LspSessionRequestOutcome[]> {
		return requestEachForDocument({ pool: this.pool, routes: routesForUri(this.pool.getServers(), uri), options });
	}
	/** 向指定服务器投递外部文件变更 */
	async notifyWatchedFiles(serverId: string, changes: FileEvent[]): Promise<boolean> {
		return this.pool.notifyWatchedFiles(serverId, changes);
	}

	/** 启动周期巡检（幂等；无打开文档或关闭周期巡检时不启动） */
	private ensureMaintenanceTimer(): void {
		if (this.maintenanceIntervalMs <= 0 || this.maintenanceTimer) {
			return;
		}
		const timer = setInterval(() => {
			void this.runMaintenance();
		}, this.maintenanceIntervalMs);
		// info 定时器不阻止进程退出（Electron 主进程可正常收尾）
		timer.unref?.();
		this.maintenanceTimer = timer;
	}

	/** 停止周期巡检 */
	private stopMaintenanceTimer(): void {
		if (!this.maintenanceTimer) {
			return;
		}
		clearInterval(this.maintenanceTimer);
		this.maintenanceTimer = null;
	}

	/**
	 * 执行一次周期对账：先回收空闲文档，再把磁盘外部改动补发为 didChange。
	 * 在途巡检不叠加；全部文档关闭后停止定时器，等待下次 open 重新启动。
	 */
	private async runMaintenance(): Promise<void> {
		if (this.maintenanceInFlight) {
			return;
		}
		this.maintenanceInFlight = true;
		try {
			await this.documents.closeIdle();
			await this.documents.sweep();
		} catch {
			// info 巡检为兜底路径，单次失败不中断后续周期
		} finally {
			this.maintenanceInFlight = false;
			this.releaseIdleSessions();
			if (this.state.snapshot().length === 0) {
				this.stopMaintenanceTimer();
			}
		}
	}

	/** 释放无打开文档的会话引用（守护器保留进程供复用，TTL 到期回收） */
	releaseIdleSessions(): void {
		const active = new Set<string>();
		for (const owners of this.state.ownerSets()) {
			for (const serverId of owners) {
				active.add(serverId);
			}
		}
		this.pool.releaseIdle(active);
	}

	/** 关闭工作区：清空文档并释放全部会话引用（空闲进程留待 TTL 回收） */
	async releaseAll(): Promise<void> {
		this.stopMaintenanceTimer();
		this.state.clear();
		await this.pool.releaseAll();
	}

	/** 停止全部会话并清空文档状态 */
	async stopAll(): Promise<void> {
		this.stopMaintenanceTimer();
		this.state.clear();
		await this.pool.stopAll();
	}

	/** 按新配置重启会话：保留文档与归属，返回启动失败的服务器 */
	async restartServers(servers: Record<string, ScopedLspServerConfig>): Promise<{ failed: string[] }> {
		return restartServersWithDocuments({ pool: this.pool, state: this.state, servers });
	}

}
