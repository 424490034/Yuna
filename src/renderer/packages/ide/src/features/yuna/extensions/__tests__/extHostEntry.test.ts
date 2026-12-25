/**
 * 引导逻辑测试：@codingame 宿主包以 mock 替代（其 ESM 形态无法在 jest 中直接加载），
 * 断言的是引导编排本身——幂等、禁用过滤、单扩展失败隔离、入口点登记与注册调用。
 */
import {
	bootstrapExtHost,
	ensureExtHostInitialized,
	isExtHostInitializeSettled,
	isExtHostInitializeSuccessful,
	listRegisteredExtensions,
	resetExtHostStateForTest,
	setNodeProcessHostForTest,
	unregisterExtensionFromHost,
	withBrowserEntryPoint,
} from '../../../../../../agent-chat/src/extensions/extHostEntry';
import type { ExtHostBootstrapDeps } from '../../../../../../agent-chat/src/extensions/extHostEntry';
import { resetHostKindPickerPatchForTest } from '../../../../../../agent-chat/src/extensions/extHostKindPicker';

/** initialize 调用记录 */
const initializeCalls: unknown[] = [];
/** registerExtension 调用记录 */
const registerExtensionCalls: Array<{ manifest: unknown; kind: unknown }> = [];
/** registerFileUrl 调用记录 */
const registerFileUrlCalls: Array<{ inner: string; url: string }> = [];
/** 文件登记句柄的释放记录 */
const fileDisposeCalls: string[] = [];
/** 扩展文件地址构造调用记录（断言懒加载：注册阶段只造地址、不读内容） */
const createFileUrlCalls: Array<{ id: string; relative: string }> = [];
/** 官方扩展服务增量登记调用记录（Node 进程宿主路径） */
const deltaExtensionCalls: Array<{ added: unknown[]; removed: unknown[] }> = [];
/** 路径信息查询调用记录（断言注册阶段不触碰文件系统：注册成本与扩展体积无关） */
const statPathCalls: Array<{ id: string; relative: string }> = [];
/**
 * 模拟文件服务的已登记路径集合。
 * 生产侧（`monaco-vscode-files-service-override` 的扩展文件登记）对同一路径重复登记会抛
 * `file '...' already exists`，此处按同一契约建模，使「注销是否真的释放了登记」可被断言。
 */
const registeredFilePaths = new Set<string>();
/** registerExtension 的 dispose 调用次数 */
let apiDisposeCount = 0;
/** 让第 N 次（1 基）registerFileUrl 抛错，-1 表示不抛 */
let registerFileUrlFailAt = -1;
/** 初始化闸门（为空时立即完成；用于模拟 initialize 长时间未收敛） */
let mockInitializeGate: Promise<void> | null = null;

jest.mock('@codingame/monaco-vscode-api', () => ({
	initialize: async (options: unknown) => {
		initializeCalls.push(options);
		if (mockInitializeGate) {
			await mockInitializeGate;
		}
	},
	// info 激活改走官方扩展服务的「激活事件」通道（Worker 宿主无按 id 取 API 的能力）；
	// info Node 进程宿主另经 deltaExtensions 增量登记扩展，此处一并记录以断言该路径
	getService: async () => ({
		activateByEvent: async () => undefined,
		deltaExtensions: async (added: unknown[], removed: unknown[]) => {
			deltaExtensionCalls.push({ added, removed });
		},
	}),
	IExtensionService: { toString: () => 'IExtensionService' },
	// info 诊断桥装配面（与 extDiagnosticsBridge 生产链路同口径）：按「官方面缺失」口径打桩，
	// info 引导流程的桥装配走降级分支，不影响引导编排本身的断言
	registerSingleton: undefined,
	InstantiationType: undefined,
	IUriIdentityService: undefined,
	UriIdentityService: undefined,
}));

