/**
 * lspProviders 单测：注册幂等、保留语言让位、RPC 异常降级。
 */
import type * as Monaco from 'monaco-editor';
import type { YunaShellAPI } from '../../../../../../../agent-chat/src/types/yunaShell';
import type { YunaFolder } from '../../../../../../../agent-chat/src/utils/workspaceFolders';
import { disposeLspProviders, ensureLspProviders } from '../lspProviders';

/** 测试工作区 folder（主根） */
const FOLDERS: YunaFolder[] = [{ rootKey: 'main', absPath: 'd:/ws', name: 'ws', exists: true } as YunaFolder];

/** provider 注册返回的假句柄 */
function fakeDisposable() {
	return { dispose: jest.fn() };
}

/** 可手动完成的延迟对象 */
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

/** 构造假 Monaco / shell 环境 */
function createHarness() {
	const languages = {
		registerCompletionItemProvider: jest.fn(() => fakeDisposable()),
		registerHoverProvider: jest.fn(() => fakeDisposable()),
		registerDefinitionProvider: jest.fn(() => fakeDisposable()),
		registerTypeDefinitionProvider: jest.fn(() => fakeDisposable()),
		registerImplementationProvider: jest.fn(() => fakeDisposable()),
		registerReferenceProvider: jest.fn(() => fakeDisposable()),
		registerRenameProvider: jest.fn(() => fakeDisposable()),
		registerCodeActionProvider: jest.fn(() => fakeDisposable()),
		registerDocumentFormattingEditProvider: jest.fn(() => fakeDisposable()),
		CompletionItemKind: { Text: 1 },
	};
	const monaco = {
		Range: class {
			/** 构造占位 */
			constructor(
				public startLineNumber: number,
				public startColumn: number,
				public endLineNumber: number,
				public endColumn: number
			) {}
		},
		Uri: { parse: (value: string) => ({ toString: () => value }) },
		editor: {
			onDidCreateModel: jest.fn(() => fakeDisposable()),
			onWillDisposeModel: jest.fn(() => fakeDisposable()),
			getModels: jest.fn(() => []),
			setModelMarkers: jest.fn(),
			registerCommand: jest.fn(),
		},
		languages,
		MarkerSeverity: { Error: 8, Warning: 4, Info: 2 },
	};
	const invoke = jest.fn(async (): Promise<unknown> => ({ ok: true }));
	const shell = { invoke } as unknown as YunaShellAPI;
	return { monaco, languages, invoke, shell };
}

/** 组装 provider 注册参数 */
function buildOptions(harness: ReturnType<typeof createHarness>) {
	return {
		shell: harness.shell,
		monaco: harness.monaco as unknown as typeof Monaco,
		getWorkspaceRoot: () => 'd:/ws',
		getFolders: () => FOLDERS,
	};
}

/** 构造假模型 */
function fakeModel(languageId: string, uri = 'file:///d%3A/ws/a.py') {
	return {
		uri: { toString: () => uri },
		getLanguageId: () => languageId,
		getValue: () => 'print(1)',
	} as unknown as Monaco.editor.ITextModel;
}

/** 取注册时传入的 provider 对象 */
function providerOf(register: jest.Mock): Record<string, unknown> {
	return register.mock.calls[0]![1] as Record<string, unknown>;
}

