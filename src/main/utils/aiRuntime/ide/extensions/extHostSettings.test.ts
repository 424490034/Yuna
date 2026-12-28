import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { DEFAULT_MARKETPLACE_URL } from './extMarketClient';
import {
	ACTIVATE_ON_STARTUP_SETTING_PATH,
	EXTENSIONS_ENABLED_SETTING_PATH,
	EXTENSION_CONFIGURATION_SETTING_PATH,
	PROPOSED_API_POLICY_SETTING_PATH,
	getActivateOnStartup,
	getExtensionConfiguration,
	getExtensionsEnabled,
	getProposedApiPolicy,
	readHostSettings,
	setActivateOnStartup,
	setExtensionConfigurationValue,
	setExtensionConfigurationValues,
	setExtensionsEnabled,
	setProposedApiPolicy,
	writeHostSettings,
} from './extHostSettings';

/** 清空 IDE 设置快照，避免用例间相互污染 */
function resetSettings(): void {
	getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
}

beforeEach(resetSettings);
afterEach(resetSettings);

/** 直接写入设置快照（构造存量脏数据用） */
function writeSnapshot(value: unknown): void {
	getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, value as Record<string, unknown>);
}

/** 直接读取设置快照 */
function readSnapshot(): Record<string, unknown> | undefined {
	return getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown> | undefined;
}

describe('扩展总开关', () => {
	it('未配置时默认开启', () => {
		expect(getExtensionsEnabled()).toBe(true);
	});

	it('存量非布尔值回落默认开启', () => {
		writeSnapshot({ editor: { extensions: { enabled: 'yes' } } });
		expect(getExtensionsEnabled()).toBe(true);
		writeSnapshot({ editor: 'oops' });
		expect(getExtensionsEnabled()).toBe(true);
	});

	it('写入关闭后读回关闭，且落盘路径正确', () => {
		expect(setExtensionsEnabled(false)).toBe(false);
		expect(getExtensionsEnabled()).toBe(false);
		const editor = readSnapshot()?.editor as Record<string, unknown> | undefined;
		expect((editor?.extensions as Record<string, unknown> | undefined)?.enabled).toBe(false);
		expect(EXTENSIONS_ENABLED_SETTING_PATH).toEqual(['editor', 'extensions', 'enabled']);
	});
});

describe('启动激活开关', () => {
	it('未配置时默认关闭', () => {
		expect(getActivateOnStartup()).toBe(false);
	});

	it('存量非布尔值回落默认关闭', () => {
		writeSnapshot({ editor: { extensions: { activateOnStartup: 1 } } });
		expect(getActivateOnStartup()).toBe(false);
	});

	it('写入开启后读回开启', () => {
		expect(setActivateOnStartup(true)).toBe(true);
		expect(getActivateOnStartup()).toBe(true);
		expect(ACTIVATE_ON_STARTUP_SETTING_PATH).toEqual(['editor', 'extensions', 'activateOnStartup']);
	});
});

