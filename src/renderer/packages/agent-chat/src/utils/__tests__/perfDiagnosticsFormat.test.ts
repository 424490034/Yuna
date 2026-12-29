/**
 * 性能诊断格式化：小样本观察门槛（P95 <20 个样本）。
 */
import type {
	PerfWatchdogMetricView,
	PerfWatchdogRawSamplesView,
} from '../../types/perfWatchdogTypes';
import {
	buildRawSamplesCsv,
	buildRawSamplesFilename,
	buildRawSamplesJson,
	isSampleSufficient,
} from '../perfDiagnosticsFormat';

/** 构造最小指标视图 */
function createView(patch: Partial<PerfWatchdogMetricView>): PerfWatchdogMetricView {
	return {
		metric: 'rpc',
		count: 20,
		min: 0,
		max: 0,
		p50: 0,
		p95: 0,
		p99: 0,
		latest: 0,
		mode: 'p95',
		limit: 120,
		unit: 'ms',
		minSamples: 1,
		exceeded: false,
		suppressed: 0,
		lastAlertAt: null,
		...patch,
	};
}

describe('isSampleSufficient', () => {
	it('P95 指标样本数 <20 时为 false，>=20 为 true', () => {
		expect(isSampleSufficient(createView({ count: 19 }))).toBe(false);
		expect(isSampleSufficient(createView({ count: 20 }))).toBe(true);
	});

	it('优先使用快照给出的 sampleSufficient', () => {
		expect(isSampleSufficient(createView({ count: 100, sampleSufficient: false }))).toBe(false);
		expect(isSampleSufficient(createView({ count: 1, sampleSufficient: true }))).toBe(true);
	});

	it('latest 指标不套用 P95 的 20 样本门槛', () => {
		expect(isSampleSufficient(createView({ mode: 'latest', count: 1 }))).toBe(true);
	});
});

describe('原始采样导出', () => {
	const samples: PerfWatchdogRawSamplesView = {
		capturedAt: 1_700_000_000_000,
		metrics: { rpc: [10, 20] },
		dimensions: { 'rpc|routeGroup=computer': [30] },
	};

	it('JSON 导出保留原始结构', () => {
		expect(JSON.parse(buildRawSamplesJson(samples))).toEqual(samples);
	});

	it('CSV 导出包含表头与总览/分维样本行', () => {
		const csv = buildRawSamplesCsv(samples);
		const lines = csv.trimEnd().split('\n');
		expect(lines[0]).toBe('kind,key,index,value');
		expect(lines).toContain('metric,rpc,0,10');
		expect(lines).toContain('metric,rpc,1,20');
		expect(lines).toContain('dimension,rpc|routeGroup=computer,0,30');
	});

	it('导出文件名按时间戳生成', () => {
		expect(buildRawSamplesFilename(samples.capturedAt, 'json')).toMatch(
			/^perf-watchdog-\d{8}-\d{6}\.json$/,
		);
		expect(buildRawSamplesFilename(samples.capturedAt, 'csv')).toMatch(
			/^perf-watchdog-\d{8}-\d{6}\.csv$/,
		);
	});
});