describe('ensureLspProviders 注册', () => {
	afterEach(() => {
		disposeLspProviders();
	});

	it('注册九个 provider 且重复调用幂等', () => {
		const harness = createHarness();
		const options = buildOptions(harness);
		ensureLspProviders(options);
		ensureLspProviders(options);
		for (const register of [
			harness.languages.registerCompletionItemProvider,
			harness.languages.registerHoverProvider,
			harness.languages.registerDefinitionProvider,
			harness.languages.registerTypeDefinitionProvider,
			harness.languages.registerImplementationProvider,
			harness.languages.registerReferenceProvider,
			harness.languages.registerRenameProvider,
			harness.languages.registerCodeActionProvider,
			harness.languages.registerDocumentFormattingEditProvider,
		]) {
			expect(register).toHaveBeenCalledTimes(1);
		}
	});

	it('dispose 释放全部 provider 句柄', () => {
		const harness = createHarness();
		const disposables: Array<{ dispose: jest.Mock }> = [];
		for (const register of Object.values(harness.languages)) {
			if (typeof register === 'function' && 'mockReturnValue' in register) {
				const disposable = fakeDisposable();
				disposables.push(disposable);
				(register as jest.Mock).mockReturnValue(disposable);
			}
		}
		ensureLspProviders(buildOptions(harness));
		disposeLspProviders();
		expect(disposables).toHaveLength(9);
		disposables.forEach((d) => expect(d.dispose).toHaveBeenCalled());
	});
});

