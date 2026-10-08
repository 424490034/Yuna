/**
 * 引导逻辑测试：@codingame 宿主包以 mock 替代（其 ESM 形态无法在 jest 中直接加载），
 * 断言的是引导编排本身——幂等、禁用跳过、单扩展失败隔离、文件映射与注册调用。
 */
import {
	bootstrapExtHost,
	ensureExtHostInitialized,
	listRegisteredExtensions,
	resetExtHostStateForTest,
	unregisterExtensionFromHost,
	withBrowserEntryPoint,
} from '../extHostEntry';
import type { ExtHostBootstrapDeps } from '../extHostEntry';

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

jest.mock('@codingame/monaco-vscode-api', () => ({
	initialize: async (options: unknown) => {
		initializeCalls.push(options);
	},
}));

jest.mock('@codingame/monaco-vscode-api/extensions', () => ({
	ExtensionHostKind: { LocalProcess: 'LocalProcess' },
	registerExtension: (manifest: unknown, kind: unknown) => {
		registerExtensionCalls.push({ manifest, kind });
		return {
			registerFileUrl: (inner: string, url: string) => {
				registerFileUrlCalls.push({ inner, url });
				if (registeredFilePaths.has(inner) || registerFileUrlCalls.length === registerFileUrlFailAt) {
					throw new Error(`file '${url}' already exists`);
				}
				registeredFilePaths.add(inner);
				return {
					dispose: () => {
						registeredFilePaths.delete(inner);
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
// info 状态栏部件挂载依赖官方工作台服务，此处只断言引导编排本身
jest.mock('../extStatusBarRuntime', () => ({ mountExtensionStatusBar: async () => true }));
// info 主题服务适配层直接引用官方 standalone 主题服务（ESM），此处 mock 掉以断言引导编排本身
jest.mock('../extThemeRuntime', () => ({ getExtThemeServiceOverride: () => ({ themeService: 1 }) }));
// info 官方默认扩展（TS/JS/JSON/CSS/HTML）：mock 掉 whenReady，断言引导编排本身
jest.mock('@codingame/monaco-vscode-json-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-css-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-html-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-javascript-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('@codingame/monaco-vscode-typescript-basics-default-extension', () => ({ whenReady: async () => undefined }));
jest.mock('vscode/localExtensionHost', () => ({}));
// info 主题重放经 monacoSetup 的重放函数（其内部依赖 monaco 包，jest 无法解析 monaco-editor 故在边界 mock）：
// info 记录调用次数——重放编排归属引导流程，主题注册与切换本身由 monacoSetup 的出厂语义保证
const replayEditorThemeCalls: number[] = [];
jest.mock('../../utils/monacoSetup', () => ({
	replayEditorTheme: () => {
		replayEditorThemeCalls.push(1);
	},
}));

/** 构造可控依赖 */
function createDeps(overrides: Partial<ExtHostBootstrapDeps> = {}): { deps: ExtHostBootstrapDeps } {
	const deps: ExtHostBootstrapDeps = {
		listInstalled: async () => [
			{ id: 'demo.demo-ext', version: '1.2.3', enabled: true },
			{ id: 'demo.disabled-ext', version: '1.0.0', enabled: false },
		],
		listFiles: async () => ['out/extension.js', 'package.json'],
		readManifest: async () => ({ name: 'demo-ext', publisher: 'demo', version: '1.2.3', engines: { vscode: '*' } }),
		log: () => undefined,
		...overrides,
	};
	return { deps };
}

beforeEach(() => {
	resetExtHostStateForTest();
	initializeCalls.length = 0;
	registerExtensionCalls.length = 0;
	registerFileUrlCalls.length = 0;
	fileDisposeCalls.length = 0;
	createFileUrlCalls.length = 0;
	replayEditorThemeCalls.length = 0;
	registeredFilePaths.clear();
	apiDisposeCount = 0;
	registerFileUrlFailAt = -1;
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
	});

	it('初始化失败返回 false 且不抛出（不拖垮 IDE 启动）', async () => {
		jest.resetModules();
		jest.doMock('@codingame/monaco-vscode-api', () => ({
			initialize: async () => {
				throw new Error('boom');
			},
		}));
		const mod = await import('../extHostEntry');
		mod.resetExtHostStateForTest();
		await expect(mod.ensureExtHostInitialized()).resolves.toBe(false);
		jest.dontMock('@codingame/monaco-vscode-api');
	});
});

describe('bootstrapExtHost', () => {
	it('注册已启用扩展：逐文件 registerFileUrl，注册阶段不读文件内容', async () => {
		const { deps } = createDeps();
		const result = await bootstrapExtHost(deps);

		expect(result.available).toBe(true);
		expect(result.registered).toEqual(['demo.demo-ext']);
		expect(registerExtensionCalls).toHaveLength(1);
		// info 虚拟 URI 带版本段：升级后 URI 变化，宿主不会复用旧版本内容
		expect(registerFileUrlCalls).toEqual([
			{ inner: '/out/extension.js', url: 'yuna-extension:///demo.demo-ext/1.2.3/out/extension.js' },
			{ inner: '/package.json', url: 'yuna-extension:///demo.demo-ext/1.2.3/package.json' },
		]);
		// info 懒加载：未提供地址构造时也不读取任何文件内容（注册开销与扩展体积解耦）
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

	it('规模超限的扩展跳过注册（不计失败、不报崩溃，仍计入进度）', async () => {
		const seen: Array<{ done: number; total: number; id: string }> = [];
		const { deps } = createDeps({
			listInstalled: async () => [
				{ id: 'huge.huge-ext', version: '1.0.0', enabled: true },
				{ id: 'demo.demo-ext', version: '1.2.3', enabled: true },
			],
			getExtensionFootprint: async (id: string) =>
				id === 'huge.huge-ext'
					? { files: 30000, bytes: 300 * 1024 * 1024, overLimit: true }
					: { files: 10, bytes: 1024, overLimit: false },
			onRegisterProgress: (progress) => seen.push(progress),
		});

		const result = await bootstrapExtHost(deps);

		// info 超限扩展既不注册也不计失败（计失败会被当作崩溃熔断，与「跳过」语义不符）
		expect(result.skipped).toEqual(['huge.huge-ext']);
		expect(result.failures).toEqual([]);
		expect(result.registered).toEqual(['demo.demo-ext']);
		expect(registerExtensionCalls).toHaveLength(1);
		// info 跳过的扩展也要推进进度，否则进度会停在半途
		expect(seen.map((item) => item.done)).toEqual([1, 2]);
	});

	it('未提供规模探测时不门禁（缺省行为不变）', async () => {
		const { deps } = createDeps({
			listInstalled: async () => [{ id: 'demo.demo-ext', version: '1.2.3', enabled: true }],
		});
		const result = await bootstrapExtHost(deps);
		expect(result.skipped).toEqual([]);
		expect(result.registered).toEqual(['demo.demo-ext']);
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
		expect(fileDisposeCalls).toEqual(['/out/extension.js', '/package.json']);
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
		expect(registerFileUrlCalls).toHaveLength(2);
	});

	it('注销未注册的扩展返回 false 且无副作用', async () => {
		await expect(unregisterExtensionFromHost('nope.nope-ext')).resolves.toBe(false);
		expect(fileDisposeCalls).toEqual([]);
		expect(apiDisposeCount).toBe(0);
	});

	it('文件登记中途失败时释放已登记项并回滚该扩展', async () => {
		const { deps } = createDeps();
		registerFileUrlFailAt = 2;

		const result = await bootstrapExtHost(deps);

		expect(result.registered).toEqual([]);
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0]!.reason).toContain('already exists');
		// 首个已登记项被释放，宿主句柄被回滚，不留半成品状态
		expect(fileDisposeCalls).toEqual(['/out/extension.js']);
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
		jest.doMock('../../utils/monacoSetup', () => ({
			replayEditorTheme: () => {
				throw new Error('boom');
			},
		}));
		jest.resetModules();
		const mod = await import('../extHostEntry');
		mod.resetExtHostStateForTest();
		await expect(mod.ensureExtHostInitialized()).resolves.toBe(true);
		jest.dontMock('@codingame/monaco-vscode-api');
		jest.dontMock('../../utils/monacoSetup');
	});
});

describe('宿主可加载 URL（扩展代码的 fetch / import 地址，懒加载不预读）', () => {
	it('提供地址构造时逐文件登记该地址，且只造地址不读内容', async () => {
		const { deps } = createDeps();
		await bootstrapExtHost(withFileUrls(deps));

		expect(registerFileUrlCalls).toEqual([
			{ inner: '/out/extension.js', url: 'http://fake/demo.demo-ext/out/extension.js' },
			{ inner: '/package.json', url: 'http://fake/demo.demo-ext/package.json' },
		]);
		// info 地址由扩展 id + 相对路径构造，不含任何文件内容
		expect(createFileUrlCalls).toEqual([
			{ id: 'demo.demo-ext', relative: 'out/extension.js' },
			{ id: 'demo.demo-ext', relative: 'package.json' },
		]);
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
		expect(registerFileUrlCalls).toHaveLength(2);
		expect(registerFileUrlCalls.every((call) => call.url.startsWith('http://fake/'))).toBe(true);
	});

	it('登记中途失败时释放已登记项（不留半成品状态）', async () => {
		const { deps } = createDeps();
		registerFileUrlFailAt = 2;

		const result = await bootstrapExtHost(withFileUrls(deps));

		expect(result.registered).toEqual([]);
		expect(fileDisposeCalls).toEqual(['/out/extension.js']);
	});
});