describe('宿主设置聚合', () => {
	it('readHostSettings 聚合四个设置项（市场源取生效值）', () => {
		expect(readHostSettings()).toEqual({
			enabled: true,
			activateOnStartup: false,
			marketplaceUrl: DEFAULT_MARKETPLACE_URL,
			proposedApi: 'off',
		});
	});

	it('writeHostSettings 仅覆盖显式传入字段', () => {
		writeHostSettings({ activateOnStartup: true });
		expect(readHostSettings()).toEqual({
			enabled: true,
			activateOnStartup: true,
			marketplaceUrl: DEFAULT_MARKETPLACE_URL,
			proposedApi: 'off',
		});
	});

	it('写入不破坏同级设置（editor.fontSize 与其它 extensions 键保留）', () => {
		writeSnapshot({
			editor: { fontSize: 14, extensions: { marketplaceUrl: 'https://mirror.example.com' } },
			ui: { colorMode: 'dark' },
		});
		writeHostSettings({ enabled: false, activateOnStartup: true });

		const snapshot = readSnapshot();
		const editor = snapshot?.editor as Record<string, unknown> | undefined;
		const extensions = editor?.extensions as Record<string, unknown> | undefined;
		expect(extensions).toEqual({
			marketplaceUrl: 'https://mirror.example.com',
			enabled: false,
			activateOnStartup: true,
		});
		expect(editor?.fontSize).toBe(14);
		expect((snapshot?.ui as Record<string, unknown> | undefined)?.colorMode).toBe('dark');
	});

	it('扩展配置未写入时为空表，写入后按扩展分组读回', () => {
		expect(getExtensionConfiguration()).toEqual({});
		expect(setExtensionConfigurationValue('demo.demo-ext', 'demo.enabled', false)).toEqual({
			'demo.enabled': false,
		});
		expect(setExtensionConfigurationValue('demo.demo-ext', 'demo.count', 2)).toEqual({
			'demo.enabled': false,
			'demo.count': 2,
		});
		expect(getExtensionConfiguration()).toEqual({ 'demo.demo-ext': { 'demo.enabled': false, 'demo.count': 2 } });
		expect(EXTENSION_CONFIGURATION_SETTING_PATH).toEqual(['editor', 'extensions', 'configuration']);
	});

	it('扩展配置非 JSON 值（函数等）与结构异常一律被拒/回落（不污染设置快照）', () => {
		expect(() => setExtensionConfigurationValue('demo.demo-ext', 'demo.fn', () => 1)).toThrow(/JSON/);
		expect(() => setExtensionConfigurationValue('', 'demo.enabled', true)).toThrow(/缺少扩展 id/);

		writeSnapshot({ editor: { extensions: { configuration: 'nope' } } });
		expect(getExtensionConfiguration()).toEqual({});
	});

	it('扩展配置支持对象/数组/null 等 JSON 值（承载 VS Code 复杂配置项）', () => {
		expect(
			setExtensionConfigurationValue('demo.demo-ext', 'demo.list', ['typescript', 'python'])
		).toEqual({ 'demo.list': ['typescript', 'python'] });
		expect(
			setExtensionConfigurationValue('demo.demo-ext', 'demo.nested', { enabled: true, level: 2 })
		).toEqual({ 'demo.list': ['typescript', 'python'], 'demo.nested': { enabled: true, level: 2 } });
		expect(setExtensionConfigurationValue('demo.demo-ext', 'demo.nullable', null)).toEqual({
			'demo.list': ['typescript', 'python'],
			'demo.nested': { enabled: true, level: 2 },
			'demo.nullable': null,
		});
		expect(getExtensionConfiguration()).toEqual({
			'demo.demo-ext': {
				'demo.list': ['typescript', 'python'],
				'demo.nested': { enabled: true, level: 2 },
				'demo.nullable': null,
			},
		});
	});

	it('扩展配置写入不破坏同级设置与其它扩展配置', () => {
		writeSnapshot({
			editor: { fontSize: 13, extensions: { enabled: false, configuration: { 'other.ext': { 'x.y': 'z' } } } },
		});
		setExtensionConfigurationValue('demo.demo-ext', 'demo.enabled', true);

		const snapshot = readSnapshot();
		const editor = snapshot?.editor as Record<string, unknown> | undefined;
		expect(editor?.fontSize).toBe(13);
		const extensions = editor?.extensions as Record<string, unknown> | undefined;
		expect(extensions?.enabled).toBe(false);
		expect(extensions?.configuration).toEqual({
			'other.ext': { 'x.y': 'z' },
			'demo.demo-ext': { 'demo.enabled': true },
		});
	});

	it('批量配置写入一次提交多项且保留同类其他配置', () => {
		writeSnapshot({
			editor: { extensions: { configuration: { 'other.ext': { 'x.y': 'z' } } } },
		});
		const all = setExtensionConfigurationValues('demo.demo-ext', {
			'demo.enabled': true,
			'demo.cfg': { a: 1, b: [2, 3] },
		});
		expect(all).toEqual({
			'other.ext': { 'x.y': 'z' },
			'demo.demo-ext': { 'demo.enabled': true, 'demo.cfg': { a: 1, b: [2, 3] } },
		});
	});

	it('批量配置含非法值时整批拒绝，不留下半批已落盘数据', () => {
		writeSnapshot({ editor: { extensions: { configuration: { 'demo.demo-ext': { 'demo.a': 1 } } } } });
		expect(() =>
			setExtensionConfigurationValues('demo.demo-ext', {
				'demo.a': 2,
				'demo.bad': () => 1,
			})
		).toThrow(/JSON/);
		expect(getExtensionConfiguration()).toEqual({ 'demo.demo-ext': { 'demo.a': 1 } });
	});

	it('writeHostSettings 传入市场源时一并落盘并归一', () => {
		expect(writeHostSettings({ marketplaceUrl: 'https://mirror.example.com///' })).toEqual({
			enabled: true,
			activateOnStartup: false,
			marketplaceUrl: 'https://mirror.example.com',
			proposedApi: 'off',
		});
	});
});

describe('proposed API 放行策略', () => {
	it('未配置或非法值默认 off', () => {
		expect(getProposedApiPolicy()).toBe('off');
		writeSnapshot({ editor: { extensions: { proposedApi: 'weird' } } });
		expect(getProposedApiPolicy()).toBe('off');
	});

	it('写入 all 后读回 all，落盘路径正确', () => {
		expect(setProposedApiPolicy('all')).toBe('all');
		expect(getProposedApiPolicy()).toBe('all');
		const editor = readSnapshot()?.editor as Record<string, unknown> | undefined;
		expect((editor?.extensions as Record<string, unknown> | undefined)?.proposedApi).toBe('all');
		expect(PROPOSED_API_POLICY_SETTING_PATH).toEqual(['editor', 'extensions', 'proposedApi']);
	});

	it('setProposedApiPolicy 非法值归一为 off', () => {
		expect(setProposedApiPolicy('bogus' as never)).toBe('off');
	});
});
