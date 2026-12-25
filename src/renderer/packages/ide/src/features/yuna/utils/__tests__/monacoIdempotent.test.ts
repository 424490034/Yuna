/** loader.config 的调用记录 */
const mockLoaderConfig = jest.fn();

/** Monaco 编辑器 API 的模拟实现 */
const mockMonaco = {
	editor: {
		defineTheme: jest.fn(),
		setTheme: jest.fn(),
	},
	languages: {},
};

/** 服务图守卫闸门（默认保持 pending，测试按需放行） */
let guardReady: Promise<boolean> | null = null;
/** 放行服务图守卫的 resolve 句柄 */
let resolveGuardReady: ((ready: boolean) => void) | null = null;
/** 服务图守卫调用计数替身 */
const mockEnsureMonacoServiceGraphReady = jest.fn(() => {
	if (!guardReady) {
		guardReady = new Promise<boolean>((resolve) => {
			resolveGuardReady = resolve;
		});
	}
	return guardReady;
});

jest.mock('../../extensions/monacoServiceGraphReady', () => ({
	ensureMonacoServiceGraphReady: () => mockEnsureMonacoServiceGraphReady(),
}));

/** 全局守卫键类型 */
type MonacoGlobals = typeof globalThis & {
	__yunaMonacoLoaderConfigured?: boolean;
	__yunaMonacoEnvironmentInstalled?: boolean;
	MonacoEnvironment?: unknown;
};

/** 清空 Monaco 相关全局状态 */
function resetMonacoGlobals(): void {
	const globals = globalThis as MonacoGlobals;
	delete globals.__yunaMonacoLoaderConfigured;
	delete globals.__yunaMonacoEnvironmentInstalled;
	delete globals.MonacoEnvironment;
}

/** 在隔离模块注册表中加载一次 monacoSetup */
function loadMonacoSetup(): void {
	jest.isolateModules(() => {
		jest.requireActual('../../../../../../agent-chat/src/utils/monacoSetup');
	});
}

beforeEach(() => {
	mockLoaderConfig.mockClear();
	mockEnsureMonacoServiceGraphReady.mockClear();
	mockMonaco.editor.defineTheme.mockClear();
	mockMonaco.editor.setTheme.mockClear();
	guardReady = null;
	resolveGuardReady = null;
	resetMonacoGlobals();
});

jest.mock('@monaco-editor/react', () => ({
	loader: { config: mockLoaderConfig },
}));

jest.mock('monaco-editor', () => mockMonaco, { virtual: true });

jest.mock('monaco-editor/esm/vs/basic-languages/monaco.contribution', () => ({}), {
	virtual: true,
});

jest.mock('../../../../../../agent-chat/src/utils/editorThemeData', () => ({
	buildVoidThemeData: jest.fn(() => ({})),
	resolveEditorThemeForAppearance: jest.fn(() => null),
}));

jest.mock(
	'@codingame/monaco-vscode-editor-api/esm/vs/editor/editor.worker?worker',
	() => jest.fn(),
	{ virtual: true }
);

jest.mock(
	'monaco-editor/esm/vs/language/json/json.worker?worker',
	() => jest.fn(),
	{ virtual: true }
);

jest.mock(
	'monaco-editor/esm/vs/language/typescript/ts.worker?worker',
	() => jest.fn(),
	{ virtual: true }
);

jest.mock(
	'@codingame/monaco-vscode-textmate-service-override/worker?worker',
	() => jest.fn(),
	{ virtual: true }
);

jest.mock(
	'@codingame/monaco-vscode-api/workers/extensionHost.worker?worker&url',
	() => 'extension-host-worker.js',
	{ virtual: true }
);

describe('monaco 全局注册幂等', () => {
	it('重复加载 monacoSetup 只配置一次 loader', () => {
		loadMonacoSetup();
		loadMonacoSetup();
		expect(mockLoaderConfig).toHaveBeenCalledTimes(1);
		expect((globalThis as MonacoGlobals).__yunaMonacoLoaderConfigured).toBe(true);
	});

	it('已配置标记存在时不再调用 loader.config', () => {
		(globalThis as MonacoGlobals).__yunaMonacoLoaderConfigured = true;
		loadMonacoSetup();
		expect(mockLoaderConfig).not.toHaveBeenCalled();
	});

	it('重复安装 MonacoEnvironment 不重复创建', () => {
		const envModule = jest.requireActual<typeof import('../../../../../../agent-chat/src/utils/monacoEnvironment')>(
			'../../../../../../agent-chat/src/utils/monacoEnvironment'
		);
		resetMonacoGlobals();
		envModule.installMonacoEnvironment();
		const first = (globalThis as MonacoGlobals).MonacoEnvironment;
		envModule.installMonacoEnvironment();
		expect(first).toBeDefined();
		expect((globalThis as MonacoGlobals).MonacoEnvironment).toBe(first);
		expect((globalThis as MonacoGlobals).__yunaMonacoEnvironmentInstalled).toBe(true);
	});

	it('已安装标记存在时跳过 MonacoEnvironment 安装', () => {
		resetMonacoGlobals();
		(globalThis as MonacoGlobals).__yunaMonacoEnvironmentInstalled = true;
		const envModule = jest.requireActual<typeof import('../../../../../../agent-chat/src/utils/monacoEnvironment')>(
			'../../../../../../agent-chat/src/utils/monacoEnvironment'
		);
		envModule.installMonacoEnvironment();
		expect((globalThis as MonacoGlobals).MonacoEnvironment).toBeUndefined();
	});

	it('服务图就绪前不调用 Monaco 服务 API，放行后才登记运行时与主题', async () => {
		/** 隔离模块注册表中的运行时访问器（验证 monacoSetup 的登记时机） */
		const isolated = { runtime: null as { getMonacoRuntime: () => unknown } | null };
		jest.isolateModules(() => {
			jest.requireActual('../../../../../../agent-chat/src/utils/monacoSetup');
			isolated.runtime = jest.requireActual('../../../../../../agent-chat/src/utils/monacoRuntime');
		});
		// info 守卫返回 pending 时，只允许完成 loader.config，不得触达 Monaco 服务
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(mockEnsureMonacoServiceGraphReady).toHaveBeenCalledTimes(1);
		expect(mockMonaco.editor.defineTheme).not.toHaveBeenCalled();
		expect(mockMonaco.editor.setTheme).not.toHaveBeenCalled();
		expect(isolated.runtime?.getMonacoRuntime()).toBeNull();
		resolveGuardReady?.(true);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(mockMonaco.editor.defineTheme).toHaveBeenCalledWith('void-dark', {});
		expect(mockMonaco.editor.defineTheme).toHaveBeenCalledWith('void-light', {});
		expect(mockMonaco.editor.setTheme).toHaveBeenCalled();
		expect(isolated.runtime?.getMonacoRuntime()).not.toBeNull();
		expect(
			(isolated.runtime?.getMonacoRuntime() as { editor?: unknown } | null)?.editor,
		).toBe(mockMonaco.editor);
	});
});
