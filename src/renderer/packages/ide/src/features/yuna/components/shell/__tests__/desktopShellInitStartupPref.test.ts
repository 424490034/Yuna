/**
 * desktopShellInitStartupPref.test.ts — 二次布局决策不覆盖首帧已定偏好
 */
import { runDesktopShellInit } from '../desktopShellInit';
import * as shellLayoutStorage from '../shellLayoutStorage';

jest.mock('../../../utils/localStore', () => ({
	writeLocal: jest.fn(),
	readLocal: jest.fn(() => null),
}));
jest.mock('../../../utils/debugLog', () => ({ debugLog: jest.fn() }));
jest.mock('../../../utils/bootSplash', () => ({ hideBootSplash: jest.fn() }));
jest.mock('../../../utils/appearanceSettings', () => ({
	normalizeAppearanceSettings: jest.fn(() => ({})),
	appearanceToUiPatch: jest.fn(() => ({})),
}));
jest.mock('../../../utils/initialWindowTheme', () => ({
	readInitialWindowThemeSnapshot: jest.fn(() => null),
	readWindowThemeSearchString: jest.fn(() => ''),
}));
jest.mock('../../../utils/bootAnimRunner', () => ({
	readBootAnimPreference: jest.fn(() => ({
		disabled: false,
		animId: '',
		mode: 'simple',
		clipId: '',
		fitMode: 'cover',
	})),
	writeBootAnimPreference: jest.fn(),
}));
jest.mock('../../../utils/colorMode', () => ({
	readPrefersDark: jest.fn(() => false),
	readStoredColorMode: jest.fn(() => 'system'),
	resolveEffectiveScheme: jest.fn(() => 'light'),
	writeStoredColorMode: jest.fn(),
}));
jest.mock('../../../i18n', () => ({
	normalizeLocale: jest.fn(() => 'en'),
}));
jest.mock('../shellLayoutStorage', () => ({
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
	currentLayoutMode: DesktopShellInitContext['currentLayoutMode'];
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
		currentLayoutMode: options.currentLayoutMode,
	};
	return { ctx, setLayoutMode };
}

describe('桌面壳首启二次布局决策守卫', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.mocked(shellLayoutStorage.readStoredShellLayoutModeFromKey).mockReturnValue('editor');
	});

	it('首帧已定 agent 时二次决策不覆盖', async () => {
		// info settings 副本为分叉旧值 editor：首帧 agent 已按本地缓存定死，二次决策必须整体跳过
		const { ctx, setLayoutMode } = createContext({
			settings: { preferences: { startupWindow: 'editor' } },
			currentLayoutMode: 'agent',
		});
		await runDesktopShellInit(ctx);
		expect(setLayoutMode).not.toHaveBeenCalledWith('editor');
		expect(setLayoutMode).not.toHaveBeenCalled();
		expect(jest.mocked(shellLayoutStorage.writeStoredShellLayoutMode)).not.toHaveBeenCalled();
		expect(jest.mocked(shellLayoutStorage.syncDesktopShellLayoutMode)).not.toHaveBeenCalled();
	});

	it('首帧未固定且偏好 system 时按存储键决策', async () => {
		// info 首帧未固定（system）：二次决策读本地布局记录并回写同步
		const { ctx, setLayoutMode } = createContext({
			settings: { preferences: { startupWindow: 'system' } },
			currentLayoutMode: 'system',
		});
		await runDesktopShellInit(ctx);
		expect(jest.mocked(shellLayoutStorage.readStoredShellLayoutModeFromKey)).toHaveBeenCalledWith(
			'test:layout-mode'
		);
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

	it('surface 固定布局时不决策', async () => {
		const { ctx, setLayoutMode } = createContext({
			settings: { preferences: { startupWindow: 'editor' } },
			currentLayoutMode: 'agent',
			layoutPinnedBySurface: true,
		});
		await runDesktopShellInit(ctx);
		expect(setLayoutMode).not.toHaveBeenCalled();
		expect(jest.mocked(shellLayoutStorage.writeStoredShellLayoutMode)).not.toHaveBeenCalled();
		expect(jest.mocked(shellLayoutStorage.syncDesktopShellLayoutMode)).not.toHaveBeenCalled();
	});
});
