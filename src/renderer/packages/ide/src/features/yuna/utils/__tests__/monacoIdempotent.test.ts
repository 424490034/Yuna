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
});
