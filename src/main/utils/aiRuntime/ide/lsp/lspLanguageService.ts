/**
 * lspLanguageService — 通用 LSP 会话的进程级编排。
 *
 * 按工作区根隔离会话（多窗口互不串流）；配置来源由外部注入（插件四层合并 + 已安装并启用的下载型 server）。
 * 文档同步与诊断按扩展名路由到全部归属服务器（主服务器 + linter），语义查询只走主服务器；
 * 配置变更时重启会话并保留打开文档，新配置启动失败则回退旧配置。
 */
import { fileURLToPath } from 'node:url';
import type { Diagnostic, PublishDiagnosticsParams } from 'vscode-languageserver-protocol';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspDiagnosticsLedger } from './lspDiagnosticsLedger';
import { LspDiagnosticsStore } from './lspDiagnosticsStore';
import type { LspLanguageServiceOptions, LspReloadOptions } from './lspLanguageServiceOptions';
import { fileUriOf } from './lspPathUtils';
import { LspPullCoordinator } from './lspPullCoordinator';
import { limitDiagnosticMessages } from './lspPullDiagnostics';
import { executeLspCommand, executeLspQuery } from './lspQueryExecutor';
import type { LspQueryInput } from './lspQueryTypes';
import type { LspServerReloadOutcome } from './lspServerReload';
import { serversFingerprint } from './lspServerFingerprint';
import { LspSessionManager } from './lspSessionManager';
import type { LspSessionStarter } from './lspSessionManager';
import { LspSessionDaemon } from './lspSessionDaemon';
import { createLspSessionStarter } from './lspSessionStarter';
import { bindWatchedFiles, unbindWatchedFiles } from './lspWatchedFilesBinding';
import type { WatchedFilesBinding } from './lspWatchedFilesBinding';

// info 查询契约与路径换算独立维护，此处再导出保持既有引用路径稳定
export type { LspQueryInput, LspQueryKind } from './lspQueryTypes';
export type { LspLanguageServiceOptions, LspReloadOptions } from './lspLanguageServiceOptions';
export { fileUriOf } from './lspPathUtils';

/** 单工作区条目 */
interface WorkspaceEntry {
	/** 会话管理器（init 完成后可用） */
	manager: LspSessionManager;
	/** 初始化完成信号 */
	ready: Promise<void>;
	/** 当前生效配置（回退时使用） */
	servers: Record<string, ScopedLspServerConfig>;
	/** 配置指纹 */
	fingerprint: string;
	/** 文件监听绑定 */
	binding: WatchedFilesBinding | null;
}

/** 通用 LSP 会话编排服务 */
export class LspLanguageService {
	/** 各工作区条目 */
	private readonly entries = new Map<string, WorkspaceEntry>();
	/** 生效配置解析器 */
	private readonly serverResolver: LspLanguageServiceOptions['resolveServers'];
	/** 会话构造器 */
	private readonly createSession: LspSessionStarter;
	/** 进程级会话守护器（跨工作区关闭复用空闲会话） */
	private readonly sessionDaemon: LspSessionDaemon;
	/** 诊断缓存（推送与拉取分源合并） */
	private readonly diagnostics = new LspDiagnosticsStore();
	/** 跨轮诊断增量账本（只返回新增消息） */
	private readonly diagnosticsLedger = new LspDiagnosticsLedger();
	/** 诊断转发回调 */
	private readonly diagnosticsListeners = new Set<(serverId: string, params: PublishDiagnosticsParams) => void>();
	/** 拉取诊断协调器 */
	private readonly pulls: LspPullCoordinator;
	/** 文档空闲关闭与磁盘对账巡检间隔（毫秒，0 关闭周期巡检） */
	private readonly maintenanceIntervalMs: number | undefined;

	constructor(options: LspLanguageServiceOptions) {
		this.serverResolver = options.resolveServers;
		this.createSession = options.createSession ?? createLspSessionStarter({ onDiagnostics: (id, p) => this.ingestDiagnostics(id, p) });
		this.sessionDaemon =
			options.sessionDaemon ??
			new LspSessionDaemon({
				startSession: this.createSession,
				...(options.idleSessionTtlMs !== undefined ? { idleTtlMs: options.idleSessionTtlMs } : {}),
				...(options.keepAliveIntervalMs !== undefined
					? { keepAliveIntervalMs: options.keepAliveIntervalMs }
					: {}),
				...(options.serverIdleTimeoutMs !== undefined
					? { serverIdleTimeoutMs: options.serverIdleTimeoutMs }
					: {}),
			});
		this.pulls = new LspPullCoordinator(options.pull);
		this.maintenanceIntervalMs = options.documentMaintenanceIntervalMs;
	}

