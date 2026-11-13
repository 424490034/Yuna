/**
 * lspJsonRpcClient — 单个语言服务器的 JSON-RPC 连接层。
 *
 * 基于官方流式读写器与协议定义：负责握手（initialize / initialized）、
 * 请求与通知收发、服务器反向请求应答、进程异常退出时的挂起请求清理与优雅关闭。
 * 进程生命周期委托给 LspServerProcess，本模块不直接操作 child_process。
 */
// info 显式取 node:timers：jsdom 环境下全局 setTimeout 返回数字而非 Node Timeout，缺 unref 会抛错
import { setTimeout as nodeSetTimeout } from 'node:timers';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import type {
	Disposable,
	Logger,
	MessageConnection,
	NotificationType,
	RequestParam,
	RequestType,
} from 'vscode-jsonrpc/node';
import {
	ExitNotification, InitializeRequest, InitializedNotification, PublishDiagnosticsNotification,
	ShutdownRequest,
} from 'vscode-languageserver-protocol';
import type { InitializeParams, PublishDiagnosticsParams, ServerCapabilities } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import { registerLspReverseHandlers } from './lspReverseRequestHandlers';
import type { OpenDocumentSnapshot } from './lspWorkspaceEditApply';
import { LspServerProcess } from './lspServerProcess';
import type { LspServerSpec } from './lspServerProcess';

/** 单请求默认超时（毫秒；与既有 TS 通道口径一致，超时视为 server 卡死） */
export const LSP_REQUEST_TIMEOUT_MS = 30_000;

/** 关闭握手超时（毫秒；server 无响应时不阻塞退出流程） */
export const LSP_SHUTDOWN_TIMEOUT_MS = 3_000;

/** 连接层回调 */
export interface LspClientHandlers {
	/** 服务器推送的诊断（textDocument/publishDiagnostics） */
	onDiagnostics?: (params: PublishDiagnosticsParams) => void;
	/** 连接层错误（进程异常退出等） */
	onError?: (error: Error) => void;
	// info 打开缓冲快照查询（applyEdit 版本比对与未保存内容保护）
	getOpenDocument?: (uri: string) => OpenDocumentSnapshot | null;
}

/** 构造转发到主进程日志器的协议日志器 */
function createProtocolLogger(label: string): Logger {
	const info = (message: string): void => aiLogger.info(`[ide-lsp] ${label} ${message}`);
	return {
		error: (message: string) => aiLogger.error(`[ide-lsp] ${label} ${message}`),
		warn: (message: string) => aiLogger.warn(`[ide-lsp] ${label} ${message}`),
		info,
		log: info,
	};
}

/** 为 Promise 附加超时，超时后抛出带标签的错误（超时后原响应被忽略） */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = nodeSetTimeout(() => {
			reject(new Error(`${label} 超时（${timeoutMs}ms）`));
		}, timeoutMs);
		if (typeof timer.unref === 'function') timer.unref();
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				clearTimeout(timer);
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		);
	});
}

/** 语言服务器 JSON-RPC 客户端（一次性会话：start → 收发 → stop） */
export class LspJsonRpcClient {
	/** 启动参数（服务器标识用于日志） */
	private readonly spec: LspServerSpec;
	/** 进程包装 */
	private readonly process: LspServerProcess;
	/** 连接层回调 */
	private readonly handlers: LspClientHandlers;
	/** 协议连接（start 后可用，关闭后置空） */
	private connection: MessageConnection | null = null;
	/** 服务器能力（initialize 结果） */
	private capabilities: ServerCapabilities | null = null;
	/** 是否已请求关闭（stop 后置真） */
	private closed = false;
	/** 连接建立时注册的订阅句柄（诊断与反向请求应答） */
	private readonly subscriptions: Disposable[] = [];
	/** 服务器动态注册能力（注册 id → 方法名） */
	private readonly dynamicRegistrations = new Map<string, string>();
	/** 日志器 */
	private readonly logger = aiLogger;

	/** 启动进程并挂接退出与 stderr 回调（此时尚未建立协议连接） */
	constructor(spec: LspServerSpec, handlers: LspClientHandlers = {}) {
		this.spec = spec;
		this.handlers = handlers;
		this.process = new LspServerProcess(spec, {
			onStderr: (text) => this.logger.info(`[ide-lsp] ${spec.serverId} stderr: ${text.trimEnd()}`),
			onExit: (info) => this.handleProcessExit(info.expected, info.code),
		});
	}

	/** 服务器能力（未完成握手为 null） */
	get serverCapabilities(): ServerCapabilities | null {
		return this.capabilities;
	}

	/** 当前动态注册的能力方法名（供诊断与测试） */
	get dynamicCapabilityMethods(): string[] {
		return [...this.dynamicRegistrations.values()];
	}

	/** 会话是否仍可用（连接存在且进程在运行） */
	isRunning(): boolean {
		return !this.closed && this.connection !== null && this.process.isRunning();
	}

