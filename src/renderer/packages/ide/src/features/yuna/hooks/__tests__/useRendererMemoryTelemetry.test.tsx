/**
 * useRendererMemoryTelemetry 单测 — 渲染进程内存遥测上报：
 * 首帧延迟 5s 上报、之后每 30s 一帧（sequence 递增）、卸载清理定时器、
 * 无 electron IPC 静默跳过、堆信息缺失返回 null。
 */

import { act, renderHook } from '@testing-library/react';
import {
	RENDERER_MEMORY_FIRST_REPORT_DELAY_MS,
	RENDERER_MEMORY_REPORT_INTERVAL_MS,
	buildRendererMemoryReport,
	useRendererMemoryTelemetry,
} from '../useRendererMemoryTelemetry';
import { IpcMainKey } from '../../../../../../../../main/consts';

/** 写入 performance.memory 桩（jsdom 默认无此属性） */
function setPerformanceMemory(value: unknown): void {
	Object.defineProperty(performance, 'memory', { value, configurable: true, writable: true });
}

describe('useRendererMemoryTelemetry', () => {
	const originalMemory = Object.getOwnPropertyDescriptor(performance, 'memory');
	/** 收集 IPC 上报调用 */
	let invokeMessage: jest.Mock;

	beforeEach(() => {
		jest.useFakeTimers();
		invokeMessage = jest.fn().mockResolvedValue({ ok: true });
		(window as unknown as { electron: unknown }).electron = {
			ipcRenderer: { invokeMessage },
		};
		setPerformanceMemory({ usedJSHeapSize: 100_000_000, totalJSHeapSize: 200_000_000, jsHeapSizeLimit: 8_589_934_592 });
	});

	afterEach(() => {
		jest.useRealTimers();
		delete (window as unknown as { electron?: unknown }).electron;
		if (originalMemory) {
			Object.defineProperty(performance, 'memory', originalMemory);
		} else {
			Reflect.deleteProperty(performance, 'memory');
		}
	});

	it('首帧延迟 5s 上报，之后每 30s 一帧且 sequence 递增', async () => {
		renderHook(() => useRendererMemoryTelemetry());
		expect(invokeMessage).not.toHaveBeenCalled();
		await act(async () => {
			jest.advanceTimersByTime(RENDERER_MEMORY_FIRST_REPORT_DELAY_MS);
		});
		expect(invokeMessage).toHaveBeenCalledTimes(1);
		const [channel, args] = invokeMessage.mock.calls[0] as [string, unknown[]];
		expect(channel).toBe(IpcMainKey.RendererMemoryReport);
		const first = args[0] as { sequence: number; heapUsedBytes: number; domNodes: number };
		expect(first.sequence).toBe(1);
		expect(first.heapUsedBytes).toBe(100_000_000);
		expect(first.domNodes).toBeGreaterThan(0);
		await act(async () => {
			jest.advanceTimersByTime(RENDERER_MEMORY_REPORT_INTERVAL_MS);
		});
		expect(invokeMessage).toHaveBeenCalledTimes(2);
		expect((invokeMessage.mock.calls[1][1][0] as { sequence: number }).sequence).toBe(2);
	});

	it('卸载清理定时器：不再上报', async () => {
		const { unmount } = renderHook(() => useRendererMemoryTelemetry());
		await act(async () => {
			jest.advanceTimersByTime(RENDERER_MEMORY_FIRST_REPORT_DELAY_MS);
		});
		expect(invokeMessage).toHaveBeenCalledTimes(1);
		unmount();
		await act(async () => {
			jest.advanceTimersByTime(RENDERER_MEMORY_REPORT_INTERVAL_MS * 3);
		});
		expect(invokeMessage).toHaveBeenCalledTimes(1);
	});

	it('无 electron IPC 时静默跳过（不注册定时器）', async () => {
		delete (window as unknown as { electron?: unknown }).electron;
		renderHook(() => useRendererMemoryTelemetry());
		await act(async () => {
			jest.advanceTimersByTime(RENDERER_MEMORY_REPORT_INTERVAL_MS * 2);
		});
		expect(invokeMessage).not.toHaveBeenCalled();
	});

	it('堆信息不可用时 buildRendererMemoryReport 返回 null', () => {
		setPerformanceMemory(undefined);
		expect(buildRendererMemoryReport(1)).toBeNull();
		setPerformanceMemory({ usedJSHeapSize: 123, totalJSHeapSize: 200, jsHeapSizeLimit: 1000 });
		expect(buildRendererMemoryReport(2)).toMatchObject({ sequence: 2, heapUsedBytes: 123, heapLimitBytes: 1000 });
	});
});