// info Node 进程宿主经真实磁盘路径登记扩展，依赖官方 URI 与扩展类型枚举（ESM），此处按最小形态 mock
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({
	URI: {
		file: (fsPath: string) => ({ scheme: 'file', fsPath, toString: () => `file://${fsPath}` }),
		parse: (v: string) => ({ scheme: v.split(':')[0], toString: () => v }),
	},
}));
// info 文档保存桥/落盘桥依赖官方事件工具与生命周期类型（ESM 原文 jest 解析不了），按契约打桩
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/event', () => ({
	Emitter: class {
		/** 事件槽位（订阅记录） */
		private handlers: Array<(e: unknown) => void> = [];
		/** 可订阅事件面 */
		event = (handler: (e: unknown) => void) => {
			this.handlers.push(handler);
			return () => undefined;
		};
		/** 触发全部订阅 */
		fire(e: unknown): void {
			this.handlers.forEach((h) => h(e));
		}
	},
	Event: { forward: (e: unknown) => e },
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/lifecycle', () => ({}));
// info 落盘桥依赖官方批量编辑类型（ESM 原文 jest 解析不了），按契约打桩（类引用透传构造即可）
jest.mock('@codingame/monaco-vscode-api/vscode/vs/editor/browser/services/bulkEditService', () => ({
	ResourceFileEdit: class {
		/** 构造透传（载荷字段保留在实例上） */
		constructor(public data: unknown) {}
	},
	ResourceTextEdit: class {
		/** 构造透传（载荷字段保留在实例上） */
		constructor(public data: unknown) {}
	},
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/extensions/common/extensions', () => ({
	ExtensionType: { User: 1 },
	TargetPlatform: { UNDEFINED: 0 },
}));
// info 图标字体补链依赖官方图标注册表（ESM 原文 jest 解析不了），按契约打桩记录注册动作
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/theme/common/iconRegistry', () => ({
	getIconRegistry: () => ({
		registerIconFont: (id: string, definition: unknown) => definition,
	}),
}));

jest.mock('@codingame/monaco-vscode-api/extensions', () => ({
	ExtensionHostKind: { LocalProcess: 'LocalProcess', LocalWebWorker: 'LocalWebWorker' },
	registerExtension: (manifest: unknown, kind: unknown) => {
		registerExtensionCalls.push({ manifest, kind });
		// info 生产侧扩展位置为 `extension-file://<id>/<version>`，同一相对路径在不同扩展下互不冲突；
		// info 此处以「扩展 id + 相对路径」为键复刻该契约，避免不同扩展的同名入口被误判为重复登记
		const manifestRecord = manifest as { publisher?: unknown; name?: unknown };
		const location = `${String(manifestRecord.publisher ?? '')}.${String(manifestRecord.name ?? '')}`;
		return {
			registerFileUrl: (inner: string, url: string) => {
				const key = `${location}${inner}`;
				registerFileUrlCalls.push({ inner, url });
				if (registeredFilePaths.has(key) || registerFileUrlCalls.length === registerFileUrlFailAt) {
					throw new Error(`file '${url}' already exists`);
				}
				registeredFilePaths.add(key);
				return {
					dispose: () => {
						registeredFilePaths.delete(key);
						fileDisposeCalls.push(inner);
					},
				};
			},
			dispose: async () => {
				apiDisposeCount += 1;
			},
		};
	},
}));

