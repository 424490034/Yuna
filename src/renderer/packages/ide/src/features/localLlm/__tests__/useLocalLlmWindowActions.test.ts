/**
 * 本地模型窗口操作 hook：最大化状态回读、最小化与关闭通道。
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import {
	LOCAL_LLM_WINDOW_STATE_EVENT,
	readWindowMaximized,
	useLocalLlmWindowActions,
} from '../hooks/useLocalLlmWindowActions';

describe('readWindowMaximized', () => {
	it('只接受 ok 且包含布尔 maximized 的响应', () => {
		expect(readWindowMaximized({ ok: true, maximized: true })).toBe(true);
		expect(readWindowMaximized({ ok: false, maximized: true })).toBeNull();
		expect(readWindowMaximized({ ok: true, maximized: 'true' })).toBeNull();
		expect(readWindowMaximized(null)).toBeNull();
	});
});

describe('useLocalLlmWindowActions', () => {
	/** 测试用窗口管理桩 */
	const invoke = jest.fn(async (channel: string): Promise<unknown> => {
		if (channel === 'app:windowGetState') {
			return { ok: true, maximized: true };
		}
		if (channel === 'app:windowToggleMaximize') {
			return { ok: true, maximized: false };
		}
		return { ok: true };
	});

	beforeEach(() => {
		invoke.mockClear();
		window.yunaShell = { invoke } as unknown as Window['yunaShell'];
	});

	afterEach(() => {
		window.yunaShell = undefined;
	});

	it('切换最大化后同步状态，并能触发最小化与关闭', async () => {
		const { result } = renderHook(() => useLocalLlmWindowActions());
		act(() => result.current.refresh());
		await waitFor(() => expect(result.current.maximized).toBe(true));

		act(() => result.current.toggleMaximize());
		await waitFor(() => expect(result.current.maximized).toBe(false));
		expect(invoke).toHaveBeenCalledWith('app:windowToggleMaximize');

		act(() => result.current.minimize());
		await waitFor(() => expect(invoke).toHaveBeenCalledWith('app:windowMinimize'));

		act(() => result.current.close());
		await waitFor(() => expect(invoke).toHaveBeenCalledWith('app:windowClose'));
	});

	it('拖动双击通知后重新读取窗口状态', async () => {
		const { result } = renderHook(() => useLocalLlmWindowActions());
		await waitFor(() => expect(result.current.busy).toBe(false));
		act(() => {
			window.dispatchEvent(new Event(LOCAL_LLM_WINDOW_STATE_EVENT));
		});
		await waitFor(() => expect(result.current.maximized).toBe(true));
	});
});
