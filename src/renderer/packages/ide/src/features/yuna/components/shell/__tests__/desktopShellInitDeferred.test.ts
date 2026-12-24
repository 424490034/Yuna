/**
 * desktopShellInit 非关键水合延后测试：首帧先隐藏启动屏，线程/Git/MCP 空闲期再拉取。
 */
import { runDesktopShellInit } from '../desktopShellInit';
import * as bootSplash from '../../../utils/bootSplash';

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
jest.mock('../../../../../../../agent-chat/src/utils/preferencesSettings', () => {
	const actual = jest.requireActual('../../../../../../../agent-chat/src/utils/preferencesSettings');
	return { ...actual, readStartupWindowPreference: jest.fn(() => 'system') };
});
jest.mock('../../../../../../../agent-chat/src/components/shell/shellLayoutStorage', () => ({
	clampSidebarLayout: (left: number, right: number) => ({ left, right }),
	readSidebarLayout: () => ({ left: 300, right: 300 }),
	readStoredShellLayoutModeFromKey: jest.fn(() => 'agent'),
	syncDesktopShellLayoutMode: jest.fn(),
	syncDesktopSidebarLayout: jest.fn(),
	writeStoredShellLayoutMode: jest.fn(),
}));

/** 首启上下文类型（由 runDesktopShellInit 入参推导） */
type DesktopShellInitContext = Parameters<typeof runDesktopShellInit>[0];

/** 构造记录调用顺序的上下文 */
const createContext = (events: string[]): DesktopShellInitContext => {
	const shell = {
		invoke: jest.fn(async (channel: string) => {
			if (channel === 'yuna-shell:ping') {
				return { ok: true, message: 'ok' };
			}
			if (channel === 'workspace:get') {
				return { root: null };
			}
			if (channel === 'app:getPaths') {
				return { home: '/home' };
			}
			if (channel === 'settings:get') {
				return { language: 'en', ui: {}, preferences: {} };
			}
			if (channel === 'mcp:getServers') {
				events.push('mcp:getServers');
				return { servers: [] };
			}
			if (channel === 'mcp:getStatuses') {
				events.push('mcp:getStatuses');
				return { statuses: [] };
			}
			return undefined;
		}),
	} as unknown as NonNullable<Window['yunaShell']>;
	return {
		shell,
		t: (key: string) => key,
		layoutPinnedBySurface: false,
		shellLayoutStorageKey: 'test:layout-mode',
		sidebarLayoutStorageKey: 'test:sidebar',
		refreshThreads: async () => {
			events.push('threads');
			return null;
		},
		refreshGit: () => {
			events.push('git');
		},
		setLocale: jest.fn(),
		setIpcOk: jest.fn(),
		setWorkspace: jest.fn(),
		setHomePath: jest.fn(),
		setRailWidths: jest.fn(),
		setLayoutMode: jest.fn(),
		applyLoadedSettings: jest.fn(),
		setColorMode: jest.fn(),
		setAppearanceSettings: jest.fn(),
		setMcpServers: jest.fn(),
		setMcpStatuses: jest.fn(),
	};
};

/** 刷新微任务队列，等待延后异步体完成 */
const flushMicrotasks = async (): Promise<void> => {
	for (let i = 0; i < 8; i += 1) {
		await Promise.resolve();
	}
};

describe('桌面壳非关键水合延后', () => {
	/** 捕获到的空闲回调 */
	let idleCallbacks: Array<() => void> = [];
	/** 保存原始 requestIdleCallback */
	const originalIdleCallback = globalThis.requestIdleCallback;

	beforeEach(() => {
		idleCallbacks = [];
		Object.defineProperty(globalThis, 'requestIdleCallback', {
			configurable: true,
			writable: true,
			value: (callback: () => void) => {
				idleCallbacks.push(callback);
				return idleCallbacks.length;
			},
		});
	});

	afterEach(() => {
		jest.clearAllMocks();
		if (originalIdleCallback) {
			Object.defineProperty(globalThis, 'requestIdleCallback', {
				configurable: true,
				writable: true,
				value: originalIdleCallback,
			});
		} else {
			Reflect.deleteProperty(globalThis, 'requestIdleCallback');
		}
	});

	it('先隐藏启动屏，线程/Git/MCP 在空闲期再拉取', async () => {
		/** 调用顺序记录 */
		const events: string[] = [];
		jest.mocked(bootSplash.hideBootSplash).mockImplementation(() => {
			events.push('hide');
		});
		await runDesktopShellInit(createContext(events));

		expect(events).toContain('hide');
		expect(events).not.toContain('threads');
		expect(events).not.toContain('git');
		expect(events).not.toContain('mcp:getServers');
		expect(idleCallbacks).toHaveLength(1);

		idleCallbacks[0]();
		await flushMicrotasks();
		expect(events.indexOf('hide')).toBeLessThan(events.indexOf('threads'));
		expect(events.indexOf('hide')).toBeLessThan(events.indexOf('git'));
		expect(events.indexOf('hide')).toBeLessThan(events.indexOf('mcp:getServers'));
	});
});
