/**
 * 进程外宿主测试：断言 initData 的扩展清单按本宿主运行位置过滤（消费者视角）。
 *
 * 背景：宿主类型选择器（桌面语义）把 web 类内置扩展（tsserver 语言特性等）分派给
 * 浏览器（Worker）宿主；若 Node 宿主的 initData 灌入全量注册表，本宿主会抢答其激活事件，
 * 浏览器 bundle 在 Node 环境激活即失败（tsserver 启动报错）。
 */
import { filterExtensionsForHost } from '../../../../../../agent-chat/src/extensions/extNodeProcessHost';
import type { IExtensionDescription } from '@codingame/monaco-vscode-api/vscode/vs/platform/extensions/common/extensions';

// info 官方包为 ESM 形态，jest 无法直接加载；本文件只测纯函数，故按既有约定在边界 mock 全部官方依赖
jest.mock('@codingame/monaco-vscode-api', () => ({ getService: async () => ({}) }));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/buffer', () => ({
	VSBuffer: { fromString: () => ({}), wrap: () => ({}) },
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/event', () => ({
	Emitter: class {},
	Event: { None: undefined },
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/platform', () => ({
	isWeb: false,
	Language: { isDefaultVariant: () => true, value: () => 'en' },
	language: 'en',
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/resources', () => ({ joinPath: () => ({}) }));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({ URI: { file: () => ({}) } }));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/label/common/label.service', () => ({
	ILabelService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/log/common/log.service', () => ({
	ILogService: {},
	ILoggerService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/product/common/productService.service', () => ({
	IProductService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/telemetry/common/telemetry.service', () => ({
	ITelemetryService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/telemetry/common/telemetryUtils', () => ({
	isLoggingOnly: () => false,
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/userDataProfile/common/userDataProfile.service', () => ({
	IUserDataProfilesService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/workspace/common/workspace', () => ({
	WorkbenchState: { EMPTY: 0 },
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/workspace/common/workspace.service', () => ({
	IWorkspaceContextService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/environment/browser/environmentService.service', () => ({
	IBrowserWorkbenchEnvironmentService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/log/common/defaultLogLevels.service', () => ({
	IDefaultLogLevelsService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensionHostProtocol', () => ({
	isMessageOfType: () => false,
	MessageType: { Ready: 1, Initialized: 2 },
	UIKind: { Web: 1, Desktop: 2 },
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensions.service', () => ({
	IExtensionService: {},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensions', () => ({
	ExtensionHostExtensions: class {},
	ExtensionHostStartup: { EagerAutoStart: 1, LazyAutoStart: 3 },
}));
jest.mock('@codingame/monaco-vscode-extensions-service-override', () => ({
	setLocalExtensionHost: () => undefined,
}));

/** 构造最小扩展描述（类型取官方 IExtensionDescription；过滤只依赖对象引用传递，不读取内部字段） */
function desc(value: string): IExtensionDescription {
	return { identifier: { value } } as unknown as IExtensionDescription;
}

describe('filterExtensionsForHost（initData 的扩展子集筛选）', () => {
	it('追踪器可用时只保留运行位置匹配本宿主的扩展', () => {
		const local = desc('demo.local');
		const worker = desc('vscode.typescript-language-features');
		const tracker = {
			filterByRunningLocation: (extensions: readonly IExtensionDescription[], runningLocation: unknown) => {
				expect(runningLocation).toBe('local-process-location');
				// info 消费者视角：官方实现按位置过滤，此处以固定子集建模该契约
				return extensions.filter((e) => e.identifier.value !== 'vscode.typescript-language-features');
			},
		};

		const result = filterExtensionsForHost([local, worker], 'local-process-location', tracker);

		expect(result).toEqual([local]);
		expect(result).not.toContain(worker);
	});

	it('追踪器缺失时退回全量（保持旧行为，宿主仍可用）', () => {
		const extensions = [desc('demo.local'), desc('demo.other')];

		expect(filterExtensionsForHost(extensions, 'local-process-location', null)).toBe(extensions);
		expect(filterExtensionsForHost(extensions, 'local-process-location', undefined)).toBe(extensions);
	});

	it('追踪器缺少过滤方法时退回全量（鸭子判定，防半成品实例）', () => {
		const extensions = [desc('demo.local')];
		const brokenTracker = {} as never;

		expect(filterExtensionsForHost(extensions, 'local-process-location', brokenTracker)).toBe(extensions);
	});

	it('过滤结果为空集时如实返回空集（本宿主不携带任何扩展是合法状态）', () => {
		const tracker = {
			filterByRunningLocation: () => [],
		};

		expect(filterExtensionsForHost([desc('demo.local')], 'local-process-location', tracker)).toEqual([]);
	});
});