jest.mock('@codingame/monaco-vscode-configuration-service-override', () => {
	const override = () => ({ configuration: 1 });
	return { __esModule: true, default: override, updateUserConfiguration: async () => undefined };
});
jest.mock('@codingame/monaco-vscode-files-service-override', () => () => ({ files: 1 }));
jest.mock('@codingame/monaco-vscode-languages-service-override', () => () => ({ languages: 1 }));
jest.mock('@codingame/monaco-vscode-extensions-service-override', () => () => ({ extensions: 1 }));
jest.mock('@codingame/monaco-vscode-model-service-override', () => () => ({ model: 1 }));
jest.mock('@codingame/monaco-vscode-editor-service-override', () => () => ({ editor: 1 }));
jest.mock('@codingame/monaco-vscode-textmate-service-override', () => () => ({ textmate: 1 }));
jest.mock('@codingame/monaco-vscode-layout-service-override', () => () => ({ layout: 1 }));
jest.mock('@codingame/monaco-vscode-view-status-bar-service-override', () => () => ({ statusbar: 1 }));
// info 扩展存储与用户配置档案栈：与生产接线同口径打桩，断言引导编排本身
jest.mock('@codingame/monaco-vscode-storage-service-override', () => () => ({ storage: 1 }));
jest.mock('@codingame/monaco-vscode-user-data-profile-service-override', () => () => ({ profile: 1 }));
// info 状态栏部件挂载依赖官方工作台服务，此处只断言引导编排本身
jest.mock('../../../../../../agent-chat/src/extensions/extStatusBarRuntime', () => ({ mountExtensionStatusBar: async () => true }));
// info 主题服务适配层直接引用官方 standalone 主题服务（ESM），此处 mock 掉以断言引导编排本身
jest.mock('../../../../../../agent-chat/src/extensions/extThemeRuntime', () => ({ getExtThemeServiceOverride: () => ({ themeService: 1 }) }));
// info 官方默认扩展（TS/JS/JSON/CSS/HTML）：mock 掉 whenReady，断言引导编排本身
jest.mock('@codingame/monaco-vscode-json-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-css-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-html-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-javascript-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-typescript-basics-default-extension', () => ({ whenReady: async () => undefined }));
// info 扩展文件按需 provider 依赖官方文件服务（ESM 无法在 jest 加载），此处 mock 掉以断言引导编排本身；
// info 磁盘注册扩展的安装目录登记与 file 方案回落能力同口径，一并打桩
jest.mock('../../../../../../agent-chat/src/extensions/extHostFileProvider', () => ({
	registerExtFileProvider: () => undefined,
	registerExtDiskFileProvider: () => undefined,
	registerDiskExtensionDir: () => undefined,
	forgetDiskExtensionDir: () => undefined,
}));
// info Node 进程宿主为默认宿主，其注入依赖 preload 通道（jest 环境不存在）；此处 mock 掉，
// info 使「引导编排」的断言不受宿主注入方式影响（宿主自身的协议与握手由 CDP 实跑覆盖）
jest.mock('../../../../../../agent-chat/src/extensions/extNodeProcessHost', () => ({ installNodeProcessExtHost: () => undefined }));
// info 主题重放经 monacoSetup 的重放函数（其内部依赖 monaco 包，jest 无法解析 monaco-editor 故在边界 mock）：
// info 记录调用次数——重放编排归属引导流程，主题注册与切换本身由 monacoSetup 的出厂语义保证
const replayEditorThemeCalls: number[] = [];
jest.mock('../../../../../../agent-chat/src/utils/monacoSetup', () => ({
	replayEditorTheme: () => {
		replayEditorThemeCalls.push(1);
	},
}));
// info extHostEntry 顶层副作用导入 worker 环境（生产供 Worker 宿主启动时分发脚本）；
// info 其内部含 ?worker 构造导入，jest 无法解析，此处 mock 为空模块（worker 分发由运行态 CDP 覆盖）
jest.mock('../../../../../../agent-chat/src/utils/monacoEnvironment', () => ({}));

/** 构造可控依赖 */
function createDeps(overrides: Partial<ExtHostBootstrapDeps> = {}): { deps: ExtHostBootstrapDeps } {
	const deps: ExtHostBootstrapDeps = {
		// info 入口点标记由主进程读清单补出（见 extensions:list 的 withEntryPoints）：
		// info 此处按生产声明给出，宿主开关判定与注册路径因此看到同一份事实
		listInstalled: async () => [
			{ id: 'demo.demo-ext', version: '1.2.3', enabled: true, hasMainEntry: true },
			{ id: 'demo.disabled-ext', version: '1.0.0', enabled: false, hasMainEntry: true },
		],
		readManifest: async () => ({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.2.3',
			engines: { vscode: '*' },
			main: 'out/extension.js',
		}),
		statPath: async (id, relative) => {
			statPathCalls.push({ id, relative });
			return { exists: true, isDirectory: false, size: 1, children: [] };
		},
		log: () => undefined,
		// info 官方选择器模块为 ESM 原文（jest 无法加载）：缺省注入必然失败的加载器，使引导走「实例替换」
		// info 回退路径（与运行态无该模块可用时一致）；「构造前原型改写」主路径由专属用例注入替身
		loadKindPickerModule: async () => {
			throw new Error('单测不加载官方选择器模块');
		},
		...overrides,
	};
	return { deps };
}

beforeEach(() => {
	resetExtHostStateForTest();
	// info 原型改写守卫是模块级状态：逐用例复位，避免前一个用例的落点影响后续断言
	resetHostKindPickerPatchForTest();
	// info 默认按 Worker 宿主断言既有注册编排；Node 进程宿主路径由下方专属用例显式覆盖
	setNodeProcessHostForTest(false);
	initializeCalls.length = 0;
	registerExtensionCalls.length = 0;
	registerFileUrlCalls.length = 0;
	fileDisposeCalls.length = 0;
	createFileUrlCalls.length = 0;
	deltaExtensionCalls.length = 0;
	statPathCalls.length = 0;
	replayEditorThemeCalls.length = 0;
	registeredFilePaths.clear();
	apiDisposeCount = 0;
	registerFileUrlFailAt = -1;
	mockInitializeGate = null;
});

/** 构造「运行时提供扩展文件地址」的依赖（生产指向 nodeServer 按需读取端点，此处用可断言的假地址） */
function withFileUrls(base: ExtHostBootstrapDeps): ExtHostBootstrapDeps {
	return {
		...base,
		createFileUrl: (id, relative) => {
			createFileUrlCalls.push({ id, relative });
			return `http://fake/${id}/${relative}`;
		},
	};
}