	/** 订阅诊断（供流式推送场景挂接；查询式场景可直接取 getDiagnostics） */
	onDiagnostics(listener: (serverId: string, params: PublishDiagnosticsParams) => void): () => void {
		this.diagnosticsListeners.add(listener);
		return () => this.diagnosticsListeners.delete(listener);
	}

	/** 使配置缓存失效并重启会话（保留打开文档；失败回退旧配置） */
	async invalidate(workspaceRoot?: string): Promise<void> {
		await this.reload({ workspaceRoot, force: true });
	}

	/** 热重载：配置变更时重启服务器，保留文档状态并支持失败回退 */
	async reload(options: LspReloadOptions = {}): Promise<void> {
		// info 配置变更后旧拉取结果已失效，先取消在途请求
		this.pulls.abortAll();
		const roots = options.workspaceRoot ? [options.workspaceRoot] : [...this.entries.keys()];
		for (const root of roots) {
			const entry = this.entries.get(root);
			if (!entry) {
				continue;
			}
			await entry.ready.catch(() => undefined);
			let nextServers: Record<string, ScopedLspServerConfig>;
			try {
				nextServers = await this.serverResolver(root);
			} catch {
				// info 配置解析失败时保持旧会话与旧配置不变（失败隔离）
				continue;
			}
			const fingerprint = serversFingerprint(nextServers);
			if (!options.force && fingerprint === entry.fingerprint) {
				continue;
			}
			this.unbindEntry(entry);
			const result = await entry.manager.restartServers(nextServers);
			if (result.failed.length > 0) {
				// info 新配置启动失败：回退旧配置并重建旧会话，旧配置仍可继续服务
				await entry.manager.restartServers(entry.servers);
			} else {
				entry.servers = nextServers;
				entry.fingerprint = fingerprint;
			}
			this.bindEntry(entry, root);
		}
		if ([...this.entries.values()].every((entry) => Object.keys(entry.servers).length === 0)) {
			this.diagnostics.clear();
		}
		// info 配置变更后诊断来源可能整体变化，重置增量账本以重新报告当前问题
		this.diagnosticsLedger.clear();
	}

	/** 停止全部会话（应用退出 / 关闭总开关时调用） */
	async stopAll(): Promise<void> {
		this.pulls.abortAll();
		const entries = [...this.entries.values()];
		this.entries.clear();
		this.diagnostics.clear();
		this.diagnosticsLedger.clear();
		for (const entry of entries) {
			this.unbindEntry(entry);
		}
		await Promise.all(
			entries.map(async (entry) => {
				await entry.ready.catch(() => undefined);
				await entry.manager.stopAll();
			})
		);
		// info 应用退出/总开关关闭：连同空闲保留条目一起释放，避免残留子进程
		await this.sessionDaemon.disposeAll();
	}

	/** 关闭工作区：释放文档与会话引用，空闲进程留待 TTL 回收以便快速重开 */
	async closeWorkspace(workspaceRoot: string): Promise<void> {
		const entry = this.entries.get(workspaceRoot);
		if (!entry) {
			return;
		}
		this.pulls.abortAll();
		this.entries.delete(workspaceRoot);
		this.unbindEntry(entry);
		await entry.ready.catch(() => undefined);
		await entry.manager.releaseAll();
	}
	/** 打开文档并同步到全部归属会话；无归属返回 false */
	async openDocument(workspaceRoot: string, filePath: string, text: string): Promise<boolean> {
		const manager = await this.managerFor(workspaceRoot);
		return manager.openDocument(fileUriOf(filePath), text);
	}
	/** 同步文档变更；无归属返回 false */
	async changeDocument(workspaceRoot: string, filePath: string, text: string): Promise<boolean> {
		const manager = await this.managerFor(workspaceRoot);
		return manager.changeDocument(fileUriOf(filePath), text);
	}

	/** 关闭文档；无归属返回 false。关闭后清除该文件的增量账本，重开时可重新报告 */
	async closeDocument(workspaceRoot: string, filePath: string): Promise<boolean> {
		const manager = await this.managerFor(workspaceRoot);
		const handled = await manager.closeDocument(fileUriOf(filePath));
		if (handled) {
			this.diagnosticsLedger.clear(filePath);
		}
		return handled;
	}

	/** 执行语义查询；查询前先把已打开文档与磁盘对账，避免基于陈旧副本计算位置 */
	async query(input: LspQueryInput): Promise<unknown> {
		const manager = await this.managerFor(input.workspaceRoot);
		// info 外部编辑不经本进程写入：查询前补发 didChange，服务器侧文本与磁盘一致
		await manager.reconcileDocumentFromDisk(fileUriOf(input.filePath), input.filePath);
		return executeLspQuery(manager, input);
	}

