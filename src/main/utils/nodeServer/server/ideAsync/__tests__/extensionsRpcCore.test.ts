/**
 * @jest-environment node
 */
import { runExtensionsAction } from '../extensionsRpcCore';
import type { ExtensionsRpcDeps } from '../extensionsRpcCore';

/** 搜索结果固定返回 */
const SEARCH_ITEM = {
	id: 'demo.demo-ext',
	name: 'demo-ext',
	publisher: 'demo',
	version: '1.2.3',
	displayName: 'Demo Ext',
	description: 'demo',
	downloadCount: 1,
};

/** 详情固定返回 */
const DETAIL = { ...SEARCH_ITEM, license: 'MIT', readmeUrl: null, downloadUrl: 'https://open-vsx.org/a.vsix' };

/** 安装结果固定返回 */
const INSTALLED = {
	id: 'demo.demo-ext',
	version: '1.2.3',
	dir: '/tmp/x',
	manifest: { id: 'demo.demo-ext', publisher: 'demo', name: 'demo-ext', version: '1.2.3', main: null },
};

/** 注册表条目固定返回 */
const REGISTRY_ENTRY = {
	id: 'demo.demo-ext',
	version: '1.2.3',
	source: 'open-vsx' as const,
	enabled: true,
	status: 'installed' as const,
	installPath: '/tmp/x',
	installedAt: 1_700_000_000_000,
};

/** 激活索引固定返回 */
const ACTIVATION_INDEX = {
	startup: ['demo.demo-ext'],
	byLanguage: { python: ['demo.demo-ext'] },
	byCommand: { 'demo.hello': ['demo.demo-ext'] },
	byEvent: { 'onLanguage:python': ['demo.demo-ext'], 'onCommand:demo.hello': ['demo.demo-ext'] },
};

/** 宿主设置固定返回 */
const HOST_SETTINGS = { enabled: true, activateOnStartup: false, marketplaceUrl: 'https://mirror.example.com', proposedApi: 'off' as const };

/** 扩展配置固定返回 */
const EXTENSION_CONFIGURATION: Record<string, Record<string, boolean | string | number>> = {
	'demo.demo-ext': { 'demo.enabled': true },
};

/** 命令声明固定返回 */
const DECLARED_COMMANDS = [{ id: 'demo.hello', title: 'Hello', extensionId: 'demo.demo-ext' }];

/** 配置声明固定返回 */
const CONFIGURATION_CONTRIBUTIONS = [
	{
		extensionId: 'demo.demo-ext',
		title: 'Demo',
		properties: { 'demo.enabled': { type: 'boolean' } },
		displayName: null,
		icon: null,
		version: '1.2.3',
	},
];

/** VS Code 同步结论固定返回 */
const SYNC_RESULT = {
	sourceDir: '/home/demo/.vscode/extensions',
	supportedEngine: '1.138.0',
	scanned: 1,
	imported: [{ id: 'demo.demo-ext', version: '1.2.3', dir: '/tmp/userData/extensions/demo.demo-ext/1.2.3' }],
	skipped: [],
	failed: [],
};