describe('provider 让位与降级', () => {
	afterEach(() => {
		disposeLspProviders();
	});

	it('TypeScript 模型由既有通道接管，通用 provider 返回 null 且不发起 RPC', async () => {
		const harness = createHarness();
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerCompletionItemProvider);
		const provide = provider.provideCompletionItems as (m: Monaco.editor.ITextModel, p: Monaco.Position) => Promise<unknown>;
		const result = await provide(fakeModel('typescript'), { lineNumber: 1, column: 1 } as Monaco.Position);
		expect(result).toBeNull();
		expect(harness.invoke).not.toHaveBeenCalled();
	});

	it('RPC 异常时补全 provider 返回 null 且不抛出', async () => {
		const harness = createHarness();
		harness.invoke.mockRejectedValue(new Error('rpc down'));
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerCompletionItemProvider);
		const provide = provider.provideCompletionItems as (m: Monaco.editor.ITextModel, p: Monaco.Position) => Promise<unknown>;
		await expect(provide(fakeModel('python'), { lineNumber: 1, column: 1 } as Monaco.Position)).resolves.toBeNull();
		expect(harness.invoke).toHaveBeenCalledWith('workspace:lsp:generic', expect.objectContaining({ op: 'completion' }));
	});

	it('命中文件时补全项映射为 Monaco 建议（含替换区间与文档）', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({
			ok: true,
			items: [
				{
					label: 'print',
					kind: 3,
					detail: 'builtin',
					documentation: 'markdown',
					textEdit: { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 3 } },
				},
			],
		});
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerCompletionItemProvider);
		const provide = provider.provideCompletionItems as (
			m: Monaco.editor.ITextModel,
			p: Monaco.Position
		) => Promise<{ suggestions: Array<Record<string, unknown>> } | null>;
		const result = await provide(fakeModel('python'), { lineNumber: 1, column: 1 } as Monaco.Position);
		expect(result?.suggestions).toHaveLength(1);
		expect(result?.suggestions[0]).toMatchObject({
			label: 'print',
			kind: 3,
			detail: 'builtin',
			documentation: 'markdown',
			insertText: 'print',
		});
	});

	it('服务器声明结果不完整时透传 incomplete（Monaco 据此继续请求更多成员）', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({ ok: true, isIncomplete: true, items: [{ label: 'charAt(int arg0) : char' }] });
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerCompletionItemProvider);
		const provide = provider.provideCompletionItems as (
			m: Monaco.editor.ITextModel,
			p: Monaco.Position
		) => Promise<{ incomplete?: boolean; suggestions: Array<Record<string, unknown>> } | null>;
		const result = await provide(fakeModel('python'), { lineNumber: 1, column: 1 } as Monaco.Position);
		expect(result?.incomplete).toBe(true);
		expect(result?.suggestions).toHaveLength(1);
	});

	it('服务器未声明不完整时 incomplete 为 false（不触发无谓的重复请求）', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({ ok: true, items: [{ label: 'print' }] });
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerCompletionItemProvider);
		const provide = provider.provideCompletionItems as (
			m: Monaco.editor.ITextModel,
			p: Monaco.Position
		) => Promise<{ incomplete?: boolean } | null>;
		const result = await provide(fakeModel('python'), { lineNumber: 1, column: 1 } as Monaco.Position);
		expect(result?.incomplete).toBe(false);
	});

	it('重命名 provider 把跨文件编辑映射为 Monaco 工作区编辑', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({
			ok: true,
			edit: {
				files: [
					{
						uri: 'file:///d%3A/ws/a.py',
						edits: [
							{
								range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 },
								newText: 'b',
							},
						],
					},
				],
				resource: { create: [], rename: [], delete: [] },
			},
		});
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerRenameProvider);
		const provide = provider.provideRenameEdits as (
			m: Monaco.editor.ITextModel,
			p: Monaco.Position,
			newName: string
		) => Promise<{ edits: Array<{ textEdit: { text: string } }> } | null>;
		const result = await provide(fakeModel('python'), { lineNumber: 1, column: 1 } as Monaco.Position, 'b');
		expect(harness.invoke).toHaveBeenCalledWith(
			'workspace:lsp:generic',
			expect.objectContaining({ op: 'rename', newName: 'b' })
		);
		expect(result?.edits).toHaveLength(1);
		expect(result?.edits[0]?.textEdit.text).toBe('b');
	});

	it('代码操作 provider 透传 source kind 过滤', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({
			ok: true,
			actions: [
				{
					title: 'Organize Imports',
					kind: 'source.organizeImports',
					command: { title: 'Organize Imports', command: 'organize' },
				},
			],
		});
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerCodeActionProvider);
		const provide = provider.provideCodeActions as (
			m: Monaco.editor.ITextModel,
			r: Monaco.Range,
			c: Monaco.languages.CodeActionContext
		) => Promise<{ actions: Array<Record<string, unknown>> } | null>;
		const range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 } as Monaco.Range;
		const context = { markers: [], only: 'source' } as unknown as Monaco.languages.CodeActionContext;
		const result = await provide(fakeModel('python'), range, context);
		expect(harness.invoke).toHaveBeenCalledWith(
			'workspace:lsp:generic',
			expect.objectContaining({ op: 'codeAction', only: ['source'] })
		);
		expect(result?.actions[0]).toMatchObject({ title: 'Organize Imports', kind: 'source.organizeImports' });
	});

	it('同 uri + 位置补全旧响应晚到时不覆盖新结果', async () => {
		const harness = createHarness();
		const first = deferred<unknown>();
		const second = deferred<unknown>();
		harness.invoke.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerCompletionItemProvider);
		const provide = provider.provideCompletionItems as (
			m: Monaco.editor.ITextModel,
			p: Monaco.Position
		) => Promise<{ suggestions: Array<Record<string, unknown>> } | null>;
		const position = { lineNumber: 1, column: 3 } as Monaco.Position;
		const earlier = provide(fakeModel('python'), position);
		const later = provide(fakeModel('python'), position);

		second.resolve({ ok: true, items: [{ label: 'newer' }] });
		const newer = await later;
		expect(newer?.suggestions[0]?.label).toBe('newer');

		first.resolve({ ok: true, items: [{ label: 'older' }] });
		await expect(earlier).resolves.toBeNull();
	});

	it('同 uri + 位置悬停旧响应晚到时不覆盖新结果', async () => {
		const harness = createHarness();
		const first = deferred<unknown>();
		const second = deferred<unknown>();
		harness.invoke.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerHoverProvider);
		const provide = provider.provideHover as (
			m: Monaco.editor.ITextModel,
			p: Monaco.Position
		) => Promise<{ contents: Array<{ value: string }> } | null>;
		const position = { lineNumber: 2, column: 4 } as Monaco.Position;
		const earlier = provide(fakeModel('python'), position);
		const later = provide(fakeModel('python'), position);

		second.resolve({ ok: true, contents: 'newer' });
		const newer = await later;
		expect(newer?.contents[0]?.value).toBe('newer');

		first.resolve({ ok: true, contents: 'older' });
		await expect(earlier).resolves.toBeNull();
	});

	it('格式化 provider 无编辑时返回 null', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({ ok: true, edits: [] });
		ensureLspProviders(buildOptions(harness));
		const provider = providerOf(harness.languages.registerDocumentFormattingEditProvider);
		const provide = provider.provideDocumentFormattingEdits as (m: Monaco.editor.ITextModel) => Promise<unknown>;
		await expect(provide(fakeModel('python'))).resolves.toBeNull();
	});
});

