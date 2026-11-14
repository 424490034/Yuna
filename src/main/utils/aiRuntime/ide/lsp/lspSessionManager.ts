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
	DidCloseTextDocumentNotification,
	DidOpenTextDocumentNotification,
} from 'vscode-languageserver-protocol';
import type { FileEvent } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { routeLspServers } from './lspDocumentRouting';
import type { RoutedLspServer } from './lspDocumentRouting';
import { closeRemovedOwners, replaySessionDocuments } from './lspDocumentState';
import { LspDocumentState } from './lspDocumentState';
import type { LspCapabilityRegistration, LspSessionHandle, LspSessionStarter } from './lspSessionTypes';
import { LspSessionPool } from './lspSessionPool';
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
	/** 日志器 */
	private readonly logger = aiLogger;

	constructor(options: LspSessionManagerOptions) {
		this.pool = new LspSessionPool({
			servers: options.servers,
			workspaceRoot: options.workspaceRoot,
			startSession: options.startSession,
			getOpenDocument: (uri) => this.state.getOpenDocument(uri),
			onSessionReady: (serverId, session) =>
				replaySessionDocuments({
					serverId,
					session,
					state: this.state,
					getRoutes: (uri) => this.routesFor(uri),
					notify: (target, params) => this.safeNotify(target, DidOpenTextDocumentNotification.type, params),
				}),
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
		const routes = this.routesFor(uri);
		if (routes.length === 0) {
			return false;
		}
		const nextOwners = new Set(routes.map((route) => route.serverId));
		await closeRemovedOwners({
			uri,
			nextOwners,
			state: this.state,
			getSession: (serverId) => this.pool.getSession(serverId),
			notify: (session) => this.safeNotify(session, DidCloseTextDocumentNotification.type, { textDocument: { uri } }),
		});
		this.state.setOwners(uri, nextOwners);
		const wasOpen = this.state.isOpen(uri);
		if (!wasOpen) {
			this.state.openOrUpdate(uri, routes[0]!.languageId, text);
		}
		const started: Array<{ route: RoutedLspServer; session: LspSessionHandle }> = [];
		for (const route of routes) {
			const session = await this.pool.ensureSession(route.serverId, route.config);
			if (session) {
				started.push({ route, session });
			}
		}
		// info 已打开文档先让新会话按旧快照补发 didOpen，再投递本次变更
		const changeParams = wasOpen ? this.state.update(uri, text) : null;
		let handled = false;
		for (const { route, session } of started) {
			if (this.state.hasOpened(uri, route.serverId)) {
				if (changeParams) {
					handled = (await this.safeNotify(session, DidChangeTextDocumentNotification.type, changeParams)) || handled;
				} else {
					handled = true;
				}
				continue;
			}
			const params = {
				textDocument: {
					uri,
					languageId: route.languageId,
					version: this.state.getVersion(uri) ?? 1,
					text: this.state.getText(uri) ?? text,
				},
			};
			if (await this.safeNotify(session, DidOpenTextDocumentNotification.type, params)) {
				handled = true;
				this.state.markOpened(uri, route.serverId);
			}
		}
		return handled;
	}

	/** 同步文档变更（发往全部归属会话） */
	async changeDocument(uri: string, text: string): Promise<boolean> {
		const params = this.state.update(uri, text);
		if (!params) {
			return false;
		}
		let handled = false;
		for (const serverId of this.state.ownersOf(uri) ?? []) {
			const session = this.pool.getSession(serverId);
			if (!session?.isRunning()) {
				continue;
			}
			handled = (await this.safeNotify(session, DidChangeTextDocumentNotification.type, params)) || handled;
		}
		return handled;
	}

	/** 关闭文档并通知全部归属会话 */
	async closeDocument(uri: string): Promise<boolean> {
		const owners = this.state.ownersOf(uri) ?? new Set<string>();
		const params = this.state.close(uri);
		if (!params) {
			return false;
		}
		let handled = false;
		for (const serverId of owners) {
			const session = this.pool.getSession(serverId);
			if (!session?.isRunning()) {
				continue;
			}
			handled = (await this.safeNotify(session, DidCloseTextDocumentNotification.type, params)) || handled;
		}
		return handled;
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