describe('ensureExtHostInitialized', () => {
	it('只初始化一次（重复调用复用同一 Promise）', async () => {
		const first = await ensureExtHostInitialized();
		const second = await ensureExtHostInitialized();
		expect(first).toBe(true);
		expect(second).toBe(true);
		expect(initializeCalls).toHaveLength(1);
		expect(isExtHostInitializeSettled()).toBe(true);
		expect(isExtHostInitializeSuccessful()).toBe(true);
	});

	it('初始化失败返回 false 且不抛出（不拖垮 IDE 启动）', async () => {
		jest.resetModules();
		jest.doMock('@codingame/monaco-vscode-api', () => ({
			initialize: async () => {
				throw new Error('boom');
			},
		}));
		const mod = await import('../../../../../../agent-chat/src/extensions/extHostEntry');
		mod.resetExtHostStateForTest();
		await expect(mod.ensureExtHostInitialized()).resolves.toBe(false);
		expect(mod.isExtHostInitializeSettled()).toBe(true);
		expect(mod.isExtHostInitializeSuccessful()).toBe(false);
		jest.dontMock('@codingame/monaco-vscode-api');
	});

	it('初始化超时按失败返回 false，重试复用同一底层任务而不重复 initialize', async () => {
		const gate: { release?: () => void } = {};
		mockInitializeGate = new Promise<void>((resolve) => {
			gate.release = resolve;
		});
		await expect(ensureExtHostInitialized(undefined, { timeoutMs: 20 })).resolves.toBe(false);
		mockInitializeGate = null;
		gate.release?.();
		await Promise.resolve();
		await Promise.resolve();
		await expect(ensureExtHostInitialized()).resolves.toBe(true);
		expect(initializeCalls).toHaveLength(1);
	});
});

describe('bootstrapExtHost（Node 进程宿主）', () => {
	beforeEach(() => {
		// info 本组断言 Node 进程宿主路径：扩展以真实磁盘路径经 deltaExtensions 增量登记
		setNodeProcessHostForTest(true);
	});

	it('缺磁盘路径的扩展注册失败，且不登记任何扩展', async () => {
		const { deps } = createDeps();
		const result = await bootstrapExtHost(deps);

		expect(result.available).toBe(true);
		expect(result.registered).toEqual([]);
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0]!.reason).toContain('磁盘路径');
	});

	it('以磁盘路径增量登记扩展，不走 Worker 宿主的入口点文件登记', async () => {
		const installPath = 'D:/ext/demo.demo-ext/1.2.3';
		const { deps } = createDeps({
			listInstalled: async () => [{ id: 'demo.demo-ext', version: '1.2.3', enabled: true, installPath }],
		});
		const result = await bootstrapExtHost(deps);

		expect(result.registered).toEqual(['demo.demo-ext']);
		expect(result.failures).toEqual([]);
		// info Node 宿主不经 registerExtension / 入口点文件登记，而是以磁盘向量增量登记
		expect(registerExtensionCalls).toHaveLength(0);
		expect(registerFileUrlCalls).toHaveLength(0);
		expect(deltaExtensionCalls).toHaveLength(1);
		const added = deltaExtensionCalls[0]!.added as Array<{ location: { fsPath: string } }>;
		expect(added[0]!.location.fsPath).toBe(installPath);
	});

	it('web 类扩展（只声明 browser 入口）改走 Worker 宿主注册（官方 pickRunningLocation 语义）', async () => {
		const { deps } = createDeps({
			// info 安装集里存在浏览器扩展 → 宿主引导按官方 `extensions.webWorker: 'auto'` 口径启用浏览器宿主
			listInstalled: async () => [
				{ id: 'web.web-ext', version: '1.0.0', enabled: true, hasBrowserEntry: true },
			],
			readManifest: async () => ({
				name: 'web-ext',
				publisher: 'web',
				version: '1.0.0',
				engines: { vscode: '*' },
				browser: './dist/web/extension.js',
			}),
		});
		const result = await bootstrapExtHost(deps);

		expect(result.registered).toEqual(['web.web-ext']);
		expect(result.failures).toEqual([]);
		// info web 扩展的代码是浏览器 bundle，不经磁盘登记，而以 Worker 宿主入口点登记
		expect(deltaExtensionCalls).toHaveLength(0);
		expect(registerExtensionCalls).toHaveLength(1);
		expect(registerExtensionCalls[0]!.kind).toBe('LocalWebWorker');
		expect(registerFileUrlCalls).toEqual([
			{ inner: '/dist/web/extension.js', url: 'yuna-extension:///web.web-ext/1.0.0/dist/web/extension.js' },
		]);
	});

	it('启动时安装集无浏览器扩展（宿主已按 auto 口径关闭）时，浏览器扩展被显式上报而非静默丢弃', async () => {
		// info 宿主开关在服务构造前定型：启动判定没看到浏览器扩展就永久关闭本会话的浏览器宿主，
		// info 此后（如会话中途安装）出现的浏览器扩展只能显式失败并提示重载，不能既无宿主又不报错
		const { deps } = createDeps({
			listInstalled: async () => [{ id: 'demo.demo-ext', version: '1.2.3', enabled: true, hasMainEntry: true }],
			readManifest: async () => ({
				name: 'web-ext',
				publisher: 'web',
				version: '1.0.0',
				engines: { vscode: '*' },
				browser: './dist/web/extension.js',
			}),
		});
		const result = await bootstrapExtHost(deps);

		expect(result.registered).toEqual([]);
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0]!.reason).toContain('浏览器扩展宿主');
		expect(registerExtensionCalls).toHaveLength(0);
		expect(deltaExtensionCalls).toHaveLength(0);
	});

	it('安装集有浏览器扩展时，宿主开关据此启用（main 入口扩展仍留在本地进程宿主）', async () => {
		const { deps } = createDeps({
			listInstalled: async () => [
				{ id: 'web.web-ext', version: '1.0.0', enabled: true, hasBrowserEntry: true },
				{ id: 'demo.demo-ext', version: '1.2.3', enabled: true, hasMainEntry: true, installPath: 'D:/ext/d' },
			],
			// info 两条扩展的入口点不同：一条只声明 browser（浏览器扩展）、一条只声明 main（桌面扩展）
			readManifest: async (id: string) => {
				const [publisher, name] = id.split('.');
				return id === 'web.web-ext'
					? { name, publisher, version: '1.0.0', engines: { vscode: '*' }, browser: './dist/web.js' }
					: { name, publisher, version: '1.2.3', engines: { vscode: '*' }, main: './out/extension.js' };
			},
		});
		const result = await bootstrapExtHost(deps);

		expect(result.failures).toEqual([]);
		expect(result.registered).toEqual(['web.web-ext', 'demo.demo-ext']);
		// info 浏览器扩展走 Worker 宿主入口点登记，main 入口扩展走磁盘增量登记
		expect(registerExtensionCalls).toHaveLength(1);
		expect(deltaExtensionCalls).toHaveLength(1);
	});
});

