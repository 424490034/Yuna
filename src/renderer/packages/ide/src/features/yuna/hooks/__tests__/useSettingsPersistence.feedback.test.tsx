/**
 * useSettingsPersistence.feedback.test — 设置全量保存反馈契约测试。
 * 覆盖：成功 toast + 进行中状态复位 / 失败 toast / 保存中重复提交与重复关闭被节流。
 */
import { act, renderHook, waitFor } from '@testing-library/react';

import {
	useSettingsPersistence,
	type UseSettingsPersistenceParams,
} from '../useSettingsPersistence';

/** 构造 shell mock（窗口可用性探测固定返回不存在） */
function makeShell(invoke: jest.Mock): NonNullable<Window['yunaShell']> {
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 构造满足 hook 的最小参数集 */
function createParams(
	overrides: Partial<UseSettingsPersistenceParams> = {},
): UseSettingsPersistenceParams {
	return {
		shell: makeShell(jest.fn(async () => ({ ok: true, exists: false }))),
		setTransitionOrigin: jest.fn(),
		setColorMode: jest.fn(),
		setLayoutWindowAvailability: jest.fn(),
		workspace: null,
		setSettingsPageOpen: jest.fn(),
		locale: 'zh-CN',
		providerIdentity: {} as UseSettingsPersistenceParams['providerIdentity'],
		defaultModel: '',
		modelProviders: [],
		modelEntries: [],
		enabledModelIds: [],
		thinkingByModelId: {},
		speedByModelId: {},
		maxContextByModelId: {},
		multimodalByModelId: {},
		agentCustomization: {} as UseSettingsPersistenceParams['agentCustomization'],
		editorSettings: {} as UseSettingsPersistenceParams['editorSettings'],
		teamSettings: {} as UseSettingsPersistenceParams['teamSettings'],
		roleModelSettings: {} as UseSettingsPersistenceParams['roleModelSettings'],
		botIntegrations: [],
		setBotIntegrations: jest.fn(),
		ideMcpServers: [],
		mcpOverrides: {},
		colorMode: 'dark',
		appearanceSettings: {} as UseSettingsPersistenceParams['appearanceSettings'],
		layoutMode: 'agent',
		layoutPinnedBySurface: false,
		startupWindowPreference: 'system',
		chatAutoScrollEnabled: true,
		showTransientToast: jest.fn(),
		saveSuccessMessage: 'saved',
		saveFailureMessage: 'failed',
		...overrides,
	};
}

/** 设置写入调用次数 */
function settingsSetCallCount(invoke: jest.Mock): number {
	return invoke.mock.calls.filter((call) => call[0] === 'settings:set').length;
}

describe('useSettingsPersistence 保存反馈', () => {
	it('保存成功提示成功并复位进行中状态', async () => {
		const invoke = jest.fn(async (channel: string) =>
			channel === 'app:windowSurfaceStatus' ? { ok: true, exists: false } : { ok: true },
		);
		const showTransientToast = jest.fn();
		const { result } = renderHook(() =>
			useSettingsPersistence(
				createParams({ shell: makeShell(invoke), showTransientToast }),
			),
		);

		await act(async () => {
			await result.current.persistSettings();
		});

		expect(settingsSetCallCount(invoke)).toBe(1);
		expect(showTransientToast).toHaveBeenCalledWith(true, 'saved');
		expect(result.current.isPersistingSettings).toBe(false);
	});

	it('保存失败提示失败而非静默', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'app:windowSurfaceStatus') {
				return { ok: true, exists: false };
			}
			throw new Error('disk full');
		});
		const showTransientToast = jest.fn();
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const { result } = renderHook(() =>
			useSettingsPersistence(
				createParams({ shell: makeShell(invoke), showTransientToast }),
			),
		);

		await act(async () => {
			await result.current.persistSettings();
		});

		expect(showTransientToast).toHaveBeenCalledWith(false, 'failed');
		expect(result.current.isPersistingSettings).toBe(false);
		errorSpy.mockRestore();
	});

	it('保存进行中重复提交与重复关闭被节流', async () => {
		let resolveSet: (value: unknown) => void = () => undefined;
		const pendingSet = new Promise<unknown>((resolve) => {
			resolveSet = resolve;
		});
		const invoke = jest.fn((channel: string) => {
			if (channel === 'app:windowSurfaceStatus') {
				return Promise.resolve({ ok: true, exists: false });
			}
			return pendingSet;
		});
		const setSettingsPageOpen = jest.fn();
		const { result } = renderHook(() =>
			useSettingsPersistence(
				createParams({ shell: makeShell(invoke), setSettingsPageOpen }),
			),
		);

		let firstClose: Promise<void> = Promise.resolve();
		let secondClose: Promise<void> = Promise.resolve();
		await act(async () => {
			firstClose = result.current.closeSettingsPage();
			secondClose = result.current.closeSettingsPage();
			await secondClose;
			expect(settingsSetCallCount(invoke)).toBe(1);
			resolveSet({ ok: true });
			await firstClose;
		});

		await waitFor(() => expect(setSettingsPageOpen).toHaveBeenCalledTimes(1));
		expect(setSettingsPageOpen).toHaveBeenCalledWith(false);
	});
});
