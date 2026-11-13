/**
 * lspLanguageService — 通用 LSP 会话的进程级编排。
 *
 * 按工作区根隔离会话（多窗口互不串流）；配置来源由外部注入（插件四层合并 + 已安装并启用的下载型 server）。
 * 文档同步与查询均按文件扩展名路由到对应语言的服务器；无归属时返回 null，由调用方静默降级为纯语法高亮。
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
	CodeActionRequest,
	CompletionRequest,
	DefinitionRequest,
	DocumentFormattingRequest,
	DocumentSymbolRequest,
	ExecuteCommandRequest,
	HoverRequest,
	ImplementationRequest,
	ReferencesRequest,
	RenameRequest,
	TypeDefinitionRequest,
} from 'vscode-languageserver-protocol';
import type { Diagnostic, PublishDiagnosticsParams } from 'vscode-languageserver-protocol';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { requestCodeActions } from './lspCodeActions';
import { resolveFormattingOptions } from './lspFormatOptions';
import { LspSessionManager } from './lspSessionManager';
import type { LspSessionStarter } from './lspSessionManager';
import { createLspSessionStarter } from './lspSessionStarter';

/** 支持的语义查询类型 */
export type LspQueryKind =
	| 'completion'
	| 'hover'
	| 'definition'
	| 'typeDefinition'
	| 'implementation'
	| 'references'
	| 'rename'
	| 'codeAction'
	| 'formatting'
	| 'documentSymbol';

/** 语义查询入参（line / character 均为 1 起始，与编辑器口径一致） */
export interface LspQueryInput {
	/** 工作区根绝对路径 */
	workspaceRoot: string;
	/** 目标文件绝对路径 */
	filePath: string;
	/** 查询类型 */
	kind: LspQueryKind;
	/** 行号（1 起始） */
	line: number;
	/** 列号（1 起始） */
	character: number;
	/** 新名称（rename 使用） */
	newName?: string;
	/** 选中区间结束行（1 起始；codeAction 使用） */
	endLine?: number;
	/** 选中区间结束列（1 起始；codeAction 使用） */
	endCharacter?: number;
	/** 代码操作 kind 过滤（如 source / source.organizeImports） */
	only?: string[];
	/** 文档全文（格式化缩进探测使用） */
	content?: string;
}

/** 服务构造参数 */
export interface LspLanguageServiceOptions {
	/** 解析某工作区生效的 server 配置（异步，可含磁盘读取） */
	resolveServers: (workspaceRoot: string) => Promise<Record<string, ScopedLspServerConfig>>;
	/** 会话构造器（缺省走真实 JSON-RPC 客户端；单测注入替身） */
	createSession?: LspSessionStarter;
}

/** 单工作区条目 */
interface WorkspaceEntry {
	/** 会话管理器（init 完成后可用） */
	manager: LspSessionManager;
	/** 初始化完成信号 */
	ready: Promise<void>;
}

/** 规范化诊断缓存键（绝对路径 → 小写正斜杠形态，抹平盘符与分隔符差异） */
function normalizeKey(filePath: string): string {
	return path.resolve(filePath).replace(/\\/g, '/').toLowerCase();
}

/** 文档 uri 换算（file 协议；非 file 协议返回空串） */
export function fileUriOf(absPath: string): string {
	return pathToFileURL(path.resolve(absPath)).toString();
}

/** 通用 LSP 会话编排服务 */
export class LspLanguageService {
	/** 各工作区条目 */
	private readonly entries = new Map<string, WorkspaceEntry>();
	/** 生效配置（初始化时快照，供请求期路由） */
	private readonly serverResolver: LspLanguageServiceOptions['resolveServers'];
	/** 会话构造器 */
	private readonly createSession: LspSessionStarter;
	/** 诊断缓存（文件规范化路径 → 诊断数组） */
	private readonly diagnostics = new Map<string, Diagnostic[]>();
	/** 转向诊断的既有回调（保留扩展点，当前查询式取用） */
	private readonly diagnosticsListeners = new Set<(serverId: string, params: PublishDiagnosticsParams) => void>();

	constructor(options: LspLanguageServiceOptions) {
		this.serverResolver = options.resolveServers;
		this.createSession = options.createSession ?? createLspSessionStarter({ onDiagnostics: (id, p) => this.ingestDiagnostics(id, p) });
	}

	/** 订阅诊断（供流式推送场景挂接；查询式场景可直接取 getDiagnostics） */
	onDiagnostics(listener: (serverId: string, params: PublishDiagnosticsParams) => void): () => void {
		this.diagnosticsListeners.add(listener);
		return () => this.diagnosticsListeners.delete(listener);
	}

	/** 使配置缓存失效（插件/设置/下载状态变更后调用）；指定根则仅失效该根 */
	async invalidate(workspaceRoot?: string): Promise<void> {
		const roots = workspaceRoot ? [workspaceRoot] : [...this.entries.keys()];
		for (const root of roots) {
			const entry = this.entries.get(root);
			this.entries.delete(root);
			if (entry) {
				await entry.ready.catch(() => undefined);
				await entry.manager.stopAll();
			}
		}
		if (!workspaceRoot) {
			this.diagnostics.clear();
		}
	}