	/** 文档仍在进行的索引进度描述；工作区未初始化或会话未启动返回 undefined */
	describeDocumentProgress(workspaceRoot: string, filePath: string): string | undefined {
		const manager = this.entries.get(workspaceRoot)?.manager;
		if (!manager) {
			return undefined;
		}
		return manager.describeDocumentProgress(fileUriOf(filePath));
	}

	/** 执行服务器命令（代码操作等以 command 形式返回时使用） */
	async executeCommand(
		workspaceRoot: string,
		filePath: string,
		command: string,
		args: unknown[]
	): Promise<unknown> {
		return executeLspCommand(await this.managerFor(workspaceRoot), filePath, command, args);
	}

	/** 热重载单个服务器（rust-analyzer 原地重载/重启，clangd 等刷新配置） */
	async reloadServer(workspaceRoot: string, serverId: string): Promise<LspServerReloadOutcome | null> {
		const manager = await this.managerFor(workspaceRoot);
		return manager.reloadServer(serverId);
	}

	/** 拉取诊断并与推送缓存合并去重；未报告、未变化与失败分别回传 */
	async pullDiagnostics(
		workspaceRoot: string,
		filePath: string
	): Promise<{ diagnostics: Diagnostic[]; unreported: string[]; unchanged: string[]; failed: string[] }> {
		const manager = await this.managerFor(workspaceRoot);
		const { collection, superseded } = await this.pulls.pull(manager, workspaceRoot, filePath);
		// info 被新请求取代的旧结果不回写缓存，避免陈旧诊断覆盖新结论
		if (!superseded) {
			for (const [serverId, diagnostics] of collection.pulled) {
				this.diagnostics.ingestPull(serverId, filePath, diagnostics);
			}
		}
		const { unreported, unchanged, failed } = collection;
		// info 只把本轮新增诊断交给调用方：无变化不重复推送，同时受 50 条硬上限约束
		const fresh = this.diagnosticsLedger.reduce(filePath, this.diagnostics.get(filePath));
		return {
			diagnostics: limitDiagnosticMessages(fresh),
			unreported,
			unchanged,
			failed,
		};
	}

	/** 取某文件最近的合并诊断（无缓存返回空数组） */
	getDiagnostics(filePath: string): Diagnostic[] {
		return this.diagnostics.get(filePath);
	}

	/** 收录服务端推送的诊断（按 server 分槽合并后转发订阅者） */
	ingestDiagnostics(serverId: string, params: PublishDiagnosticsParams): void {
		let diagnostics = params.diagnostics ?? [];
		if (params.uri.startsWith('file:')) {
			try {
				diagnostics = this.diagnostics.ingestPush(serverId, fileURLToPath(params.uri), diagnostics);
			} catch {
				// info 非法 file uri 无法归属，保留原始诊断继续转发
			}
		}
		const merged = { ...params, diagnostics };
		for (const listener of this.diagnosticsListeners) {
			listener(serverId, merged);
		}
	}

	/** 取或初始化工作区条目 */
	private async managerFor(workspaceRoot: string): Promise<LspSessionManager> {
		let entry = this.entries.get(workspaceRoot);
		if (!entry) {
			entry = {
				manager: null as unknown as LspSessionManager,
				ready: Promise.resolve(),
				servers: {},
				fingerprint: '',
				binding: null,
			};
			this.entries.set(workspaceRoot, entry);
			entry.ready = this.initEntry(workspaceRoot, entry);
		}
		await entry.ready;
		return entry.manager;
	}

	/** 初始化工作区条目：解析配置、创建管理器并绑定动态能力 */
	private async initEntry(workspaceRoot: string, entry: WorkspaceEntry): Promise<void> {
		const servers = await this.serverResolver(workspaceRoot);
		entry.servers = servers;
		entry.fingerprint = serversFingerprint(servers);
		entry.manager = new LspSessionManager({
			servers,
			workspaceRoot,
			startSession: this.createSession,
			sessionDaemon: this.sessionDaemon,
			...(this.maintenanceIntervalMs !== undefined
				? { documentMaintenanceIntervalMs: this.maintenanceIntervalMs }
				: {}),
		});
		this.bindEntry(entry, workspaceRoot);
	}

	/** 绑定动态能力：watched-files 注册 → 转发器 */
	private bindEntry(entry: WorkspaceEntry, workspaceRoot: string): void {
		entry.binding = bindWatchedFiles(entry.manager, workspaceRoot);
	}

	/** 解绑动态能力并关闭文件监听 */
	private unbindEntry(entry: WorkspaceEntry): void {
		if (entry.binding) {
			unbindWatchedFiles(entry.binding);
			entry.binding = null;
		}
	}
}