describe('bootstrapExtHost', () => {
	it('注册已启用扩展：只登记入口点，注册阶段不枚举目录、不读文件内容', async () => {
		const { deps } = createDeps();
		const result = await bootstrapExtHost(deps);

		expect(result.available).toBe(true);
		expect(result.registered).toEqual(['demo.demo-ext']);
		expect(registerExtensionCalls).toHaveLength(1);
		// info 宿主运行位置：扩展注册到独立 worker（LocalWebWorker），不再占用渲染主线程
		expect(registerExtensionCalls[0]!.kind).toBe('LocalWebWorker');
		// info 只登记入口点：VS Code web 宿主取扩展代码只 fetch 入口一个文件（browser 扩展须自打包），
		// info 其余文件由 extension-file 方案的按需 provider 在真正读取时解析
		expect(registerFileUrlCalls).toEqual([
			{ inner: '/out/extension.js', url: 'yuna-extension:///demo.demo-ext/1.2.3/out/extension.js' },
		]);
		// info 未提供地址构造时不读任何文件内容（注册开销与扩展体积解耦）
		expect(createFileUrlCalls).toEqual([]);
	});

	it('逐条上报注册进度：done 递增、total 为本次待注册数、id 为扩展标识', async () => {
		const seen: Array<{ done: number; total: number; id: string }> = [];
		const { deps } = createDeps({
			listInstalled: async () => [
				{ id: 'a.a-ext', version: '1.0.0', enabled: true },
				{ id: 'b.b-ext', version: '1.0.0', enabled: false },
				{ id: 'c.c-ext', version: '1.0.0', enabled: true },
			],
			onRegisterProgress: (progress) => seen.push(progress),
		});

		await bootstrapExtHost(deps);

		// info 被禁用项不计入进度，故 total=2 而非 3
		expect(seen).toEqual([
			{ done: 1, total: 2, id: 'a.a-ext' },
			{ done: 2, total: 2, id: 'c.c-ext' },
		]);
	});

	it('注册失败的扩展同样计入进度（不会让进度停在半途）', async () => {
		const seen: Array<{ done: number; total: number; id: string }> = [];
		const { deps } = createDeps({
			listInstalled: async () => [
				{ id: 'bad.bad-ext', version: '1.0.0', enabled: true },
				{ id: 'good.good-ext', version: '1.0.0', enabled: true },
			],
			// info 首个扩展注册抛错（模拟坏扩展），进度仍须走完
			readManifest: (() => {
				let call = 0;
				return async () => {
					call += 1;
					if (call === 1) {
						throw new Error('bad manifest');
					}
					return { name: 'good-ext', publisher: 'good', version: '1.0.0', engines: { vscode: '*' } };
				};
			})(),
			onRegisterProgress: (progress) => seen.push(progress),
		});

		const result = await bootstrapExtHost(deps);

		expect(result.failures).toHaveLength(1);
		expect(seen.map((item) => item.done)).toEqual([1, 2]);
	});

	it('每条注册后让出主线程（批量注册不独占渲染线程）', async () => {
		// info 用 setTimeout 计数代表让出宏任务：两条待注册扩展应至少让出两次
		const realSetTimeout = globalThis.setTimeout;
		let timeoutCalls = 0;
		const spy = jest.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
			timeoutCalls += 1;
			return realSetTimeout(fn, 0);
		}) as unknown as typeof setTimeout);
		try {
			const { deps } = createDeps({
				listInstalled: async () => [
					{ id: 'a.a-ext', version: '1.0.0', enabled: true },
					{ id: 'b.b-ext', version: '1.0.0', enabled: true },
				],
			});
			await bootstrapExtHost(deps);
		} finally {
			spy.mockRestore();
		}
		expect(timeoutCalls).toBeGreaterThanOrEqual(2);
	});

	it('无任何按体积跳过的分支：巨型扩展与普通扩展一视同仁地注册', async () => {
		const { deps } = createDeps({
			listInstalled: async () => [
				{ id: 'huge.huge-ext', version: '1.0.0', enabled: true },
				{ id: 'demo.demo-ext', version: '1.2.3', enabled: true },
			],
			// info 两个扩展各自持有清单与入口：生产侧扩展位置为 `extension-file://<id>/<version>`，
			// info 故不同扩展的同名入口互不冲突（注册表登记按位置隔离）
			readManifest: async (id: string) => {
				const [publisher, name] = id.split('.');
				return {
					name,
					publisher,
					version: '1.0.0',
					engines: { vscode: '*' },
					main: `out/${name}.js`,
				};
			},
		});

		const result = await bootstrapExtHost(deps);

		// info 本仓库不设扩展体积上限：注册只取清单与入口点，故不存在「跳过」这一结果
		expect(result.registered).toEqual(['huge.huge-ext', 'demo.demo-ext']);
		expect(result.failures).toEqual([]);
		// info 注册阶段不触碰文件系统（不 stat、不枚举目录）：注册成本与扩展体积无关，故不影响页面加载
		expect(statPathCalls).toEqual([]);
	});

	it('禁用扩展不注册', async () => {
		const { deps } = createDeps();
		const result = await bootstrapExtHost(deps);
		expect(result.registered).not.toContain('demo.disabled-ext');
	});

	it('重复引导不重复注册同一扩展', async () => {
		const { deps } = createDeps();
		await bootstrapExtHost(deps);
		await bootstrapExtHost(deps);
		expect(registerExtensionCalls).toHaveLength(1);
	});

	it('单个扩展失败被隔离，其余扩展照常注册', async () => {
		const { deps } = createDeps({
			listInstalled: async () => [
				{ id: 'bad.bad-ext', version: '1.0.0', enabled: true },
				{ id: 'good.good-ext', version: '1.0.0', enabled: true },
			],
			readManifest: async (id) => {
				if (id === 'bad.bad-ext') {
					throw new Error('清单损坏');
				}
				return { name: 'good-ext', publisher: 'good', version: '1.0.0', engines: { vscode: '*' } };
			},
		});
		const result = await bootstrapExtHost(deps);

		expect(result.registered).toEqual(['good.good-ext']);
		expect(result.failures).toEqual([{ id: 'bad.bad-ext', reason: '清单损坏' }]);
	});

	it('清单缺少宿主必需字段时该扩展被拒绝且不注册', async () => {
		const { deps } = createDeps({
			listInstalled: async () => [{ id: 'demo.demo-ext', version: '1.2.3', enabled: true }],
			readManifest: async () => ({ name: 'demo-ext', publisher: 'demo', version: '1.2.3' }),
		});
		const result = await bootstrapExtHost(deps);

		expect(result.registered).toEqual([]);
		expect(result.failures).toEqual([{ id: 'demo.demo-ext', reason: '扩展清单缺少 engines：demo.demo-ext' }]);
		expect(registerExtensionCalls).toHaveLength(0);
	});

	it('安装列表读取失败时返回空注册集且不抛出', async () => {
		const { deps } = createDeps({
			listInstalled: async () => {
				throw new Error('后端不可达');
			},
		});
		const result = await bootstrapExtHost(deps);
		expect(result).toEqual({ available: true, registered: [], failures: [] });
	});
});

