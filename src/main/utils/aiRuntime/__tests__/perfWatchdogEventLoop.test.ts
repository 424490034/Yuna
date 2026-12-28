/**
 * perfWatchdog eventloop 指标单测 — 看门狗消费事件循环延迟样本：
 * record('eventloop', v) 进 P95 窗口并按 200ms 阈值告警；
 * sampleRuntimeStats 附带 eventLoopDelayMs 时写入指标，缺省时跳过；
 * 快照 metrics 含 eventloop 键。
 */

import {
	PerfWatchdog,
	PERF_METRIC_NAMES,
	DEFAULT_PERF_THRESHOLDS,
	type PerfRuntimeSample,
} from '../perf/perfWatchdogCore';

/** 静默日志桩 */
const silentLogger = { warn: jest.fn() };

/** 构造运行时采样桩 */
function makeSampler(over: Partial<PerfRuntimeSample> = {}): () => PerfRuntimeSample {
	return jest.fn(() => ({ heapUsedBytes: 100, handleCount: 2, ...over }));
}

describe('perfWatchdog eventloop 指标', () => {
	it('指标清单含 eventloop 且默认阈值 200ms P95', () => {
		expect(PERF_METRIC_NAMES).toContain('eventloop');
		expect(DEFAULT_PERF_THRESHOLDS.eventloop).toMatchObject({ limit: 200, mode: 'p95', unit: 'ms' });
	});

	it('eventloop 样本进 P95 窗口并按阈值触发告警', () => {
		const watchdog = new PerfWatchdog({
			logger: silentLogger,
			thresholds: { eventloop: { limit: 200, mode: 'p95', minSamples: 1 } },
		});
		const evalOk = watchdog.record('eventloop', 10);
		expect(evalOk.exceeded).toBe(false);
		const evalBad = watchdog.record('eventloop', 900);
		expect(evalBad.exceeded).toBe(true);
		expect(watchdog.getSampleCount('eventloop')).toBe(2);
	});

	it('周期 tick 经 sampleEventLoop 注入 eventloop 样本，缺省注入不写指标', () => {
		const sampler = makeSampler();
		const watchdog = new PerfWatchdog({
			logger: silentLogger,
			sampleRuntime: sampler,
			// info 注入 42ms 事件循环延迟
			sampleEventLoop: () => 42,
			timers: {
				setInterval: (handler) => {
					void handler;
					return { unref: () => undefined };
				},
				clearInterval: () => undefined,
			},
		});
		// info start() 立即执行首个采样 tick
		watchdog.start();
		watchdog.stop();
		expect(watchdog.getSampleCount('eventloop')).toBe(1);
		expect(watchdog.getLatestValue('eventloop')).toBe(42);

		const watchdog2 = new PerfWatchdog({ logger: silentLogger, sampleRuntime: sampler });
		watchdog2.start();
		watchdog2.stop();
		expect(watchdog2.getSampleCount('eventloop')).toBe(0);
	});

	it('sampleEventLoop 返回 undefined 时 tick 跳过该指标，资源指标照常写入', () => {
		const sampler = makeSampler();
		const watchdog = new PerfWatchdog({
			logger: silentLogger,
			sampleRuntime: sampler,
			sampleEventLoop: () => undefined,
			timers: {
				setInterval: (handler) => {
					void handler;
					return { unref: () => undefined };
				},
				clearInterval: () => undefined,
			},
		});
		watchdog.start();
		watchdog.stop();
		expect(watchdog.getSampleCount('eventloop')).toBe(0);
		expect(watchdog.getSampleCount('heap')).toBe(1);
	});

	it('sampleRuntimeStats 附带 eventLoopDelayMs 的 runtime 样本照常写入指标', () => {
		const sampler = makeSampler({ eventLoopDelayMs: 42 });
		const watchdog = new PerfWatchdog({ logger: silentLogger, sampleRuntime: sampler });
		watchdog.sampleRuntimeStats();
		expect(watchdog.getSampleCount('eventloop')).toBe(1);
		expect(watchdog.getLatestValue('eventloop')).toBe(42);

		const samplerNoDelay = makeSampler();
		const watchdog2 = new PerfWatchdog({ logger: silentLogger, sampleRuntime: samplerNoDelay });
		watchdog2.sampleRuntimeStats();
		expect(watchdog2.getSampleCount('eventloop')).toBe(0);
	});

	it('快照 metrics 含 eventloop 键且未采样时 exceeded 为 false', () => {
		const watchdog = new PerfWatchdog({ logger: silentLogger });
		const snap = watchdog.snapshot();
		expect(snap.metrics.eventloop).toBeDefined();
		expect(snap.metrics.eventloop.exceeded).toBe(false);
	});
});
