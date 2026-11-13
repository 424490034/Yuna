/**
 * lspSessionManager — 多语言服务器会话管理与会话路由。
 *
 * 职责：
 * 1. 按 `extensionToLanguage` 把文件归属到唯一 server；未命中静默跳过（不报错、不打扰）
 * 2. 按 serverId 懒启动并复用会话；并发调用只启动一次，崩溃后下次请求自动重建
 * 3. 文档生命周期：didOpen / didChange / didClose 只发往该文档所属会话
 *
 * 会话构造与协议细节由注入的 LspSessionStarter 承担（真实实现桥接 lspJsonRpcClient），
 * 本模块只做路由与生命周期编排，故可用替身完整单测。
 */
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import {
	DidChangeTextDocumentNotification,
	DidCloseTextDocumentNotification,
	DidOpenTextDocumentNotification,
} from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { routeLspServer } from './lspDocumentRouting';
import type { RoutedLspServer } from './lspDocumentRouting';
import { LspDocumentStore } from './lspDocumentStore';
import type { OpenDocumentSnapshot } from './lspWorkspaceEditApply';

/** 会话对外能力（真实实现包装 JSON-RPC 客户端，测试注入替身） */
export interface LspSessionHandle {
	/** 会话是否仍可用 */
	isRunning(): boolean;
	/** 发送请求并等待响应 */
	request<P, R, E>(type: RequestType<P, R, E>, params: RequestParam<P>, timeoutMs?: number): Promise<R>;
	/** 发送通知（不等待响应） */
	notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void>;
	/** 关闭会话 */
	stop(): Promise<void>;
}

/** 会话构造器：由调用方桥接真实客户端与握手参数 */
export type LspSessionStarter = (
	serverId: string,
	config: ScopedLspServerConfig,
	workspaceRoot: string,
	context?: LspSessionContext
) => Promise<LspSessionHandle>;