describe('unregisterExtensionFromHost', () => {
	it('注销时释放文件登记并释放宿主句柄', async () => {
		const { deps } = createDeps();
		await bootstrapExtHost(deps);
		expect(listRegisteredExtensions()).toEqual(['demo.demo-ext']);

		await expect(unregisterExtensionFromHost('demo.demo-ext')).resolves.toBe(true);

		expect(listRegisteredExtensions()).toEqual([]);
		// 残留的文件登记会让同一扩展的再次注册抛 `file '...' already exists`
		expect(fileDisposeCalls).toEqual(['/out/extension.js']);
		expect(apiDisposeCount).toBe(1);
	});

	it('注销后重新引导可再次注册同一扩展（禁用后再启用 / 卸载后重装）', async () => {
		const { deps } = createDeps();
		await bootstrapExtHost(deps);
		await unregisterExtensionFromHost('demo.demo-ext');
		registerFileUrlCalls.length = 0;

		const again = await bootstrapExtHost(deps);

		expect(again.registered).toEqual(['demo.demo-ext']);
		expect(again.failures).toEqual([]);
		expect(registerExtensionCalls).toHaveLength(2);
		expect(registerFileUrlCalls).toHaveLength(1);
	});

	it('注销未注册的扩展返回 false 且无副作用', async () => {
		await expect(unregisterExtensionFromHost('nope.nope-ext')).resolves.toBe(false);
		expect(fileDisposeCalls).toEqual([]);
		expect(apiDisposeCount).toBe(0);
	});

	it('入口点登记失败时回滚该扩展（不留半成品宿主句柄）', async () => {
		const { deps } = createDeps();
		registerFileUrlFailAt = 1;

		const result = await bootstrapExtHost(deps);

		expect(result.registered).toEqual([]);
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0]!.reason).toContain('already exists');
		// info 登记本身失败 → 无残留登记可释放，但宿主句柄必须回滚
		expect(fileDisposeCalls).toEqual([]);
		expect(apiDisposeCount).toBe(1);
	});
});