/** 构造记录调用的依赖替身 */
function createDeps(overrides: Partial<ExtensionsRpcDeps> = {}): {
	deps: ExtensionsRpcDeps;
	calls: Record<string, unknown[]>;
} {
	const calls: Record<string, unknown[]> = {};
	const deps: ExtensionsRpcDeps = {
		/** 记录 id / 相对路径并返回路径信息 */
		statExtensionPath: async (id, relativePath) => {
			calls.statExtensionPath = [id, relativePath];
			return { exists: true, isDirectory: false, size: 1024, children: [] };
		},
		/** 记录查询词与选项 */
		searchExtensions: async (query, options) => {
			calls.searchExtensions = [query, options];
			return [SEARCH_ITEM];
		},
		/** 记录 id 与选项 */
		getExtensionDetail: async (id, options) => {
			calls.getExtensionDetail = [id, options];
			return DETAIL;
		},
		/** 记录探测选项 */
		probeMarketplace: async (options) => {
			calls.probeMarketplace = [options];
			return { ok: true, url: 'https://mirror.example.com' };
		},
		/** 生效市场源固定为镜像源 */
		getMarketplaceUrl: () => {
			calls.getMarketplaceUrl = [];
			return 'https://mirror.example.com';
		},
		/** 记录写入值并返回归一结果 */
		setMarketplaceUrl: (raw) => {
			calls.setMarketplaceUrl = [raw];
			return raw.replace(/\/+$/, '');
		},
		/** 记录市场安装入参 */
		installFromMarket: async (id, version, options) => {
			calls.installFromMarket = [id, version, options];
			return INSTALLED;
		},
		/** 记录本地安装入参 */
		installFromVsix: async (vsixPath, options) => {
			calls.installFromVsix = [vsixPath, options];
			return INSTALLED;
		},
		/** 记录列表入参 */
		listInstalledExtensions: async (options) => {
			calls.listInstalledExtensions = [options];
			return [REGISTRY_ENTRY];
		},
		/** 记录文件清单入参 */
		listExtensionFiles: async (id, options) => {
			calls.listExtensionFiles = [id, options];
			return ['out/extension.js', 'package.json'];
		},
		/** 记录单文件读取入参 */
		readExtensionFile: async (id, relativePath, options) => {
			calls.readExtensionFile = [id, relativePath, options];
			return { content: '{"name":"demo-ext"}', encoding: 'utf8' as const };
		},
		/** 记录卸载入参 */
		uninstallExtension: async (id, options) => {
			calls.uninstallExtension = [id, options];
		},
		/** 记录启停入参并返回更新后的条目 */
		setExtensionEnabled: async (id, enabled, options) => {
			calls.setExtensionEnabled = [id, enabled, options];
			return { ...REGISTRY_ENTRY, enabled, status: enabled ? 'installed' : 'disabled' };
		},
		/** 记录熔断停用入参并返回崩溃态条目 */
		markExtensionCrashed: async (id, options) => {
			calls.markExtensionCrashed = [id, options];
			return { ...REGISTRY_ENTRY, enabled: false, status: 'crashed' as const };
		},
		/** 记录重启入参并返回恢复后的条目 */
		restartExtension: async (id, options) => {
			calls.restartExtension = [id, options];
			return { ...REGISTRY_ENTRY, enabled: true, status: 'installed' as const };
		},
		/** 记录激活索引构建入参并返回固定索引 */
		buildActivationIndex: async (options) => {
			calls.buildActivationIndex = [options];
			return ACTIVATION_INDEX;
		},
		/** 记录命令列举入参并返回固定命令表 */
		listDeclaredCommands: async (options) => {
			calls.listDeclaredCommands = [options];
			return DECLARED_COMMANDS;
		},
		/** 记录配置声明列举入参并返回固定配置表 */
		listConfigurationContributions: async (options) => {
			calls.listConfigurationContributions = [options];
			return CONFIGURATION_CONTRIBUTIONS;
		},
		/** 返回固定宿主设置 */
		getHostSettings: () => {
			calls.getHostSettings = [];
			return HOST_SETTINGS;
		},
		/** 返回固定 proposed API 放行表（空） */
		getProposedApiGrants: async () => ({}),
		/** 返回固定兼容状态列表（空） */
		getCompatStatuses: async () => [],
		/** 记录写入补丁并合并回宿主设置 */
		setHostSettings: (patch) => {
			calls.setHostSettings = [patch];
			return { ...HOST_SETTINGS, ...patch };
		},
		/** 返回固定扩展配置表 */
		getExtensionConfiguration: () => {
			calls.getExtensionConfiguration = [];
			return EXTENSION_CONFIGURATION;
		},
		/** 记录配置写入并回带该扩展写入后的配置表 */
		setExtensionConfigurationValue: (extensionId, key, value) => {
			calls.setExtensionConfigurationValue = [extensionId, key, value];
			if (typeof value !== 'boolean' && typeof value !== 'string' && typeof value !== 'number') {
				throw new Error('扩展配置值必须是布尔/字符串/数字');
			}
			return { ...(EXTENSION_CONFIGURATION[extensionId] ?? {}), [key]: value };
		},
		setExtensionConfigurationValues: (extensionId, values) => {
			calls.setExtensionConfigurationValues = [extensionId, values];
			const next = {
				...EXTENSION_CONFIGURATION,
				[extensionId]: { ...(EXTENSION_CONFIGURATION[extensionId] ?? {}), ...values },
			};
			return next as ReturnType<ExtensionsRpcDeps['setExtensionConfigurationValues']>;
		},
		/** 返回宿主支持的 VS Code 引擎版本 */
		getSupportedVscodeEngine: () => {
			calls.getSupportedVscodeEngine = [];
			return '1.138.0';
		},
		/** 返回默认 VS Code 扩展目录 */
		getDefaultVscodeExtensionsDir: () => {
			calls.getDefaultVscodeExtensionsDir = [];
			return '/home/demo/.vscode/extensions';
		},
		/** 记录 VS Code 同步入参并返回固定结论 */
		syncExtensionsFromVscode: async (options) => {
			calls.syncExtensionsFromVscode = [options];
			return SYNC_RESULT;
		},
		...overrides,
	};
	return { deps, calls };
}

