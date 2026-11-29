/**
 * 主题引导单测：首帧快照落 DOM、无快照回落到存储配色、主题广播跟随、订阅者通知
 */
import type * as ThemeBootstrapModule from '../themeBootstrap';

/** IPC 主题广播监听收集器（测试内手动触发） */
let themeBroadcastHandlers: Array<(payload: unknown) => void> = [];

/** 最小 electron 桥接替身：只保留 ipcRenderer.on */
const installElectronBridge = (): void => {
	themeBroadcastHandlers = [];
	(window as unknown as { electron?: unknown }).electron = {
		ipcRenderer: {
			on: (channel: string, cb: (payload: unknown) => void) => {
				if (channel === 'yuna-shell:themeMode') {
					themeBroadcastHandlers.push(cb);
				}
				return () => undefined;
			},
		},
	};
};

/** 触发一次主题广播 */
const emitThemeBroadcast = (payload: unknown): void => {
	for (const cb of themeBroadcastHandlers) {
		cb(payload);
	}
};

describe('窗口主题引导', () => {
	/** 当前用例的模块实例（每例重载，隔离「广播只安装一次」的模块级标志） */
	let mod: typeof ThemeBootstrapModule;

	beforeEach(async () => {
		jest.resetModules();
		installElectronBridge();
		document.documentElement.removeAttribute('data-ui-style');
		document.documentElement.removeAttribute('data-color-scheme');
		mod = await import('../themeBootstrap');
	});

	afterEach(() => {
		delete (window as unknown as { electron?: unknown }).electron;
	});

	it('无 URL 快照时按配色模式落定根属性', async () => {
		await mod.bootstrapWindowTheme({ logTag: 'test-harness', hydrationBudgetMs: 50 });

		expect(document.documentElement.getAttribute('data-ui-style')).toBe('mac-codex');
		const scheme = document.documentElement.getAttribute('data-color-scheme');
		expect(scheme === 'dark' || scheme === 'light').toBe(true);
		const active = mod.readActiveWindowTheme();
		expect(active).not.toBeNull();
		expect(active?.effectiveScheme).toBe(scheme);
	});

	it('订阅者能收到首次落定与后续广播的主题状态', async () => {
		const seen: string[] = [];
		const unsubscribe = mod.subscribeWindowTheme((state) => {
			seen.push(state.effectiveScheme);
		});

		await mod.bootstrapWindowTheme({ logTag: 'test-harness', hydrationBudgetMs: 50 });
		const firstCount = seen.length;
		expect(firstCount).toBeGreaterThan(0);

		// info 主进程推送一次明确偏好：配色切到 light
		emitThemeBroadcast({ colorMode: 'light', ui: {} });
		expect(seen.length).toBe(firstCount + 1);
		expect(document.documentElement.getAttribute('data-color-scheme')).toBe('light');

		unsubscribe();
		// info 取消订阅后不再收到
		const afterUnsubscribe = seen.length;
		emitThemeBroadcast({ colorMode: 'dark', ui: {} });
		expect(seen.length).toBe(afterUnsubscribe);
		expect(document.documentElement.getAttribute('data-color-scheme')).toBe('dark');
	});
});