describe('withBrowserEntryPoint（web 宿主的入口点字段）', () => {
	it('只声明 main 时以 main 补齐 browser（否则扩展代码永不加载）', () => {
		expect(withBrowserEntryPoint({ name: 'x', main: './out/extension.js' })).toEqual({
			name: 'x',
			main: './out/extension.js',
			browser: './out/extension.js',
		});
	});

	it('已声明 browser 时原样返回（不覆盖）', () => {
		const manifest = { name: 'x', main: './node.js', browser: './web.js' };
		expect(withBrowserEntryPoint(manifest)).toBe(manifest);
	});

	it('纯声明式扩展（无 main / browser）原样返回', () => {
		const manifest = { name: 'x', contributes: { languages: [] } };
		expect(withBrowserEntryPoint(manifest)).toBe(manifest);
	});

	it('main 为空串或非字符串时不补齐', () => {
		expect(withBrowserEntryPoint({ name: 'x', main: '' })).toEqual({ name: 'x', main: '' });
		expect(withBrowserEntryPoint({ name: 'x', main: 42 })).toEqual({ name: 'x', main: 42 });
	});

	it('注册时传入宿主的清单已补齐入口点', async () => {
		const { deps } = createDeps({
			readManifest: async () => ({
				name: 'demo-ext',
				publisher: 'demo',
				version: '1.2.3',
				engines: { vscode: '*' },
				main: 'out/extension.js',
			}),
		});
		await bootstrapExtHost(deps);

		expect(registerExtensionCalls).toHaveLength(1);
		expect(registerExtensionCalls[0]!.manifest).toMatchObject({
			main: 'out/extension.js',
			browser: 'out/extension.js',
		});
	});
});

