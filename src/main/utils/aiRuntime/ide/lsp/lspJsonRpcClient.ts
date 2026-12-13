/**
 * lspJsonRpcClient — 单个语言服务器的 JSON-RPC 连接层。
 *
 * 基于官方流式读写器与协议定义：负责握手（initialize / initialized）、
 * 请求与通知收发、服务器反向请求应答、进程异常退出时的挂起请求清理与优雅关闭。
 * 进程生命周期委托给 LspServerProcess，本模块不直接操作 child_process。
 */
import {
	createMessageConnection,
	NotificationType,
	StreamMessageReader,
	StreamMessageWriter,
} from 'vscode-jsonrpc/node';
import type {
	Disposable,
	MessageConnection,
	RequestParam,
	RequestType,
} from 'vscode-jsonrpc/node';
import {
	DidChangeWatchedFilesNotification, DidOpenTextDocumentNotification, ExitNotification, InitializeRequest,
	InitializedNotification, LogMessageNotification, PublishDiagnosticsNotification, ShutdownRequest,
} from 'vscode-languageserver-protocol';
import type {
	FileEvent,
	InitializeParams,
	LogMessageParams,
	ServerCapabilities,
} from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import { samplePerfAsync } from '../../perf/perfSampling';
import {
	bucketRootScaleByRootCount,
	buildLspPerfDimensions,
	type RootScaleBucket,
} from '../../perf/perfDimensions';
import { LspRegistrationBus } from './lspRegistrationBus';
import { registerLspReverseHandlers } from './lspReverseRequestHandlers';
import { applyWorkProgress, describeActiveProgress, type LspWorkProgress } from './lspWorkProgress';
import {
	createProtocolLogger,
	disposeAll,
	LSP_REQUEST_TIMEOUT_MS,
	LSP_SHUTDOWN_TIMEOUT_MS,
	LSP_STARTUP_MAX_MS,
	withTimeout,
} from './lspRpcSupport';
import type { LspClientHandlers } from './lspRpcSupport';
import type { LspRegistrationListener } from './lspSessionTypes';
import {
	buildProcessExitError,
	buildTsserverExitError,
	isTypeScriptLanguageServer,
	LspServerExitTracker,
	matchTsserverExitLog,
} from './lspServerExitDetection';
import type { LspServerStatus } from './lspServerExitDetection';
import { LspServerProcess } from './lspServerProcess';
import type { LspServerSpec } from './lspServerProcess';

// info 超时常量与回调契约由连接支持层维护，此处再导出保持既有引用路径稳定
export { LSP_REQUEST_TIMEOUT_MS, LSP_SHUTDOWN_TIMEOUT_MS } from './lspRpcSupport';
export type { LspClientHandlers } from './lspRpcSupport';

/** 首个 didOpen 后无进度时，项目加载静默窗口的默认时长（毫秒） */
const PROJECT_LOAD_SILENT_MS = 2_000;

/** 进度结束后确认项目加载完成的安静窗口（毫秒） */
const PROJECT_LOAD_QUIET_MS = 500;

/** 项目加载等待上限（毫秒） */
const PROJECT_LOAD_TIMEOUT_MS = 15_000;

/** 进度通知的最小形状 */
interface LspProgressParams {
	/** 进度 token */
	token?: string | number;
	/** 进度值 */
	value?: {
		/** 阶段：begin / report / end */
		kind?: string;
		/** 进度标题 */
		title?: unknown;
		/** 进度消息 */
		message?: unknown;
		/** 完成百分比 */
		percentage?: unknown;
	};
}

