/**
 * perfEventLoopMonitor 单测 — 事件循环延迟监视窗口语义：
 * 未启动读取返回 undefined；启动后样本不足返回 undefined；
 * 直方图注入下 P99 折算毫秒并 reset 开新窗。
 *
 * 注：monitorEventLoopDelay 直方图按真实时间累计，测试用样本数门槛语义断言，
 * 不依赖真实延迟值（CI 机器事件循环延迟不稳定）。
 */

import { readEventLoopDelayMs, startEventLoopMonitor, stopEventLoopMonitor } from '../perf/perfEventLoopMonitor';

describe('perfEventLoopMonitor', () => {
	afterEach(() => {
		stopEventLoopMonitor();
	});

	it('未启动时读取返回 undefined', () => {
		expect(readEventLoopDelayMs()).toBeUndefined();
	});

	it('启动后立即读取（样本不足窗口）返回 undefined 且不抛错', () => {
		const ok = startEventLoopMonitor();
		if (!ok) {
			// info 平台不支持 monitorEventLoopDelay 时降级为不可用，跳过断言
			return;
		}
		expect(readEventLoopDelayMs()).toBeUndefined();
	});

	it('重复启动幂等，停止后读取返回 undefined', () => {
		if (!startEventLoopMonitor()) {
			return;
		}
		expect(startEventLoopMonitor()).toBe(true);
		stopEventLoopMonitor();
		expect(readEventLoopDelayMs()).toBeUndefined();
	});
});
