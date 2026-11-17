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
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import {
	DidChangeTextDocumentNotification,
	DidOpenTextDocumentNotification,
} from 'vscode-languageserver-protocol';
import type { FileEvent } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { routeLspServers } from './lspDocumentRouting';
import type { RoutedLspServer } from './lspDocumentRouting';
import { replaySessionDocuments } from './lspDocumentState';
import { LspDocumentState } from './lspDocumentState';
import type { LspCapabilityRegistration, LspSessionHandle, LspSessionStarter } from './lspSessionTypes';
import { LspSessionPool } from './lspSessionPool';
import { changeSessionDocument, closeSessionDocument, openSessionDocument } from './lspSessionDocumentSync';
import type { LspDocumentSyncHost } from './lspSessionDocumentSync';
import { listCargoManifests } from './lspProjectMarkers';
import { reloadLspServer } from './lspServerReload';
import type { LspServerReloadOutcome } from './lspServerReload';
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
}

/** 多语言服务器会话管理器 */
export class LspSessionManager {
	/** 会话池 */
	private readonly pool: LspSessionPool;
	/** 文档状态（文本、归属、已投递） */
	private readonly state = new LspDocumentState();
	/** 工作区根 */
	private readonly workspaceRoot: string;
	/** initialize 时 rust-analyzer 看到的 Cargo.toml 集合 */
	private readonly initialCargoManifests = new Map<string, readonly string[]>();
	/** 日志器 */
	private readonly logger = aiLogger;

	constructor(options: LspSessionManagerOptions) {
		this.workspaceRoot = options.workspaceRoot;
		this.pool = new LspSessionPool({
			servers: options.servers,
			workspaceRoot: options.workspaceRoot,
			startSession: options.startSession,
			getOpenDocument: (uri) => this.state.getOpenDocument(uri),
			onSessionReady: async (serverId, session) => {
				await replaySessionDocuments({
					serverId,
					session,
					state: this.state,
					getRoutes: (uri) => this.routesFor(uri),
					notify: (target, params) => this.safeNotify(target, DidOpenTextDocumentNotification.type, params),
				});
				// info 记录 crate 集合，供 reload 判断是否需要重启
				if (lspServerFamilyOf(this.pool.getServers()[serverId]?.command ?? '') === 'rust') {
					this.initialCargoManifests.set(serverId, await listCargoManifests(this.workspaceRoot));
				}
			},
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

	/** 打开文档并同步到全部归属会话；无归属或会话均不可用时返回 false */
	async openDocument(uri: string, text: string): Promise<boolean> {
		return openSessionDocument(this.documentSyncHost(), uri, text);
	}

	/** 同步文档变更（发往全部归属会话） */
	async changeDocument(uri: string, text: string): Promise<boolean> {
		return changeSessionDocument(this.documentSyncHost(), uri, text);
	}

	/** 关闭文档并通知全部归属会话 */
	async closeDocument(uri: string): Promise<boolean> {
		return closeSessionDocument(this.documentSyncHost(), uri);
	}

	/** 热重载单个服务器；服务器不存在或无法启动时返回 null */
	async reloadServer(serverId: string): Promise<LspServerReloadOutcome | null> {
		const config = this.pool.getServers()[serverId];
		if (!config) {
			return null;
		}
		const session = await this.pool.ensureSession(serverId, config);
		if (!session) {
			return null;
		}
		return reloadLspServer({
			serverId,
			command: config.command,
			settings: config.settings,
			initialCargoManifests: this.initialCargoManifests.get(serverId) ?? [],
			currentCargoManifests: await listCargoManifests(this.workspaceRoot),
			request: (method) => {
				const type = { method } as RequestType<null, unknown, unknown>;
				return session.request(type, undefined);
			},
			notify: (method, params) => {
				const type = { method } as NotificationType<unknown>;
				return session.notify(type, params);
			},
			restart: () => this.restartSingleServer(serverId, config),
			refreshOpenDocuments: () => this.refreshOpenDocuments(serverId),
		});
	}
	/** 向文档主会话发送请求；无归属或会话不可用时返回 null */
	async requestForDocument<P, R, E>(
		uri: string,
		type: RequestType<P, R, E>,
		params: RequestParam<P>,
		timeoutMs?: number
	): Promise<R | null> {
		return requestPrimaryForDocument({ pool: this.pool, route: this.routesFor(uri)[0], type, params, timeoutMs });
	}
	/** 向文档全部归属会话分发请求（失败隔离；可选会话过滤） */
	async requestEachForDocument<P>(uri: string, options: LspRequestEachOptions<P>): Promise<LspSessionRequestOutcome[]> {
		return requestEachForDocument({ pool: this.pool, routes: this.routesFor(uri), options });
	}
	/** 向指定服务器投递外部文件变更 */
	async notifyWatchedFiles(serverId: string, changes: FileEvent[]): Promise<boolean> {
		return this.pool.notifyWatchedFiles(serverId, changes);
	}

	/** 停止全部会话并清空文档状态 */
	async stopAll(): Promise<void> {
		this.state.clear();
		await this.pool.stopAll();
	}

	/** 按新配置重启会话：保留文档与归属，返回启动失败的服务器 */
	async restartServers(servers: Record<string, ScopedLspServerConfig>): Promise<{ failed: string[] }> {
		await this.pool.restart(servers);
		this.state.clearOpened();
		const needed = new Set<string>();
		for (const owners of this.state.ownerSets()) {
			for (const serverId of owners) {
				if (servers[serverId]) {
					needed.add(serverId);
				}
			}
		}
		const failed: string[] = [];
		await Promise.all(
			[...needed].map(async (serverId) => {
				if (!(await this.pool.ensureSession(serverId, servers[serverId]!))) {
					failed.push(serverId);
				}
			})
		);
		return { failed };
	}
	/** 构造文档同步宿主依赖 */
	private documentSyncHost(): LspDocumentSyncHost {
		return {
			state: this.state,
			pool: this.pool,
			routesFor: (uri) => this.routesFor(uri),
			notify: (session, type, params) => this.safeNotify(session, type, params),
		};
	}

	/** 重启单个服务器并按已打开文档补发 didOpen */
	private async restartSingleServer(serverId: string, config: ScopedLspServerConfig): Promise<void> {
		this.state.clearOpenedFor(serverId);
		await this.pool.restartServer(serverId, config);
		await this.pool.ensureSession(serverId, config);
	}

	/** 向单个服务器重同步全部已打开文档（保持服务器侧文本与主进程一致） */
	private async refreshOpenDocuments(serverId: string): Promise<void> {
		const session = this.pool.getSession(serverId);
		if (!session?.isRunning()) {
			return;
		}
		for (const document of this.state.snapshot()) {
			if (this.state.ownersOf(document.uri)?.has(serverId) !== true) {
				continue;
			}
			const params = this.state.update(document.uri, document.text);
			if (params) {
				await this.safeNotify(session, DidChangeTextDocumentNotification.type, params);
			}
		}
	}

	/** 按扩展名路由出全部归属服务器（主服务器在前） */
	private routesFor(uri: string): RoutedLspServer[] {
		return routeLspServers(this.pool.getServers(), uri);
	}

	/** 发送通知并把传输层异常降级为 false */
	private async safeNotify<P>(
		session: LspSessionHandle,
		type: NotificationType<P>,
		params: RequestParam<P>
	): Promise<boolean> {
		try {
			await session.notify(type, params);
			return true;
		} catch (err: unknown) {
			this.logger.error(`[ide-lsp] 文档同步失败（${type.method}）: ${String(err)}`);
			return false;
		}
	}
}