describe('主题重放（扩展状态栏部件的配色来源）', () => {
	it('宿主引导时重放出厂主题（先 define 后 set 由 monacoSetup 保证），确保状态栏部件按 void 主题重涂', async () => {
		await ensureExtHostInitialized();
		expect(replayEditorThemeCalls).toEqual([1]);
	});

	it('重放失败不阻断宿主初始化（降级为状态栏保持默认色）', async () => {
		// info 宿主包与重放函数都在边界 mock（真实 ESM 无法在 jest 加载）；
		// info doMock 不提升，须在 resetModules 后重新 import 前注册
		jest.doMock('@codingame/monaco-vscode-api', () => ({ initialize: async () => undefined }));
		jest.doMock('../../../../../../agent-chat/src/utils/monacoSetup', () => ({
			replayEditorTheme: () => {
				throw new Error('boom');
			},
		}));
		jest.resetModules();
		const mod = await import('../../../../../../agent-chat/src/extensions/extHostEntry');
		mod.resetExtHostStateForTest();
		await expect(mod.ensureExtHostInitialized()).resolves.toBe(true);
		jest.dontMock('@codingame/monaco-vscode-api');
		jest.dontMock('../../../../../../agent-chat/src/utils/monacoSetup');
	});
});

describe('宿主可加载 URL（扩展代码的 fetch / import 地址，懒加载不预读）', () => {
	it('提供地址构造时只登记入口点地址，且只造地址不读内容', async () => {
		const { deps } = createDeps();
		await bootstrapExtHost(withFileUrls(deps));

		expect(registerFileUrlCalls).toEqual([
			{ inner: '/out/extension.js', url: 'http://fake/demo.demo-ext/out/extension.js' },
		]);
		// info 地址由扩展 id + 相对路径构造，不含任何文件内容
		expect(createFileUrlCalls).toEqual([{ id: 'demo.demo-ext', relative: 'out/extension.js' }]);
	});

	it('未提供地址构造时回落逻辑 URI（非浏览器环境）', async () => {
		const { deps } = createDeps();
		await bootstrapExtHost(deps);

		expect(registerFileUrlCalls.every((call) => call.url.startsWith('yuna-extension:///'))).toBe(true);
	});

	it('注销后重新注册会再次构造并登记地址', async () => {
		const { deps } = createDeps();
		const hostDeps = withFileUrls(deps);
		await bootstrapExtHost(hostDeps);
		await unregisterExtensionFromHost('demo.demo-ext');
		registerFileUrlCalls.length = 0;

		const again = await bootstrapExtHost(hostDeps);

		expect(again.registered).toEqual(['demo.demo-ext']);
		expect(registerFileUrlCalls).toHaveLength(1);
		expect(registerFileUrlCalls.every((call) => call.url.startsWith('http://fake/'))).toBe(true);
	});
});

describe('宿主选择器语义前移（服务构造前原型改写）', () => {
	it('改写成功即走主路径：不改服务实例字段，清单也不被伪造入口点', async () => {
		// info 断言 Node 进程宿主路径（扩展经 deltaExtensions 增量登记，可核对清单是否被伪造入口点）
		setNodeProcessHostForTest(true);
		// info 注入官方选择器模块替身（该模块为 ESM 原文，jest 无法加载）；
		// info 断言的是「改写成功即跳过实例替换」这一编排，判定逻辑本身由 picker 单测覆盖
		const { deps } = createDeps({
			listInstalled: async () => [
				{ id: 'demo.demo-ext', version: '1.2.3', enabled: true, installPath: 'D:/ext/demo.demo-ext/1.2.3' },
			],
			loadKindPickerModule: async () => ({
				BrowserExtensionHostKindPicker: {
					prototype: {
						/** 官方浏览器版判定：本地且只声明 main 的扩展拿不到运行位置 */
						pickExtensionHostKind: (): null => null,
					},
				},
			}),
		});

		const result = await bootstrapExtHost(deps);

		expect(result.failures).toEqual([]);
		expect(deltaExtensionCalls).toHaveLength(1);
		const added = deltaExtensionCalls[0]!.added[0] as { manifest: { browser?: unknown } };
		// info 桌面语义已在构造前生效时无需伪造入口点：扩展类型判定不被污染
		expect(added.manifest.browser).toBeUndefined();
		expect((globalThis as { __yunaExtHostKindPickerMode?: string }).__yunaExtHostKindPickerMode).toBe('prototype');
	});

	it('选择器模块不可用时回退实例替换，落点模式不为主路径', async () => {
		const { deps } = createDeps();

		await bootstrapExtHost(deps);

		expect((globalThis as { __yunaExtHostKindPickerMode?: string }).__yunaExtHostKindPickerMode).not.toBe('prototype');
	});
});
