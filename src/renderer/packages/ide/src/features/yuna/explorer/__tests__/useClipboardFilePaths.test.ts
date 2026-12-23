/**
 * useClipboardFilePaths 测试 — 读取成功返回路径；平台不支持或异常时返回空数组，
 * 仅在调用方提供提示通道与文案时上报失败（用户主动粘贴场景）。
 */

import { renderHook } from '@testing-library/react';
import { useRequest } from '../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest';
import { useClipboardFilePaths } from '../../../../../../agent-chat/src/explorer/useClipboardFilePaths';

jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest', () => ({
	useRequest: jest.fn(),
}));

/** useRequest 桩 */
const requestMock = useRequest as jest.MockedFunction<typeof useRequest>;

/** 请求执行桩 */
const fetchMock = jest.fn();

beforeEach(() => {
	jest.clearAllMocks();
	requestMock.mockReturnValue([{}, fetchMock, jest.fn()] as unknown as ReturnType<typeof useRequest>);
});

describe('useClipboardFilePaths', () => {
	it('读取成功返回路径列表', async () => {
		fetchMock.mockResolvedValue({ data: { ok: true, paths: ['D:/a.txt', 'D:/b.txt'] } });
		const notifyError = jest.fn();
		const { result } = renderHook(() =>
			useClipboardFilePaths({ notifyError, errorMessage: '读取失败' }),
		);
		await expect(result.current()).resolves.toEqual(['D:/a.txt', 'D:/b.txt']);
		expect(fetchMock).toHaveBeenCalledWith({ data: {} });
		expect(notifyError).not.toHaveBeenCalled();
	});

	it('响应缺省路径字段时返回空数组且不提示', async () => {
		fetchMock.mockResolvedValue({ data: { ok: true } });
		const notifyError = jest.fn();
		const { result } = renderHook(() =>
			useClipboardFilePaths({ notifyError, errorMessage: '读取失败' }),
		);
		await expect(result.current()).resolves.toEqual([]);
		expect(notifyError).not.toHaveBeenCalled();
	});

	it('平台不支持（ok=false）返回空数组并提示', async () => {
		fetchMock.mockResolvedValue({ data: { ok: false } });
		const notifyError = jest.fn();
		const { result } = renderHook(() =>
			useClipboardFilePaths({ notifyError, errorMessage: '读取失败' }),
		);
		await expect(result.current()).resolves.toEqual([]);
		expect(notifyError).toHaveBeenCalledWith('读取失败');
	});

	it('读取异常返回空数组并提示', async () => {
		fetchMock.mockRejectedValue(new Error('boom'));
		const notifyError = jest.fn();
		const { result } = renderHook(() =>
			useClipboardFilePaths({ notifyError, errorMessage: '读取失败' }),
		);
		await expect(result.current()).resolves.toEqual([]);
		expect(notifyError).toHaveBeenCalledWith('读取失败');
	});

	it('未提供提示通道时失败静默返回空数组', async () => {
		fetchMock.mockRejectedValue(new Error('boom'));
		const { result } = renderHook(() => useClipboardFilePaths());
		await expect(result.current()).resolves.toEqual([]);
	});
});
