/** 性能看门狗快照 hook 测试：成功 / 明确错误 / 请求异常解析。 */

import { renderHook, waitFor } from '@testing-library/react';
import { usePerfWatchdogSnapshot } from '../../../../../../agent-chat/src/apis/perfWatchdog';
import type { PerfWatchdogSnapshotView } from '../../../../../../agent-chat/src/types/perfWatchdogTypes';
import { usePerfWatchdogDiagnostics } from '../../../../../../agent-chat/src/hooks/usePerfWatchdogDiagnostics';

jest.mock('../../../../../../agent-chat/src/apis/perfWatchdog', () => ({
	usePerfWatchdogSnapshot: jest.fn(),
}));

/** 被 mock 的快照 API */
const mockedUseSnapshot = usePerfWatchdogSnapshot as jest.MockedFunction<
	typeof usePerfWatchdogSnapshot
>;

/** 空快照样本 */
const EMPTY_SNAPSHOT: PerfWatchdogSnapshotView = {
	capturedAt: 1_000,
	cooldownMs: 300_000,
	metrics: {},
	dimensions: {},
	recentAlerts: [],
};

/** 注入快照请求实现 */
function mockRequest(request: jest.Mock): void {
	mockedUseSnapshot.mockReturnValue([
		{},
		request,
		jest.fn(),
	] as unknown as ReturnType<typeof usePerfWatchdogSnapshot>);
}

describe('usePerfWatchdogDiagnostics', () => {
	beforeEach(() => {
		mockedUseSnapshot.mockReset();
	});

	it('读取成功时写入快照并清空错误', async () => {
		const request = jest.fn().mockResolvedValue({
			data: { status: 'ok', snapshot: EMPTY_SNAPSHOT },
		});
		mockRequest(request);

		const { result } = renderHook(() => usePerfWatchdogDiagnostics());

		await waitFor(() => expect(result.current.snapshot).not.toBeNull());
		expect(result.current.error).toBeNull();
		expect(result.current.snapshot?.capturedAt).toBe(1_000);
	});

	it('返回 error 状态时展示明确错误并清空快照', async () => {
		const request = jest.fn().mockResolvedValue({
			data: { status: 'error', message: 'watchdog offline' },
		});
		mockRequest(request);

		const { result } = renderHook(() => usePerfWatchdogDiagnostics());

		await waitFor(() => expect(result.current.error).toBe('watchdog offline'));
		expect(result.current.snapshot).toBeNull();
	});

	it('请求异常时回退通用错误', async () => {
		const request = jest.fn().mockRejectedValue(new Error('network down'));
		mockRequest(request);

		const { result } = renderHook(() => usePerfWatchdogDiagnostics());

		await waitFor(() => expect(result.current.error).toBe('性能快照读取失败'));
		expect(result.current.snapshot).toBeNull();
	});
});