describe('definition provider', () => {
	afterEach(() => {
		disposeLspProviders();
	});

	/** 取定义 provider 的查询函数 */
	function definitionProvide(harness: ReturnType<typeof createHarness>) {
		const provider = providerOf(harness.languages.registerDefinitionProvider);
		return provider.provideDefinition as unknown as (
			m: Monaco.editor.ITextModel,
			p: Monaco.Position
		) => Promise<Array<{ uri: { toString(): string }; range: { startLineNumber: number } }> | null>;
	}

	it('单定义返回单元素数组（编辑器据此直接跳转）', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({
			ok: true,
			locations: [
				{ uri: 'file:///d%3A/ws/a.py', range: { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 3 } },
			],
		});
		ensureLspProviders(buildOptions(harness));
		const result = await definitionProvide(harness)(
			fakeModel('python'),
			{ lineNumber: 1, column: 1 } as Monaco.Position
		);
		expect(result).toHaveLength(1);
		expect(result?.[0]?.range.startLineNumber).toBe(2);
	});

	it('多定义完整返回全部位置（不截断为首个）', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({
			ok: true,
			locations: [
				{ uri: 'file:///d%3A/ws/a.py', range: { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 3 } },
				{ uri: 'file:///d%3A/ws/b.py', range: { startLineNumber: 5, startColumn: 4, endLineNumber: 5, endColumn: 6 } },
			],
		});
		ensureLspProviders(buildOptions(harness));
		const result = await definitionProvide(harness)(
			fakeModel('python'),
			{ lineNumber: 1, column: 1 } as Monaco.Position
		);
		expect(result).toHaveLength(2);
		expect(harness.invoke).toHaveBeenCalledWith(
			'workspace:lsp:generic',
			expect.objectContaining({ op: 'definition' })
		);
	});

	it('空结果返回 null', async () => {
		const harness = createHarness();
		harness.invoke.mockResolvedValue({ ok: true, locations: [] });
		ensureLspProviders(buildOptions(harness));
		await expect(
			definitionProvide(harness)(fakeModel('python'), { lineNumber: 1, column: 1 } as Monaco.Position)
		).resolves.toBeNull();
	});

	it('同一位置旧定义响应晚到时不覆盖新结果（取消无副作用）', async () => {
		const harness = createHarness();
		const first = deferred<unknown>();
		const second = deferred<unknown>();
		harness.invoke.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
		ensureLspProviders(buildOptions(harness));
		const provide = definitionProvide(harness);
		const position = { lineNumber: 1, column: 3 } as Monaco.Position;
		const earlier = provide(fakeModel('python'), position);
		const later = provide(fakeModel('python'), position);

		second.resolve({
			ok: true,
			locations: [
				{ uri: 'file:///d%3A/ws/new.py', range: { startLineNumber: 7, startColumn: 1, endLineNumber: 7, endColumn: 2 } },
			],
		});
		const newer = await later;
		expect(newer).toHaveLength(1);
		expect(newer?.[0]?.range.startLineNumber).toBe(7);

		first.resolve({
			ok: true,
			locations: [
				{ uri: 'file:///d%3A/ws/old.py', range: { startLineNumber: 3, startColumn: 1, endLineNumber: 3, endColumn: 2 } },
			],
		});
		await expect(earlier).resolves.toBeNull();
	});
});
