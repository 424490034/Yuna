import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildInitializeParams, LSP_CLIENT_CAPABILITIES } from './lspInitialize';

describe('buildInitializeParams', () => {
	it('有工作区时 rootPath 为原路径、rootUri 为 file 协议地址', () => {
		const root = path.resolve('/proj/demo');
		const params = buildInitializeParams({ workspaceRoot: root });
		expect(params.rootPath).toBe(root);
		expect(params.rootUri).toBe(pathToFileURL(root).toString());
		expect(params.rootUri?.startsWith('file://')).toBe(true);
	});

	it('无工作区（空串或空白）时 rootPath 与 rootUri 均为 null，且不下发 workspaceFolders', () => {
		for (const root of ['', '   ']) {
			const params = buildInitializeParams({ workspaceRoot: root });
			expect(params.rootPath).toBeNull();
			expect(params.rootUri).toBeNull();
			expect(params.workspaceFolders).toBeUndefined();
		}
	});

	it('processId 缺省取当前进程，可显式覆盖', () => {
		expect(buildInitializeParams({ workspaceRoot: '' }).processId).toBe(process.pid);
		expect(buildInitializeParams({ workspaceRoot: '', processId: 4321 }).processId).toBe(4321);
	});

	it('clientInfo 携带客户端标识，便于服务端兼容分支', () => {
		expect(buildInitializeParams({ workspaceRoot: '' }).clientInfo?.name).toBe('yuna-ide');
	});
});

describe('LSP_CLIENT_CAPABILITIES', () => {
	it('声明本 IDE 已实现的核心编辑能力', () => {
		const textDocument = LSP_CLIENT_CAPABILITIES.textDocument;
		expect(textDocument?.hover?.contentFormat).toEqual(['markdown', 'plaintext']);
		expect(textDocument?.definition?.linkSupport).toBe(true);
		expect(textDocument?.completion?.completionItem?.documentationFormat).toEqual(['markdown', 'plaintext']);
		expect(textDocument?.references?.dynamicRegistration).toBe(false);
		expect(textDocument?.formatting?.dynamicRegistration).toBe(false);
	});

	it('声明已实现的工作区配置与应用编辑能力', () => {
		expect(LSP_CLIENT_CAPABILITIES.workspace?.configuration).toBe(true);
		expect(LSP_CLIENT_CAPABILITIES.workspace?.applyEdit).toBe(true);
		expect(LSP_CLIENT_CAPABILITIES.workspace?.workspaceEdit).toEqual({
			documentChanges: true,
			resourceOperations: ['create', 'rename', 'delete'],
			failureHandling: 'abort',
		});
		// info 已应答 workspace/workspaceFolders，按真实实现声明该能力
		expect(LSP_CLIENT_CAPABILITIES.workspace?.workspaceFolders).toBe(true);
		// info 已实现客户端代管 watcher，允许服务器动态注册文件监听
		expect(LSP_CLIENT_CAPABILITIES.workspace?.didChangeWatchedFiles).toEqual({ dynamicRegistration: true });
	});

	it('声明重命名与代码操作能力', () => {
		const textDocument = LSP_CLIENT_CAPABILITIES.textDocument;
		expect(textDocument?.rename).toEqual({ dynamicRegistration: false, prepareSupport: true });
		expect(textDocument?.codeAction?.codeActionLiteralSupport?.codeActionKind?.valueSet).toEqual(
			expect.arrayContaining(['quickfix', 'refactor', 'source', 'source.organizeImports', 'source.fixAll'])
		);
		// info 已实现 applyEdit，服务器可在 codeAction 解析阶段下发编辑
		expect(textDocument?.codeAction?.resolveSupport?.properties).toEqual(['edit']);
	});

	it('声明拉取诊断能力', () => {
		expect(LSP_CLIENT_CAPABILITIES.textDocument?.diagnostic).toEqual({
			dynamicRegistration: false,
			relatedDocumentSupport: false,
		});
	});

	it('未呈现进度条时不声明工作进度能力', () => {
		expect(LSP_CLIENT_CAPABILITIES.window?.workDoneProgress).toBe(false);
	});
});