/** 会话上下文（随会话注入的打开缓冲查询能力） */
export interface LspSessionContext {
	// info 按 uri 取打开缓冲快照，未打开返回 null
	getOpenDocument?: (uri: string) => OpenDocumentSnapshot | null;
}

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
	/** 生成配置的 server 合并表 */
	private servers: Record<string, ScopedLspServerConfig>;
	/** 工作区根 */
	private readonly workspaceRoot: string;
	/** 会话构造器 */
	private readonly startSession: LspSessionStarter;
	/** 已启动会话（serverId → 会话） */
	private readonly sessions = new Map<string, LspSessionHandle>();
	/** 启动中的会话（用于并发去重） */
	private readonly starting = new Map<string, Promise<LspSessionHandle | null>>();
	/** 文档真值仓库 */
	private readonly documents = new LspDocumentStore();
	/** 已打开文档的归属会话（uri → serverId；用于变更与关闭精确投递） */
	private readonly documentOwner = new Map<string, string>();
	/** 是否已整体停止（停止后拒绝新会话） */
	private stopped = false;
	/** 日志器 */
	private readonly logger = aiLogger;

	constructor(options: LspSessionManagerOptions) {
		this.servers = options.servers;
		this.workspaceRoot = options.workspaceRoot;
		this.startSession = options.startSession;
	}

	/** 更新生效配置（下次路由即生效；已启动会话不受影响） */
	setServers(servers: Record<string, ScopedLspServerConfig>): void {
		this.servers = servers;
	}

	/** 会话是否正在运行（供状态查询与测试断言） */
	isSessionRunning(serverId: string): boolean {
		return this.sessions.get(serverId)?.isRunning() === true;
	}

	/** 打开文档并同步到所属会话；无归属或会话不可用时返回 false（调用方静默处理） */
	async openDocument(uri: string, text: string): Promise<boolean> {
		const routed = this.routeFor(uri);
		if (!routed) {
			return false;
		}
		const previousOwner = this.documentOwner.get(uri);
		if (previousOwner && previousOwner !== routed.serverId) {
			await this.closeDocument(uri);
		}
		const session = await this.ensureSession(routed.serverId, routed.config);
		if (!session) {
			return false;
		}
		this.documentOwner.set(uri, routed.serverId);
		if (this.documents.isOpen(uri)) {
			// info 取舍声明：跨 server 重开同 uri 且旧会话 didClose 失败的罕见路径下，新会话可能收到无 didOpen 的
			// info didChange（服务端忽略，无害）；不为此引入每次变更前的状态补发，保持常规路径单次全量投递
			const params = this.documents.update(uri, text);
			return params ? this.safeNotify(session, DidChangeTextDocumentNotification.type, params) : false;
		}
		const params = this.documents.open(uri, routed.languageId, text);
		return this.safeNotify(session, DidOpenTextDocumentNotification.type, params);
	}

	/** 同步文档变更（仅发往该文档所属会话；未打开或会话失效时返回 false） */
	async changeDocument(uri: string, text: string): Promise<boolean> {
		const serverId = this.documentOwner.get(uri);
		const session = serverId ? this.sessions.get(serverId) : undefined;
		if (!session?.isRunning()) {
			return false;
		}
		const params = this.documents.update(uri, text);
		return params ? this.safeNotify(session, DidChangeTextDocumentNotification.type, params) : false;
	}

	/** 关闭文档并通知所属会话（未打开时返回 false） */
	async closeDocument(uri: string): Promise<boolean> {
		const serverId = this.documentOwner.get(uri);
		this.documentOwner.delete(uri);
		const params = this.documents.close(uri);
		const session = serverId ? this.sessions.get(serverId) : undefined;
		if (!params || !session?.isRunning()) {
			return false;
		}
		return this.safeNotify(session, DidCloseTextDocumentNotification.type, params);
	}

	/**
	 * 向文档所属会话发送请求（补全 / 悬停 / 跳转 / 引用 / 格式化）。
	 * 无归属 server 或会话启动失败时返回 null，由渲染层按「无能力」静默降级。
	 */
	async requestForDocument<P, R, E>(
		uri: string,
		type: RequestType<P, R, E>,
		params: RequestParam<P>,
		timeoutMs?: number
	): Promise<R | null> {
		const routed = this.routeFor(uri);
		if (!routed) {
			return null;
		}
		const session = await this.ensureSession(routed.serverId, routed.config);
		if (!session) {
			return null;
		}
		return session.request(type, params, timeoutMs);
	}

	/** 停止全部会话（含启动中的会话）并清空文档状态；幂等，且停止后可再次开启（开关来回切换无需重启） */
	async stopAll(): Promise<void> {
		this.stopped = true;
		const starts = [...this.starting.values()];
		const handles = [...this.sessions.values()];
		this.sessions.clear();
		this.documentOwner.clear();
		this.documents.clear();
		await Promise.all([
			...handles.map((session) => this.stopQuietly(session)),
			...starts.map((pending) => pending.then(() => undefined, () => undefined)),
		]);
		this.stopped = false;
	}

	/** 按扩展名路由文件；无归属返回 null */
	private routeFor(uri: string): RoutedLspServer | null {
		return routeLspServer(this.servers, uri);
	}

	// info 取打开缓冲快照（版本 + 全文），未打开返回 null
	private getOpenDocumentSnapshot(uri: string): OpenDocumentSnapshot | null {
		const version = this.documents.getVersion(uri);
		const text = this.documents.getText(uri);
		return version === null || text === null ? null : { version, text };
	}

	/** 确保会话可用：命中运行中会话直接复用，并发启动只执行一次，失败返回 null */
	private async ensureSession(
		serverId: string,
		config: ScopedLspServerConfig
	): Promise<LspSessionHandle | null> {
		if (this.stopped) {
			return null;
		}
		const existing = this.sessions.get(serverId);
		if (existing?.isRunning()) {
			return existing;
		}
		if (existing) {
			this.sessions.delete(serverId);
		}
		const pending = this.starting.get(serverId);
		if (pending) {
			return pending;
		}
		const task = this.launchSession(serverId, config);
		this.starting.set(serverId, task);
		return task;
	}

	/** 启动会话并登记；失败仅记录日志并返回 null（失败隔离，不影响其他 server） */
	private async launchSession(
		serverId: string,
		config: ScopedLspServerConfig
	): Promise<LspSessionHandle | null> {
		try {
			const session = await this.startSession(serverId, config, this.workspaceRoot, {
				getOpenDocument: (uri) => this.getOpenDocumentSnapshot(uri),
			});
			if (this.stopped) {
				await this.stopQuietly(session);
				return null;
			}
			this.sessions.set(serverId, session);
			// info 新会话没有旧文档状态，须按归属补发 didOpen；否则进程崩溃重建后服务端对该文档无任何认知
			for (const doc of this.documents.snapshot()) {
				if (this.documentOwner.get(doc.uri) !== serverId) {
					continue;
				}
				await this.safeNotify(session, DidOpenTextDocumentNotification.type, {
					textDocument: {
						uri: doc.uri,
						languageId: doc.languageId,
						version: this.documents.getVersion(doc.uri) ?? 1,
						text: doc.text,
					},
				});
			}
			return session;
		} catch (err: unknown) {
			this.logger.error(`[ide-lsp] ${serverId} 会话启动失败: ${String(err)}`);
			return null;
		} finally {
			this.starting.delete(serverId);
		}
	}

	/** 发送通知并把传输层异常降级为 false（文档同步失败不应打断编辑） */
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

	/** 关闭单个会话并吞掉异常（整体停止不应被单个会话拖垮） */
	private async stopQuietly(session: LspSessionHandle): Promise<void> {
		try {
			await session.stop();
		} catch (err: unknown) {
			this.logger.error(`[ide-lsp] 关闭会话失败: ${String(err)}`);
		}
	}
}