	/** 停止全部会话（应用退出 / 关闭总开关时调用） */
	async stopAll(): Promise<void> {
		const entries = [...this.entries.values()];
		this.entries.clear();
		this.diagnostics.clear();
		await Promise.all(
			entries.map(async (entry) => {
				await entry.ready.catch(() => undefined);
				await entry.manager.stopAll();
			})
		);
	}

	/** 打开文档并同步到所属会话；无归属返回 false */
	async openDocument(workspaceRoot: string, filePath: string, text: string): Promise<boolean> {
		const manager = await this.managerFor(workspaceRoot);
		return manager.openDocument(fileUriOf(filePath), text);
	}

	/** 同步文档内容变更；无归属返回 false */
	async changeDocument(workspaceRoot: string, filePath: string, text: string): Promise<boolean> {
		const manager = await this.managerFor(workspaceRoot);
		return manager.changeDocument(fileUriOf(filePath), text);
	}

	/** 关闭文档；无归属返回 false */
	async closeDocument(workspaceRoot: string, filePath: string): Promise<boolean> {
		const manager = await this.managerFor(workspaceRoot);
		return manager.closeDocument(fileUriOf(filePath));
	}

	/** 执行语义查询；无归属 server 或会话不可用时返回 null */
	async query(input: LspQueryInput): Promise<unknown> {
		const manager = await this.managerFor(input.workspaceRoot);
		const uri = fileUriOf(input.filePath);
		const position = { line: Math.max(0, input.line - 1), character: Math.max(0, input.character - 1) };
		const params = { textDocument: { uri }, position };
		switch (input.kind) {
			case 'completion':
				return manager.requestForDocument(uri, CompletionRequest.type, params);
			case 'hover':
				return manager.requestForDocument(uri, HoverRequest.type, params);
			case 'definition':
				return manager.requestForDocument(uri, DefinitionRequest.type, params);
			case 'typeDefinition':
				return manager.requestForDocument(uri, TypeDefinitionRequest.type, params);
			case 'implementation':
				return manager.requestForDocument(uri, ImplementationRequest.type, params);
			case 'references':
				return manager.requestForDocument(uri, ReferencesRequest.type, {
					...params,
					context: { includeDeclaration: true },
				});
			case 'rename':
				// info 重命名：交给服务器产出跨文件 WorkspaceEdit，落盘由编辑器侧应用
				return manager.requestForDocument(uri, RenameRequest.type, {
					...params,
					newName: input.newName ?? '',
				});
			case 'codeAction':
				// info 代码操作：默认补取 source 类（整理导入等），显式 kind 时按其过滤
				return requestCodeActions(
					(params) => manager.requestForDocument(uri, CodeActionRequest.type, params),
					{
						uri,
						range: {
							start: position,
							end: {
								line: Math.max(0, (input.endLine ?? input.line) - 1),
								character: Math.max(0, (input.endCharacter ?? input.character) - 1),
							},
						},
						...(input.only ? { only: input.only } : {}),
					}
				);
			case 'formatting':
				// info 缩进参数按 .editorconfig 与文件既有缩进推导，未命中时回落两空格
				return manager.requestForDocument(uri, DocumentFormattingRequest.type, {
					textDocument: { uri },
					options: await resolveFormattingOptions(input.filePath, input.content),
				});
			case 'documentSymbol':
				// info 文件内符号树（面包屑符号段数据源；无需光标位置）
				return manager.requestForDocument(uri, DocumentSymbolRequest.type, {
					textDocument: { uri },
				});
			default:
				return null;
		}
	}

	/** 执行服务器命令（代码操作等以 command 形式返回时使用） */
	async executeCommand(
		workspaceRoot: string,
		filePath: string,
		command: string,
		args: unknown[]
	): Promise<unknown> {
		const manager = await this.managerFor(workspaceRoot);
		return manager.requestForDocument(fileUriOf(filePath), ExecuteCommandRequest.type, {
			command,
			arguments: args,
		});
	}

	/** 取某文件最近的诊断（无缓存返回空数组） */
	getDiagnostics(filePath: string): Diagnostic[] {
		return this.diagnostics.get(normalizeKey(filePath)) ?? [];
	}

	/** 收录服务端推送的诊断（连接层回调入口；按 uri 归属缓存并转发订阅者） */
	ingestDiagnostics(serverId: string, params: PublishDiagnosticsParams): void {
		if (params.uri.startsWith('file:')) {
			try {
				this.diagnostics.set(normalizeKey(fileURLToPath(params.uri)), params.diagnostics ?? []);
			} catch {
				// info 非法 file uri 无法归属，丢弃缓存但继续转发
			}
		}
		for (const listener of this.diagnosticsListeners) {
			listener(serverId, params);
		}
	}

	/** 取或初始化工作区条目 */
	private async managerFor(workspaceRoot: string): Promise<LspSessionManager> {
		let entry = this.entries.get(workspaceRoot);
		if (!entry) {
			entry = { manager: null as unknown as LspSessionManager, ready: Promise.resolve() };
			this.entries.set(workspaceRoot, entry);
			entry.ready = this.initEntry(workspaceRoot, entry);
		}
		await entry.ready;
		return entry.manager;
	}

	/** 初始化工作区条目：解析配置并创建会话管理器 */
	private async initEntry(workspaceRoot: string, entry: WorkspaceEntry): Promise<void> {
		const servers = await this.serverResolver(workspaceRoot);
		entry.manager = new LspSessionManager({
			servers,
			workspaceRoot,
			startSession: this.createSession,
		});
	}

}
