/**
 * lspJsonRpcClient — 单个语言服务器的 JSON-RPC 连接层。
 *
 * 基于官方流式读写器与协议定义：负责握手（initialize / initialized）、
 * 请求与通知收发、服务器反向请求应答、进程异常退出时的挂起请求清理与优雅关闭。
 * 进程生命周期委托给 LspServerProcess，本模块不直接操作 child_process。
 */
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import type {
	Disposable,
	MessageConnection,
	NotificationType,
	RequestParam,
	RequestType,
} from 'vscode-jsonrpc/node';
import {
	DidChangeWatchedFilesNotification, ExitNotification, InitializeRequest, InitializedNotification,
	PublishDiagnosticsNotification, ShutdownRequest,
} from 'vscode-languageserver-protocol';
import type { FileEvent, InitializeParams, ServerCapabilities } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import { samplePerfAsync } from '../../perf/perfSampling';
import {
	bucketRootScaleByRootCount,
	buildLspPerfDimensions,
	type RootScaleBucket,
} from '../../perf/perfDimensions';
import { LspRegistrationBus } from './lspRegistrationBus';
import { registerLspReverseHandlers } from './lspReverseRequestHandlers';
import { createProtocolLogger, disposeAll, LSP_REQUEST_TIMEOUT_MS, LSP_SHUTDOWN_TIMEOUT_MS, withTimeout } from './lspRpcSupport';
import type { LspClientHandlers } from './lspRpcSupport';
import type { LspRegistrationListener } from './lspSessionTypes';
import { LspServerProcess } from './lspServerProcess';
import type { LspServerSpec } from './lspServerProcess';

// info 超时常量与回调契约由连接支持层维护，此处再导出保持既有引用路径稳定
export { LSP_REQUEST_TIMEOUT_MS, LSP_SHUTDOWN_TIMEOUT_MS } from './lspRpcSupport';
export type { LspClientHandlers } from './lspRpcSupport';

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
	/** 根规模桶（握手时按工作区根数量确定，供后续请求维度采样） */
	private rootScale: RootScaleBucket = 'empty';
	/** 连接建立时注册的订阅句柄（诊断与反向请求应答） */
	private readonly subscriptions: Disposable[] = [];
	/** 服务器动态注册能力（注册 id → 方法名） */
	private readonly dynamicRegistrations = new Map<string, string>();
	/** 动态能力事件总线 */
	private readonly registrationBus = new LspRegistrationBus();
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

	/** 服务器是否支持拉取诊断（initialize 声明的 diagnosticProvider） */
	get supportsDocumentDiagnostics(): boolean {
		return Boolean(this.capabilities?.diagnosticProvider);
	}

	/** 订阅动态注册能力；握手期已到达的事件在订阅时补发 */
	onRegistration(listener: LspRegistrationListener): () => void {
		return this.registrationBus.onRegistration(listener);
	}

	/** 订阅动态注销能力；握手期已到达的事件在订阅时补发 */
	onUnregistration(listener: LspRegistrationListener): () => void {
		return this.registrationBus.onUnregistration(listener);
	}

	/** 会话是否仍可用（连接存在且进程在运行） */
	isRunning(): boolean {
		return !this.closed && this.connection !== null && this.process.isRunning();
	}

	/** 保持子进程存活：仅重置空闲回收计时，不发送协议消息 */
	keepAlive(): void {
		if (this.closed) {
			return;
		}
		this.process.touch();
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
		// info 握手前按工作区根数量锁定根规模桶，后续请求沿用同一维度
		const rootCount = initParams.workspaceFolders?.length ?? (initParams.rootUri ? 1 : 0);
		this.rootScale = bucketRootScaleByRootCount(rootCount);
		const dimensions = buildLspPerfDimensions({
			serverId: this.spec.serverId,
			method: InitializeRequest.method,
			rootScale: this.rootScale,
		});
		// info 握手请求按 LSP JSON-RPC 往返计时写入 lsp 指标（含 server/操作/根规模维度）
		const result = await samplePerfAsync(
			'lsp',
			() =>
				withTimeout(
					connection.sendRequest(InitializeRequest.type, initParams),
					this.requestTimeoutMs(),
					InitializeRequest.method
				),
			dimensions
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
		timeoutMs?: number
	): Promise<R> {
		const connection = this.requireConnection(type.method);
		this.process.touch();
		const dimensions = buildLspPerfDimensions({
			serverId: this.spec.serverId,
			method: type.method,
			rootScale: this.rootScale,
		});
		// info 请求/响应往返计时写入 lsp 指标（含 server/操作/根规模维度）；超时或失败不写样本
		return samplePerfAsync(
			'lsp',
			() =>
				withTimeout(connection.sendRequest(type, params), timeoutMs ?? this.requestTimeoutMs(), type.method),
			dimensions
		);
	}

	/** 发送通知（不等待响应；写入失败会拒绝） */
	async notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void> {
		const connection = this.requireConnection(type.method);
		this.process.touch();
		await connection.sendNotification(type, params);
	}

	/** 向服务器投递外部文件变更（客户端代管 watcher 时使用） */
	async notifyWatchedFiles(changes: FileEvent[]): Promise<void> {
		const connection = this.requireConnection(DidChangeWatchedFilesNotification.method);
		this.process.touch();
		await connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes });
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
			disposeAll(this.subscriptions);
			connection.dispose();
			this.connection = null;
		}
		await this.process.terminate();
		this.logger.info(`[ide-lsp] ${this.spec.serverId} 会话已关闭`);
	}

	/** 进程退出时的同步关闭：丢弃连接与订阅并终止子进程（不能等待异步收尾） */
	disposeSync(): void {
		this.closed = true;
		disposeAll(this.subscriptions);
		if (this.connection) {
			this.connection.dispose();
			this.connection = null;
		}
		this.process.killNow();
	}

	/** 当前会话的请求超时：服务器单独配置优先，否则取全局默认 */
	private requestTimeoutMs(): number {
		return this.spec.requestTimeoutMs ?? LSP_REQUEST_TIMEOUT_MS;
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
		disposeAll(this.subscriptions);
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
			onRegistration: (registration) => this.registrationBus.emitRegistration(registration),
			onUnregistration: (registration) => this.registrationBus.emitUnregistration(registration),
		});
	}
}