	/** 建立连接并完成 initialize / initialized 握手 */
	async start(initParams: InitializeParams): Promise<ServerCapabilities> {
		if (this.connection) {
			throw new Error('LSP 会话已启动，禁止重复握手');
		}
		const stdout = this.process.stdout;
		const stdin = this.process.stdin;
		if (!stdout || !stdin) {
			throw new Error('语言服务器标准流不可用，无法建立协议连接');
		}
		const connection = createMessageConnection(
			new StreamMessageReader(stdout),
			new StreamMessageWriter(stdin),
			createProtocolLogger(this.spec.serverId)
		);
		this.connection = connection;
		this.registerReverseHandlers(connection, initParams.rootUri ?? null);
		this.subscribeDiagnostics(connection);
		connection.listen();
		const result = await withTimeout(
			connection.sendRequest(InitializeRequest.type, initParams),
			LSP_REQUEST_TIMEOUT_MS,
			InitializeRequest.method
		);
		this.capabilities = result.capabilities ?? {};
		this.process.touch();
		await connection.sendNotification(InitializedNotification.type, {});
		this.logger.info(`[ide-lsp] ${this.spec.serverId} 握手完成`);
		return this.capabilities;
	}

	/** 发送请求并等待响应（带超时，失败时拒绝） */
	async request<P, R, E>(
		type: RequestType<P, R, E>,
		params: RequestParam<P>,
		timeoutMs = LSP_REQUEST_TIMEOUT_MS
	): Promise<R> {
		const connection = this.requireConnection(type.method);
		this.process.touch();
		return withTimeout(connection.sendRequest(type, params), timeoutMs, type.method);
	}

	/** 发送通知（不等待响应；写入失败会拒绝） */
	async notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void> {
		const connection = this.requireConnection(type.method);
		this.process.touch();
		await connection.sendNotification(type, params);
	}

	/** 订阅服务器通知，返回可释放句柄 */
	onNotification<P>(type: NotificationType<P>, handler: (params: P) => void): Disposable {
		const connection = this.requireConnection(type.method);
		return connection.onNotification(type, handler);
	}

	/** 优雅关闭：shutdown → exit → 关闭连接 → 终止进程（幂等） */
	async stop(): Promise<void> {
		if (this.closed) {
			return;
		}
		this.closed = true;
		const connection = this.connection;
		if (connection) {
			await this.sendShutdown(connection);
			this.disposeSubscriptions();
			connection.dispose();
			this.connection = null;
		}
		await this.process.terminate();
		this.logger.info(`[ide-lsp] ${this.spec.serverId} 会话已关闭`);
	}

	/** 取连接，未建立或已关闭时抛出明确错误 */
	private requireConnection(action: string): MessageConnection {
		if (!this.connection) {
			throw new Error(`LSP 连接不可用，无法执行 ${action}`);
		}
		return this.connection;
	}

	/** 进程退出处理：清理连接与订阅，异常退出时上报（主动关闭不报错） */
	private handleProcessExit(expected: boolean, code: number | null): void {
		this.disposeSubscriptions();
		// info 连接销毁会一次性拒绝所有挂起请求，避免调用方永久等待
		if (this.connection) {
			this.connection.dispose();
			this.connection = null;
		}
		if (!expected && !this.closed) {
			this.handlers.onError?.(new Error(`语言服务器 ${this.spec.serverId} 异常退出（code=${code ?? 'null'}）`));
		}
	}

	/** 关闭握手（失败与非零响应均忽略，关闭流程不因 server 异常而阻塞） */
	private async sendShutdown(connection: MessageConnection): Promise<void> {
		if (!this.process.isRunning()) {
			return;
		}
		try {
			await withTimeout(connection.sendRequest(ShutdownRequest.type), LSP_SHUTDOWN_TIMEOUT_MS, ShutdownRequest.method);
		} catch {
			// server 已崩溃或无响应，直接进入进程终止
		}
		try {
			await connection.sendNotification(ExitNotification.type);
		} catch {
			// 退出通知发送失败可忽略，进程终止兜底
		}
	}

	/** 订阅诊断推送 */
	private subscribeDiagnostics(connection: MessageConnection): void {
		this.subscriptions.push(
			connection.onNotification(PublishDiagnosticsNotification.type, (params) => {
				this.process.touch();
				this.handlers.onDiagnostics?.(params);
			})
		);
	}

	/** 注册服务器反向请求应答（未应答会导致服务端等待至超时） */
	private registerReverseHandlers(connection: MessageConnection, rootUri: string | null): void {
		registerLspReverseHandlers({
			connection,
			settings: this.spec.settings,
			rootUri,
			subscriptions: this.subscriptions,
			registrations: this.dynamicRegistrations,
			getOpenDocument: this.handlers.getOpenDocument,
		});
	}

	/** 释放全部订阅 */
	private disposeSubscriptions(): void {
		while (this.subscriptions.length > 0) {
			const disposable = this.subscriptions.pop();
			try {
				disposable?.dispose();
			} catch {
				// 连接已销毁时 dispose 可能抛错，忽略
			}
		}
	}
}
