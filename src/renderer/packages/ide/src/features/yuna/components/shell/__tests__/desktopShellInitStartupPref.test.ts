/**
 * desktopShellInitStartupPref.test.ts — 二次布局决策同口径优先并自愈缓存缺失
 */
import { runDesktopShellInit } from '../desktopShellInit';
import * as shellLayoutStorage from '../../../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import * as preferencesSettings from '../../../../../../../agent-chat/src/utils/preferencesSettings';

jest.mock('../../../../../../../agent-chat/src/utils/localStore', () => ({
	hydrateLocalStore: jest.fn(async () => undefined),
	writeLocal: jest.fn(),
	readLocal: jest.fn(() => null),
}));
jest.mock('../../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: jest.fn() }));
jest.mock('../../../utils/bootSplash', () => ({ hideBootSplash: jest.fn() }));
jest.mock('../../../../../../../agent-chat/src/utils/appearanceSettings', () => ({
	normalizeAppearanceSettings: jest.fn(() => ({})),
	appearanceToUiPatch: jest.fn(() => ({})),
}));
jest.mock('../../../../../../../agent-chat/src/utils/initialWindowTheme', () => ({
	readInitialWindowThemeSnapshot: jest.fn(() => null),
	readWindowThemeSearchString: jest.fn(() => ''),
}));
jest.mock('../../../../../../../agent-chat/src/utils/bootAnimRunner', () => ({
	readBootAnimPreference: jest.fn(() => ({
		disabled: false,
		animId: '',
		mode: 'simple',
		clipId: '',
		fitMode: 'cover',
	})),
	writeBootAnimPreference: jest.fn(),
}));
jest.mock('../../../../../../../agent-chat/src/utils/colorMode', () => ({
	readPrefersDark: jest.fn(() => false),
	readStoredColorMode: jest.fn(() => 'system'),
	resolveEffectiveScheme: jest.fn(() => 'light'),
	writeStoredColorMode: jest.fn(),
}));
jest.mock('../../../../../../../agent-chat/src/i18n', () => ({
	normalizeLocale: jest.fn(() => 'en'),
}));
// info 保留归一化真实实现，仅替换首帧本地读取（per-test 指定 LS 偏好）
jest.mock('../../../../../../../agent-chat/src/utils/preferencesSettings', () => {
	const actual = jest.requireActual('../../../../../../../agent-chat/src/utils/preferencesSettings');
	return { ...actual, readStartupWindowPreference: jest.fn(() => 'system') };
});
jest.mock('../../../../../../../agent-chat/src/components/shell/shellLayoutStorage', () => ({
	clampSidebarLayout: (left: number, right: number) => ({ left, right }),
	readSidebarLayout: () => ({ left: 300, right: 300 }),
	readStoredShellLayoutModeFromKey: jest.fn(() => 'editor'),
	syncDesktopShellLayoutMode: jest.fn(),
	syncDesktopSidebarLayout: jest.fn(),
	writeStoredShellLayoutMode: jest.fn(),
}));

/** settings:get 返回快照（仅声明本用例关注字段） */
type SettingsGetResult = {
	language?: string;
	preferences?: { startupWindow?: unknown };
	ui?: Record<string, unknown>;
};

/** 首启上下文类型（由 runDesktopShellInit 入参推导） */
type DesktopShellInitContext = Parameters<typeof runDesktopShellInit>[0];

/** 构造带指定 settings 快照的 shell 桩 */
function createShell(settings: SettingsGetResult): NonNullable<Window['yunaShell']> {
	const invoke = jest.fn(async (channel: string) => {
		switch (channel) {
			case 'yuna-shell:ping':
				return { ok: true, message: 'ok' };
			case 'workspace:get':
				return { root: null };
			case 'app:getPaths':
				return { home: '/home' };
			case 'settings:get':
				return settings;
			case 'mcp:getServers':
				return { servers: [] };
			case 'mcp:getStatuses':
				return { statuses: [] };
			default:
				return undefined;
		}
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 构造完整的首启上下文（测试驱动） */
function createContext(options: {
	settings: SettingsGetResult;
	layoutPinnedBySurface?: boolean;
}): { ctx: DesktopShellInitContext; setLayoutMode: jest.Mock } {
	const setLayoutMode = jest.fn();
	const ctx: DesktopShellInitContext = {
		shell: createShell(options.settings),
		t: (key: string) => key,
		layoutPinnedBySurface: options.layoutPinnedBySurface ?? false,
		shellLayoutStorageKey: 'test:layout-mode',
		sidebarLayoutStorageKey: 'test:sidebar',
		refreshThreads: async () => null,
		refreshGit: jest.fn(),
		setLocale: jest.fn(),
		setIpcOk: jest.fn(),
		setWorkspace: jest.fn(),
		setHomePath: jest.fn(),
		setRailWidths: jest.fn(),
		setLayoutMode,
		applyLoadedSettings: jest.fn(),
		setColorMode: jest.fn(),
		setAppearanceSettings: jest.fn(),
		setMcpServers: jest.fn(),
		setMcpStatuses: jest.fn(),
	};
	return { ctx, setLayoutMode };
}

/** 指定首帧本地读取的偏好值 */
function stubLocalStartupPref(value: preferencesSettings.StartupWindowPreference): void {
	jest.mocked(preferencesSettings.readStartupWindowPreference).mockReturnValue(value);
}

describe('桌面壳首启二次布局决策同源优先', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.mocked(shellLayoutStorage.readStoredShellLayoutModeFromKey).mockReturnValue('editor');
		stubLocalStartupPref('system');
	});

	it('本地显式偏好 agent 时不被设置副本 editor 覆盖', async () => {
		// info LS 显式偏好优先：服务端 stale 副本不得覆盖首帧已定布局
		stubLocalStartupPref('agent');
		const { ctx, setLayoutMode } = createContext({
			settings: { preferences: { startupWindow: 'editor' } },
		});
		await runDesktopShellInit(ctx);
		expect(setLayoutMode).toHaveBeenCalledWith('agent');
		expect(setLayoutMode).not.toHaveBeenCalledWith('editor');
		expect(jest.mocked(shellLayoutStorage.writeStoredShellLayoutMode)).toHaveBeenCalledWith(
			'agent',
			'test:layout-mode'
		);
	});

	it('本地缓存缺失（system）时采用设置存储的显式偏好', async () => {
		// info 缓存缺失自愈：LS 未定时采用服务端显式偏好
		const { ctx, setLayoutMode } = createContext({
			settings: { preferences: { startupWindow: 'editor' } },
		});
		await runDesktopShellInit(ctx);
		expect(setLayoutMode).toHaveBeenCalledWith('editor');
		expect(jest.mocked(shellLayoutStorage.writeStoredShellLayoutMode)).toHaveBeenCalledWith(
			'editor',
			'test:layout-mode'
		);
		expect(jest.mocked(shellLayoutStorage.syncDesktopShellLayoutMode)).toHaveBeenCalledWith(
			ctx.shell,
			'editor'
		);
	});

	it('本地与服务端均未定（system）时跟随上次布局记录', async () => {
		// info 均未定：读本地布局记录（mock 返回 editor）并回写同步
		const { ctx, setLayoutMode } = createContext({
			settings: { preferences: { startupWindow: 'system' } },
		});
		await runDesktopShellInit(ctx);
		expect(jest.mocked(shellLayoutStorage.readStoredShellLayoutModeFromKey)).toHaveBeenCalledWith(
			'test:layout-mode'
		);
		expect(setLayoutMode).toHaveBeenCalledWith('editor');
	});

	it('surface 固定布局时不决策', async () => {
		stubLocalStartupPref('agent');
		const { ctx, setLayoutMode } = createContext({
			settings: { preferences: { startupWindow: 'editor' } },
			layoutPinnedBySurface: true,
		});
		await runDesktopShellInit(ctx);
		expect(setLayoutMode).not.toHaveBeenCalled();
		expect(jest.mocked(shellLayoutStorage.writeStoredShellLayoutMode)).not.toHaveBeenCalled();
		expect(jest.mocked(shellLayoutStorage.syncDesktopShellLayoutMode)).not.toHaveBeenCalled();
	});
});