/** 进度通知类型（$/progress） */
const LspProgressNotification = new NotificationType<LspProgressParams>('$/progress');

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
	/** 服务器失败态（子进程退出后拒绝在途与后续请求） */
	private readonly exitTracker = new LspServerExitTracker();
	/** 是否为 TypeScript 语言服务器（决定是否解析 tsserver 退出日志） */
	private readonly typescriptServer: boolean;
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
	/** 项目加载完成信号（首个 didOpen 后开始计时） */
	private readonly projectLoaded: Promise<void>;
	/** 项目加载完成回调 */
	private readonly resolveProjectLoaded: () => void;
	/** 项目加载是否已结算 */
	private projectLoadSettled = false;
	/** 是否已收到首个 didOpen */
	private firstDidOpenSeen = false;
	/** 服务器是否已上报过进度 */
	private progressSeen = false;
	/** 仍在进行的进度 token（token → 标题/消息/百分比） */
	private readonly progressTokens = new Map<string, LspWorkProgress>();
	/** 首个 didOpen 静默窗口定时器 */
	private silentTimer: NodeJS.Timeout | null = null;
	/** 进度结束后的安静窗口定时器 */
	private quietTimer: NodeJS.Timeout | null = null;
	/** 项目加载等待上限定时器 */
	private loadDeadlineTimer: NodeJS.Timeout | null = null;

	/** 启动进程并挂接退出与 stderr 回调（此时尚未建立协议连接） */
	constructor(spec: LspServerSpec, handlers: LspClientHandlers = {}) {
		this.spec = spec;
		this.handlers = handlers;
		this.typescriptServer = isTypeScriptLanguageServer(spec.command, spec.args);
		let resolveProjectLoaded = (): void => undefined;
		this.projectLoaded = new Promise<void>((resolve) => {
			resolveProjectLoaded = resolve;
		});
		this.resolveProjectLoaded = resolveProjectLoaded;
		this.process = new LspServerProcess(spec, {
			onStderr: (text) => this.logger.info(`[ide-lsp] ${spec.serverId} stderr: ${text.trimEnd()}`),
			onExit: (info) => this.handleProcessExit(info.expected, info.code, info.signal),
			onStdoutClosed: (reason) => this.handleStreamClosed(reason),
		});
	}

	/** 服务器能力（未完成握手为 null） */
	get serverCapabilities(): ServerCapabilities | null {
		return this.capabilities;
	}

	/** 会话状态（子进程退出后为 error） */
	get serverStatus(): LspServerStatus {
		return this.exitTracker.status;
	}

	/** 失败原因（未进入失败态为 null） */
	get failureReason(): Error | null {
		return this.exitTracker.error;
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

	/** 会话是否仍可用（连接存在、进程在运行且未进入失败态） */
	isRunning(): boolean {
		return (
			!this.closed &&
			this.exitTracker.status === 'running' &&
			this.connection !== null &&
			this.process.isRunning()
		);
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
		// info 握手使用独立硬 deadline，避免未响应的服务器把会话启动无限拖住
		const startupMs = Math.min(this.spec.startupTimeoutMs ?? LSP_STARTUP_MAX_MS, LSP_STARTUP_MAX_MS);
		try {
			// info 握手请求按 LSP JSON-RPC 往返计时写入 lsp 指标（含 server/操作/根规模维度）
			const result = await samplePerfAsync(
				'lsp',
				() =>
					withTimeout(
						connection.sendRequest(InitializeRequest.type, initParams),
						startupMs,
						InitializeRequest.method
					),
				dimensions
			);
			this.capabilities = result.capabilities ?? {};
			this.process.touch();
			await connection.sendNotification(InitializedNotification.type, {});
			this.logger.info(`[ide-lsp] ${this.spec.serverId} 握手完成`);
			return this.capabilities;
		} catch (error: unknown) {
			// info 未完成 initialize 的会话没有正常 shutdown 握手：立即整杀进程树，避免孤儿进程
			this.closed = true;
			this.settleProjectLoad();
			disposeAll(this.subscriptions);
			if (this.connection) {
				this.connection.dispose();
				this.connection = null;
			}
			this.process.killNow();
			throw error;
		}
	}

	/** 发送请求并等待响应（带超时，失败时拒绝） */
	async request<P, R, E>(
		type: RequestType<P, R, E>,
		params: RequestParam<P>,
		timeoutMs?: number
	): Promise<R> {
		// info 已进入失败态时直接抛出退出原因，避免调用方把空结果误当成功
		this.exitTracker.throwIfFailed();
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
				this.trackPending(() =>
					withTimeout(
						connection.sendRequest(type, params),
						timeoutMs ?? this.requestTimeoutMs(),
						type.method
					)
				),
			dimensions
		);
	}

	/** 发送通知（不等待响应；写入失败会拒绝） */
	async notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void> {
		this.exitTracker.throwIfFailed();
		const connection = this.requireConnection(type.method);
		this.process.touch();
		await connection.sendNotification(type, params);
		// info 项目加载窗口以首个 didOpen 为锚点：服务器通常在首个文档打开后才开始索引
		if (type.method === DidOpenTextDocumentNotification.method) {
			this.noteDidOpen();
		}
	}

	/** 等待项目加载完成；首个 didOpen 之前立即返回，避免无文档查询被拖住 */
	waitForProjectLoaded(): Promise<void> {
		return this.firstDidOpenSeen ? this.projectLoaded : Promise.resolve();
	}

	/** 仍在进行的索引进度描述，如「importing Gradle project (45%)」；无进度返回 undefined */
	get activeProgress(): string | undefined {
		return describeActiveProgress(this.progressTokens.values());
	}

	/**
	 * 向服务器投递外部文件变更（客户端代管 watcher 时使用）。
	 * 外部改文件不代表使用方仍在工作，因此不刷新子进程空闲计时。
	 */
	async notifyWatchedFiles(changes: FileEvent[]): Promise<void> {
		const connection = this.requireConnection(DidChangeWatchedFilesNotification.method);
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
		this.settleProjectLoad();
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
		this.settleProjectLoad();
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

	/** 登记在途请求：服务器进入失败态时立即以退出原因拒绝，避免挂起至超时 */
	private trackPending<R>(run: () => Promise<R>): Promise<R> {
		return new Promise<R>((resolve, reject) => {
			let settled = false;
			const detach = this.exitTracker.track((error) => {
				if (settled) {
					return;
				}
				settled = true;
				reject(error);
			});
			run().then(
				(value) => {
					if (settled) {
						return;
					}
					settled = true;
					detach();
					resolve(value);
				},
				(error: unknown) => {
					if (settled) {
						return;
					}
					settled = true;
					detach();
					reject(error instanceof Error ? error : new Error(String(error)));
				}
			);
		});
	}

	/** 进程退出处理：清理连接与订阅，异常退出时记录失败态并上报（主动关闭不报错） */
	private handleProcessExit(expected: boolean, code: number | null, signal: NodeJS.Signals | null): void {
		this.settleProjectLoad();
		if (!expected && !this.closed) {
			const failure = buildProcessExitError({
				serverId: this.spec.serverId,
				code,
				signal: signal ?? null,
			});
			// info 仅首次失败上报，避免 tsserver 已失败后进程再退出时重复通知
			if (this.exitTracker.fail(failure)) {
				this.handlers.onError?.(failure);
			}
		}
		disposeAll(this.subscriptions);
		// info 连接销毁会一次性拒绝所有挂起请求，避免调用方永久等待
		if (this.connection) {
			this.connection.dispose();
			this.connection = null;
		}
	}

	/** stdout 先于进程退出关闭：进程可能仍存活，按失败态处理并终止失效会话 */
	private handleStreamClosed(reason: 'end' | 'error'): void {
		if (this.closed) {
			return;
		}
		this.failServer(
			buildProcessExitError({
				serverId: this.spec.serverId,
				code: null,
				signal: null,
				detail: reason === 'end' ? 'stdout closed' : 'stdout read failed',
			})
		);
	}

	/** 记录失败态：拒绝在途请求、结算项目加载并终止已失效的连接与进程 */
	private failServer(error: Error): void {
		if (!this.exitTracker.fail(error)) {
			return;
		}
		this.logger.error(`[ide-lsp] ${error.message}`);
		this.settleProjectLoad();
		this.handlers.onError?.(error);
		// info wrapper 仍存活但子进程已死：销毁连接并终止进程，下一次请求按需重建
		disposeAll(this.subscriptions);
		if (this.connection) {
			this.connection.dispose();
			this.connection = null;
		}
		this.process.killNow();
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

	/** 订阅诊断推送、项目加载进度与服务器日志 */
	private subscribeDiagnostics(connection: MessageConnection): void {
		this.subscriptions.push(
			connection.onNotification(PublishDiagnosticsNotification.type, (params) => {
				this.process.touch();
				this.handlers.onDiagnostics?.(params);
			}),
			connection.onNotification(LspProgressNotification, (params) => {
				this.handleProgress(params);
			}),
			connection.onNotification(LogMessageNotification.type, (params) => {
				this.handleServerLogMessage(params);
			})
		);
	}

	/** 处理服务器日志：tsserver 子进程退出时进入失败态并终止失效会话 */
	private handleServerLogMessage(params: LogMessageParams): void {
		if (!this.typescriptServer || this.closed) {
			return;
		}
		const exit = matchTsserverExitLog(params.message);
		if (exit) {
			this.failServer(buildTsserverExitError({ serverId: this.spec.serverId, exit }));
		}
	}

	/** 首个 didOpen：进度服务器等待其进度结束，静默服务器按固定窗口兜底 */
	private noteDidOpen(): void {
		if (this.firstDidOpenSeen || this.closed) {
			return;
		}
		this.firstDidOpenSeen = true;
		this.armLoadDeadline();
		if (this.progressSeen) {
			this.scheduleQuietSettle();
			return;
		}
		this.armSilentWindow();
	}

	/** 处理 $/progress：开始/报告时抑制静默窗口，结束且无剩余任务后进入安静窗口 */
	private handleProgress(raw: unknown): void {
		if (this.closed || !raw || typeof raw !== 'object') {
			return;
		}
		const params = raw as LspProgressParams;
		const kind = params.value?.kind;
		if (kind === 'begin' || kind === 'report') {
			this.progressSeen = true;
			this.clearSilentWindow();
			this.clearQuietWindow();
			if (params.token !== undefined) {
				// info 按 token 记录标题/消息/百分比；report 阶段在已有条目上增量更新
				const token = String(params.token);
				const progress = this.progressTokens.get(token) ?? {};
				applyWorkProgress(progress, params.value ?? {});
				this.progressTokens.set(token, progress);
			}
			return;
		}
		if (kind === 'end') {
			if (params.token !== undefined) {
				this.progressTokens.delete(String(params.token));
			}
			if (this.progressTokens.size === 0) {
				this.scheduleQuietSettle();
			}
		}
	}

	/** 启动首个 didOpen 的静默窗口 */
	private armSilentWindow(): void {
		this.clearSilentWindow();
		const timer = setTimeout(() => {
			this.silentTimer = null;
			if (!this.progressSeen) {
				this.settleProjectLoad();
			}
		}, this.spec.projectLoadSilentMs ?? PROJECT_LOAD_SILENT_MS);
		timer.unref?.();
		this.silentTimer = timer;
	}

	/** 进度结束后等待安静窗口再结算 */
	private scheduleQuietSettle(): void {
		this.clearQuietWindow();
		const timer = setTimeout(() => {
			this.quietTimer = null;
			if (this.progressTokens.size === 0) {
				this.settleProjectLoad();
			}
		}, this.spec.projectLoadQuietMs ?? PROJECT_LOAD_QUIET_MS);
		timer.unref?.();
		this.quietTimer = timer;
	}

	/** 启动项目加载等待上限 */
	private armLoadDeadline(): void {
		this.clearLoadDeadline();
		const timer = setTimeout(() => {
			this.loadDeadlineTimer = null;
			this.settleProjectLoad();
		}, this.spec.projectLoadTimeoutMs ?? PROJECT_LOAD_TIMEOUT_MS);
		timer.unref?.();
		this.loadDeadlineTimer = timer;
	}

	/** 结算项目加载并清理全部窗口定时器（幂等） */
	private settleProjectLoad(): void {
		this.clearSilentWindow();
		this.clearQuietWindow();
		this.clearLoadDeadline();
		if (this.projectLoadSettled) {
			return;
		}
		this.projectLoadSettled = true;
		// info 项目加载结算时仍有索引进度：记录观测日志，提示此轮诊断可能不完整
		if (!this.closed && this.progressTokens.size > 0) {
			this.logger.info(`[ide-lsp] ${this.spec.serverId} 项目加载结束仍有索引进度: ${this.activeProgress ?? ''}`);
		}
		this.resolveProjectLoaded();
	}

	/** 清理静默窗口 */
	private clearSilentWindow(): void {
		if (this.silentTimer) {
			clearTimeout(this.silentTimer);
			this.silentTimer = null;
		}
	}

	/** 清理安静窗口 */
	private clearQuietWindow(): void {
		if (this.quietTimer) {
			clearTimeout(this.quietTimer);
			this.quietTimer = null;
		}
	}

	/** 清理等待上限 */
	private clearLoadDeadline(): void {
		if (this.loadDeadlineTimer) {
			clearTimeout(this.loadDeadlineTimer);
			this.loadDeadlineTimer = null;
		}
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