/** 默认上下文 */
const CONTEXT = { userDataDir: '/tmp/userData' };

describe('runExtensionsAction · 市场源读取', () => {
	it('搜索使用配置的市场源', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction({ action: 'extensions:search', payload: { query: 'demo' } }, deps, CONTEXT);
		expect(resp.ok).toBe(true);
		expect(resp.items).toEqual([SEARCH_ITEM]);
		expect(calls.searchExtensions).toEqual(['demo', { marketplaceUrl: 'https://mirror.example.com' }]);
	});

	it('搜索词为空或非字符串时拒绝且不发起请求', async () => {
		const { deps, calls } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:search', payload: {} }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: 'invalid-query',
		});
		await expect(
			runExtensionsAction({ action: 'extensions:search', payload: { query: '   ' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-query' });
		await expect(
			runExtensionsAction({ action: 'extensions:search', payload: { query: 42 } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-query' });
		expect(calls.searchExtensions).toBeUndefined();
	});

	it('详情透传可选版本号', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:detail', payload: { id: 'demo.demo-ext', version: '1.2.3' } },
			deps,
			CONTEXT
		);
		expect(resp.ok).toBe(true);
		expect(calls.getExtensionDetail).toEqual([
			'demo.demo-ext',
			{ marketplaceUrl: 'https://mirror.example.com', version: '1.2.3' },
		]);
	});

	it('详情缺 id 时拒绝', async () => {
		const { deps } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:detail', payload: {} }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: 'invalid-id',
		});
	});

	it('探测与读取市场源返回当前生效值', async () => {
		const { deps } = createDeps();
		const probe = await runExtensionsAction({ action: 'extensions:probeMarketplace' }, deps, CONTEXT);
		expect(probe).toEqual({ ok: true, probe: { ok: true, url: 'https://mirror.example.com' } });

		const current = await runExtensionsAction({ action: 'extensions:getMarketplaceUrl' }, deps, CONTEXT);
		expect(current).toEqual({ ok: true, url: 'https://mirror.example.com' });
	});

	it('设置市场源返回归一后的生效值', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:setMarketplaceUrl', payload: { url: 'https://mirror.example.com///' } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, url: 'https://mirror.example.com' });
		expect(calls.setMarketplaceUrl).toEqual(['https://mirror.example.com///']);
	});

	it('设置市场源缺 url 时拒绝', async () => {
		const { deps } = createDeps();
		await expect(
			runExtensionsAction({ action: 'extensions:setMarketplaceUrl', payload: {} }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-url' });
	});
});

describe('runExtensionsAction · 安装', () => {
	it('市场安装使用配置源并把 userData 目录透传给安装服务', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:install', payload: { id: 'demo.demo-ext', version: '1.2.3' } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, installed: INSTALLED });
		expect(calls.installFromMarket).toEqual([
			'demo.demo-ext',
			'1.2.3',
			{ userDataDir: '/tmp/userData', marketplaceUrl: 'https://mirror.example.com', onProgress: undefined },
		]);
	});

	it('市场安装缺 id 或版本时拒绝且不发起安装', async () => {
		const { deps, calls } = createDeps();
		await expect(
			runExtensionsAction({ action: 'extensions:install', payload: { id: 'demo.demo-ext' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-id-or-version' });
		await expect(
			runExtensionsAction({ action: 'extensions:install', payload: { version: '1.0.0' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-id-or-version' });
		expect(calls.installFromMarket).toBeUndefined();
	});

	it('本地 .vsix 安装透传路径与 userData 目录', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:installFromVsix', payload: { path: ' D:/pkg/demo.vsix ' } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, installed: INSTALLED });
		expect(calls.installFromVsix).toEqual([
			'D:/pkg/demo.vsix',
			{ userDataDir: '/tmp/userData', onProgress: undefined },
		]);
	});

	it('本地安装缺路径时拒绝', async () => {
		const { deps, calls } = createDeps();
		await expect(
			runExtensionsAction({ action: 'extensions:installFromVsix', payload: {} }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-path' });
		expect(calls.installFromVsix).toBeUndefined();
	});

	it('安装进度回调透传给安装服务', async () => {
		const { deps, calls } = createDeps();
		const onProgress = jest.fn();
		await runExtensionsAction(
			{ action: 'extensions:install', payload: { id: 'demo.demo-ext', version: '1.2.3' } },
			deps,
			{ userDataDir: '/tmp/userData', onProgress }
		);
		const options = calls.installFromMarket[2] as { onProgress?: unknown };
		expect(options.onProgress).toBe(onProgress);
	});
});

describe('runExtensionsAction · 列表 / 卸载 / 启停', () => {
	it('列表把 userData 目录透传给注册表读取（默认不读清单补入口点标记）', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction({ action: 'extensions:list' }, deps, CONTEXT);
		expect(resp).toEqual({ ok: true, items: [REGISTRY_ENTRY] });
		expect(calls.listInstalledExtensions).toEqual([{ userDataDir: '/tmp/userData', withEntryPoints: false }]);
	});

	it('列表按 withEntryPoints 请求读清单补出入口点标记', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:list', payload: { withEntryPoints: true } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, items: [REGISTRY_ENTRY] });
		expect(calls.listInstalledExtensions).toEqual([{ userDataDir: '/tmp/userData', withEntryPoints: true }]);
	});

	it('激活索引透传 userData 目录并原样回带激活索引', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction({ action: 'extensions:activationIndex' }, deps, CONTEXT);
		expect(resp).toEqual({ ok: true, index: ACTIVATION_INDEX });
		expect(calls.buildActivationIndex).toEqual([{ userDataDir: '/tmp/userData' }]);
	});

	it('命令列举透传 userData 目录并原样回带清单声明的命令', async () => {
		const { deps, calls } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:commands' }, deps, CONTEXT)).resolves.toEqual({
			ok: true,
			items: DECLARED_COMMANDS,
		});
		expect(calls.listDeclaredCommands).toEqual([{ userDataDir: '/tmp/userData' }]);
	});

	it('配置声明列举透传 userData 目录并原样回带声明', async () => {
		const { deps, calls } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:configurations' }, deps, CONTEXT)).resolves.toEqual({
			ok: true,
			items: CONFIGURATION_CONTRIBUTIONS,
		});
		expect(calls.listConfigurationContributions).toEqual([{ userDataDir: '/tmp/userData' }]);
	});

	it('读取扩展配置回带 extId → 配置键 → 值', async () => {
		const { deps } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:getConfiguration' }, deps, CONTEXT)).resolves.toEqual({
			ok: true,
			values: EXTENSION_CONFIGURATION,
		});
	});

	it('写入扩展配置透传三参数并回带该扩展写入后的配置表', async () => {
		const { deps, calls } = createDeps();
		await expect(
			runExtensionsAction(
				{ action: 'extensions:setConfiguration', payload: { extensionId: 'demo.demo-ext', key: 'demo.count', value: 3 } },
				deps,
				CONTEXT
			)
		).resolves.toEqual({ ok: true, values: { 'demo.enabled': true, 'demo.count': 3 } });
		expect(calls.setExtensionConfigurationValue).toEqual(['demo.demo-ext', 'demo.count', 3]);
	});

	it('写入非标量配置值返回失败而非静默丢弃', async () => {
		const { deps } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:setConfiguration', payload: { extensionId: 'demo.demo-ext', key: 'demo.list', value: [1, 2] } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: false, error: '扩展配置值必须是布尔/字符串/数字' });
	});

	it('读取宿主设置回带总开关 / 启动激活 / 市场源', async () => {
		const { deps } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:getHostSettings' }, deps, CONTEXT)).resolves.toEqual({
			ok: true,
			settings: HOST_SETTINGS,
		});
	});

	it('写入宿主设置仅透传显式字段', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:setHostSettings', payload: { activateOnStartup: true, unknown: 1 } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, settings: { ...HOST_SETTINGS, activateOnStartup: true } });
		expect(calls.setHostSettings).toEqual([{ activateOnStartup: true }]);
	});

	it('写入宿主设置无任何已知字段时拒绝且不落盘', async () => {
		const { deps, calls } = createDeps();
		await expect(
			runExtensionsAction({ action: 'extensions:setHostSettings', payload: { enabled: 'yes' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-patch' });
		expect(calls.setHostSettings).toBeUndefined();
	});

	it('卸载透传 id 与 userData 目录并回带 id', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:uninstall', payload: { id: ' demo.demo-ext ' } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, id: 'demo.demo-ext' });
		expect(calls.uninstallExtension).toEqual(['demo.demo-ext', { userDataDir: '/tmp/userData' }]);
	});

	it('文件清单透传 id 与 userData 目录并回带相对路径数组', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:files', payload: { id: 'demo.demo-ext' } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, files: ['out/extension.js', 'package.json'] });
		expect(calls.listExtensionFiles).toEqual(['demo.demo-ext', { userDataDir: '/tmp/userData' }]);
	});

	it('文件清单缺 id 时拒绝且不读取磁盘', async () => {
		const { deps, calls } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:files', payload: {} }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: 'invalid-id',
		});
		expect(calls.listExtensionFiles).toBeUndefined();
	});

	it('单文件读取透传 id 与相对路径并回带内容与编码', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:fileContent', payload: { id: 'demo.demo-ext', path: 'package.json' } },
			deps,
			CONTEXT
		);
		expect(resp).toEqual({ ok: true, file: { content: '{"name":"demo-ext"}', encoding: 'utf8' } });
		expect(calls.readExtensionFile).toEqual(['demo.demo-ext', 'package.json', { userDataDir: '/tmp/userData' }]);
	});

	it('单文件读取缺 id 或路径时拒绝且不读取磁盘', async () => {
		const { deps, calls } = createDeps();
		await expect(
			runExtensionsAction({ action: 'extensions:fileContent', payload: { path: 'package.json' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-id' });
		await expect(
			runExtensionsAction({ action: 'extensions:fileContent', payload: { id: 'demo.demo-ext' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-path' });
		expect(calls.readExtensionFile).toBeUndefined();
	});

	it('卸载缺 id 时拒绝且不发起删除', async () => {
		const { deps, calls } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:uninstall', payload: {} }, deps, CONTEXT)).resolves.toEqual(
			{ ok: false, error: 'invalid-id' }
		);
		expect(calls.uninstallExtension).toBeUndefined();
	});

	it('启停透传 id 与布尔值并返回更新后的条目', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:setEnabled', payload: { id: 'demo.demo-ext', enabled: false } },
			deps,
			CONTEXT
		);
		expect(resp).toMatchObject({ ok: true, entry: { enabled: false, status: 'disabled' } });
		expect(calls.setExtensionEnabled).toEqual(['demo.demo-ext', false, { userDataDir: '/tmp/userData' }]);
	});

	it('启停缺 id 或 enabled 非布尔时拒绝且不写注册表', async () => {
		const { deps, calls } = createDeps();
		await expect(
			runExtensionsAction({ action: 'extensions:setEnabled', payload: { enabled: true } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-id' });
		await expect(
			runExtensionsAction(
				{ action: 'extensions:setEnabled', payload: { id: 'demo.demo-ext', enabled: 'yes' } },
				deps,
				CONTEXT
			)
		).resolves.toEqual({ ok: false, error: 'invalid-enabled' });
		expect(calls.setExtensionEnabled).toBeUndefined();
	});

	it('熔断停用把 id 与 userData 目录透传并返回崩溃态条目', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:markCrashed', payload: { id: 'demo.demo-ext' } },
			deps,
			CONTEXT
		);
		expect(resp.ok).toBe(true);
		expect(resp.entry).toEqual({ ...REGISTRY_ENTRY, enabled: false, status: 'crashed' });
		expect(calls.markExtensionCrashed).toEqual(['demo.demo-ext', { userDataDir: '/tmp/userData' }]);
	});

	it('熔断停用缺 id 时拒绝且不写注册表', async () => {
		const { deps, calls } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:markCrashed', payload: {} }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: 'invalid-id',
		});
		expect(calls.markExtensionCrashed).toBeUndefined();
	});

	it('重启清崩溃态并重新启用（返回恢复后的条目）', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction(
			{ action: 'extensions:restart', payload: { id: 'demo.demo-ext' } },
			deps,
			CONTEXT
		);
		expect(resp.ok).toBe(true);
		expect(resp.entry).toEqual({ ...REGISTRY_ENTRY, enabled: true, status: 'installed' });
		expect(calls.restartExtension).toEqual(['demo.demo-ext', { userDataDir: '/tmp/userData' }]);
	});

	it('重启缺 id 时拒绝且不写注册表', async () => {
		const { deps, calls } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:restart', payload: { id: '  ' } }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: 'invalid-id',
		});
		expect(calls.restartExtension).toBeUndefined();
	});

	it('卸载越界 id 的拒绝原因原样回传（不向宿主层抛出）', async () => {
		const { deps } = createDeps({
			/** 模拟沙箱拒绝 */
			uninstallExtension: async () => {
				throw new Error('非法的扩展标识：../precious');
			},
		});
		await expect(
			runExtensionsAction({ action: 'extensions:uninstall', payload: { id: '../precious' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: '非法的扩展标识：../precious' });
	});

	it('启停未安装扩展的拒绝原因原样回传', async () => {
		const { deps } = createDeps({
			/** 模拟未安装 */
			setExtensionEnabled: async () => {
				throw new Error('扩展未安装：demo.not-installed');
			},
		});
		await expect(
			runExtensionsAction(
				{ action: 'extensions:setEnabled', payload: { id: 'demo.not-installed', enabled: false } },
				deps,
				CONTEXT
			)
		).resolves.toEqual({ ok: false, error: '扩展未安装：demo.not-installed' });
	});
});

describe('runExtensionsAction · 异常与边界', () => {
	it('未知动作返回 invalid-action', async () => {
		const { deps } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:nope' }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: 'invalid-action',
		});
		await expect(runExtensionsAction({}, deps, CONTEXT)).resolves.toEqual({ ok: false, error: 'invalid-action' });
	});

	it('依赖抛错时转为 ok:false 并保留原因（不向宿主层抛出）', async () => {
		const { deps } = createDeps({
			/** 模拟市场不可达 */
			searchExtensions: async () => {
				throw new Error('connect ETIMEDOUT');
			},
		});
		await expect(
			runExtensionsAction({ action: 'extensions:search', payload: { query: 'x' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'connect ETIMEDOUT' });
	});

	it('依赖抛出非 Error 值时也能得到可读原因', async () => {
		const { deps } = createDeps({
			/** 模拟抛出字符串 */
			installFromVsix: async () => {
				throw 'bad-vsix';
			},
		});
		await expect(
			runExtensionsAction({ action: 'extensions:installFromVsix', payload: { path: '/a.vsix' } }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'bad-vsix' });
	});

	it('payload 缺失或非对象时不崩溃', async () => {
		const { deps } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:search' }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: 'invalid-query',
		});
		await expect(
			runExtensionsAction({ action: 'extensions:search', payload: 'oops' }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-query' });
		await expect(
			runExtensionsAction({ action: 'extensions:search', payload: [] }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-query' });
	});
});

describe('runExtensionsAction · VS Code 扩展同步', () => {
	it('同步信息返回默认目录与宿主引擎版本', async () => {
		const { deps } = createDeps();
		await expect(runExtensionsAction({ action: 'extensions:vscodeSyncInfo' }, deps, CONTEXT)).resolves.toEqual({
			ok: true,
			info: { defaultDir: '/home/demo/.vscode/extensions', supportedEngine: '1.138.0' },
		});
	});

	it('未指定目录时从默认目录同步，并透传 userData 与引擎基准', async () => {
		const { deps, calls } = createDeps();
		const resp = await runExtensionsAction({ action: 'extensions:importFromVscode', payload: {} }, deps, CONTEXT);
		expect(resp).toEqual({ ok: true, result: SYNC_RESULT });
		expect(calls.syncExtensionsFromVscode).toEqual([
			{ sourceDir: '/home/demo/.vscode/extensions', userDataDir: '/tmp/userData', supportedEngine: '1.138.0' },
		]);
	});

	it('指定目录时按用户选择同步（去空白）', async () => {
		const { deps, calls } = createDeps();
		await runExtensionsAction(
			{ action: 'extensions:importFromVscode', payload: { dir: '  D:/cursor/extensions  ' } },
			deps,
			CONTEXT
		);
		expect(calls.syncExtensionsFromVscode).toEqual([
			{ sourceDir: 'D:/cursor/extensions', userDataDir: '/tmp/userData', supportedEngine: '1.138.0' },
		]);
	});

	it('空白或非字符串目录回落默认目录', async () => {
		const { deps, calls } = createDeps();
		await runExtensionsAction({ action: 'extensions:importFromVscode', payload: { dir: '   ' } }, deps, CONTEXT);
		await runExtensionsAction({ action: 'extensions:importFromVscode', payload: { dir: 42 } }, deps, CONTEXT);
		expect(calls.syncExtensionsFromVscode).toEqual([
			{ sourceDir: '/home/demo/.vscode/extensions', userDataDir: '/tmp/userData', supportedEngine: '1.138.0' },
		]);
	});

	it('同步依赖抛错时转为 ok:false 并保留原因', async () => {
		const { deps } = createDeps({
			/** 模拟目录不存在 */
			syncExtensionsFromVscode: async () => {
				throw new Error('未找到 VS Code 扩展目录：D:/missing');
			},
		});
		await expect(runExtensionsAction({ action: 'extensions:importFromVscode' }, deps, CONTEXT)).resolves.toEqual({
			ok: false,
			error: '未找到 VS Code 扩展目录：D:/missing',
		});
	});
});

describe('runExtensionsAction · 扩展路径信息（宿主文件系统按需解析）', () => {
	it('返回路径的存在性 / 类型 / 大小', async () => {
		const { deps, calls } = createDeps();
		await expect(
			runExtensionsAction(
				{ action: 'extensions:pathInfo', payload: { id: 'demo.demo-ext', path: 'package.json' } },
				deps,
				CONTEXT
			)
		).resolves.toEqual({
			ok: true,
			info: { exists: true, isDirectory: false, size: 1024, children: [] },
		});
		expect(calls.statExtensionPath).toEqual(['demo.demo-ext', 'package.json']);
	});

	it('缺少 id 时返回 invalid-id', async () => {
		const { deps } = createDeps();
		await expect(
			runExtensionsAction({ action: 'extensions:pathInfo', payload: {} }, deps, CONTEXT)
		).resolves.toEqual({ ok: false, error: 'invalid-id' });
	});
});

describe('runExtensionsAction · 扩展启停分层', () => {
	/** 分层结果：demo.demo-ext 被项目禁用并由项目层接管 */
	const enablement = {
		disabledIds: ['demo.demo-ext'],
		enabledIds: [],
		owners: new Map([['demo.demo-ext', 'project' as const]]),
	};

	it('列表按分层结果标为禁用并附带接管层', async () => {
		const { deps } = createDeps({
			resolveExtensionEnablement: async () => enablement,
		});
		const resp = await runExtensionsAction(
			{ action: 'extensions:list', payload: { workspaceRoot: '/w' } },
			deps,
			CONTEXT
		);
		expect(resp.ok).toBe(true);
		const items = resp.items as Array<{ enabled: boolean; overriddenBy?: string }>;
		expect(items[0]).toMatchObject({ enabled: false, overriddenBy: 'project' });
	});

	it('被项目配置接管的扩展拒绝面板全局启停', async () => {
		const { deps, calls } = createDeps({
			resolveExtensionEnablement: async () => enablement,
		});
		const resp = await runExtensionsAction(
			{ action: 'extensions:setEnabled', payload: { id: 'demo.demo-ext', enabled: true } },
			deps,
			CONTEXT
		);
		expect(resp.ok).toBe(false);
		expect(String(resp.error)).toContain('项目');
		expect(calls.setExtensionEnabled).toBeUndefined();
	});
});
