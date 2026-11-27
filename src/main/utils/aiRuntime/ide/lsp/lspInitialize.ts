/**
 * lspInitialize — initialize 握手参数构造。
 *
 * 客户端能力只声明本 IDE 真正实现的能力，未实现的能力一律不声明，
 * 由语言服务器按协议降级到自身默认行为，避免服务端发来无法处理的请求。
 */
import { pathToFileURL } from 'node:url';
import type { ClientCapabilities, InitializeParams } from 'vscode-languageserver-protocol';

/** 客户端信息（用于服务端日志与兼容分支判断） */
export const LSP_CLIENT_NAME = 'yuna-ide';

/** 已实现的客户端能力声明 */
export const LSP_CLIENT_CAPABILITIES: ClientCapabilities = {
	workspace: {
		// info 已实现 workspace/configuration，按服务器 section 回真实设置
		configuration: true,
		// info 已应答 workspace/workspaceFolders，按真实实现声明单根工作区支持
		workspaceFolders: true,
		// info 已实现 workspace/applyEdit：服务器发起的编辑直接落盘
		applyEdit: true,
		workspaceEdit: {
			documentChanges: true,
			resourceOperations: ['create', 'rename', 'delete'],
			failureHandling: 'abort',
		},
		// info 已实现客户端代管 watcher：服务器可动态注册 workspace/didChangeWatchedFiles
		didChangeWatchedFiles: { dynamicRegistration: true },
	},
	window: {
		// info 未呈现进度条：不声明工作进度能力，仅保留 create 请求的防御性应答
		workDoneProgress: false,
	},
	textDocument: {
		synchronization: {
			dynamicRegistration: false,
			willSave: false,
			willSaveWaitUntil: false,
			didSave: false,
		},
		publishDiagnostics: {
			relatedInformation: true,
			versionSupport: false,
		},
		// info 支持拉取诊断（textDocument/diagnostic）；服务器按 diagnosticProvider 决定是否应答
		diagnostic: {
			dynamicRegistration: false,
			relatedDocumentSupport: false,
		},
		completion: {
			dynamicRegistration: false,
			contextSupport: false,
			completionItem: {
				snippetSupport: false,
				documentationFormat: ['markdown', 'plaintext'],
				resolveSupport: { properties: ['documentation', 'detail'] },
			},
		},
		hover: {
			dynamicRegistration: false,
			contentFormat: ['markdown', 'plaintext'],
		},
		definition: {
			dynamicRegistration: false,
			linkSupport: true,
		},
		references: { dynamicRegistration: false },
		// info 已实现 textDocument/rename：声明准备阶段支持，服务器可先返回占位符再计算编辑
		rename: {
			dynamicRegistration: false,
			prepareSupport: true,
		},
		// info 已实现 textDocument/codeAction：声明字面量种类与编辑解析能力
		codeAction: {
			dynamicRegistration: false,
			isPreferredSupport: true,
			disabledSupport: true,
			dataSupport: true,
			codeActionLiteralSupport: {
				codeActionKind: {
					valueSet: [
						'quickfix',
						'refactor',
						'refactor.extract',
						'refactor.inline',
						'refactor.rewrite',
						'source',
						'source.organizeImports',
						'source.fixAll',
					],
				},
			},
			resolveSupport: { properties: ['edit'] },
		},
		formatting: { dynamicRegistration: false },
	},
};

/** initialize 参数构造入参 */
export interface LspInitializeOptions {
	/** 工作区根（空串表示无工作区，二者 rootUri / rootPath 均为 null） */
	workspaceRoot: string;
	/** 客户端进程 id（缺省取当前主进程 pid；服务器据此在客户端退出后自行退出） */
	processId?: number;
	/** 服务器专用初始化选项（如 TypeScript 的 tsserver fallbackPath） */
	initializationOptions?: unknown;
}

/** 构造 initialize 请求参数（纯函数，便于单测） */
export function buildInitializeParams(options: LspInitializeOptions): InitializeParams {
	const root = options.workspaceRoot.trim();
	return {
		processId: options.processId ?? process.pid,
		clientInfo: { name: LSP_CLIENT_NAME },
		rootPath: root || null,
		rootUri: root ? pathToFileURL(root).toString() : null,
		capabilities: LSP_CLIENT_CAPABILITIES,
		...(options.initializationOptions !== undefined
			? { initializationOptions: options.initializationOptions }
			: {}),
	};
}
