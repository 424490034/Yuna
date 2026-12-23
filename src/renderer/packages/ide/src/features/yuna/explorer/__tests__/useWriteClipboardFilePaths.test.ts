/**
 * useWriteClipboardFilePaths 测试 — 空批次不请求；写入成功返回 true；
 * 平台不支持或异常返回 false（复制主流程不因跨窗口写入失败中断）。
 */

import { renderHook } from '@testing-library/react';
import { useRequest } from '../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest';
import { useWriteClipboardFilePaths } from '../../../../../../agent-chat/src/explorer/useWriteClipboardFilePaths';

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

describe('useWriteClipboardFilePaths', () => {
	it('空路径批次直接返回 false 且不发请求', async () => {
		const { result } = renderHook(() => useWriteClipboardFilePaths());
		await expect(result.current([])).resolves.toBe(false);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('写入成功返回 true 并携带路径批次', async () => {
		fetchMock.mockResolvedValue({ data: { ok: true } });
		const { result } = renderHook(() => useWriteClipboardFilePaths());
		await expect(result.current(['D:/a.txt'])).resolves.toBe(true);
		expect(fetchMock).toHaveBeenCalledWith({ data: { paths: ['D:/a.txt'] } });
	});

	it('响应 ok=false（平台不支持）返回 false', async () => {
		fetchMock.mockResolvedValue({ data: { ok: false } });
		const { result } = renderHook(() => useWriteClipboardFilePaths());
		await expect(result.current(['D:/a.txt'])).resolves.toBe(false);
	});

	it('写入异常返回 false', async () => {
		fetchMock.mockRejectedValue(new Error('boom'));
		const { result } = renderHook(() => useWriteClipboardFilePaths());
		await expect(result.current(['D:/a.txt'])).resolves.toBe(false);
	});
});
