/** 性能诊断展示格式化工具（纯函数，便于复用与测试）。 */

import type {
	PerfWatchdogMetricView,
	PerfWatchdogRawSamplesView,
} from '../types/perfWatchdogTypes';

/** 分维最多展示行数（快照本身有界，此处再做展示上限） */
export const MAX_DIMENSION_ROWS = 32;

/** P95 指标最小观察样本数（与主进程 PERF_P95_OBSERVATION_MIN_SAMPLES 同值） */
export const P95_OBSERVATION_MIN_SAMPLES = 20;

/** 指标名到文案键映射 */
export const METRIC_LABEL_KEYS: Record<string, string> = {
	startup: 'settings.diagnostics.perfMetric.startup',
	rpc: 'settings.diagnostics.perfMetric.rpc',
	index: 'settings.diagnostics.perfMetric.index',
	lsp: 'settings.diagnostics.perfMetric.lsp',
	heap: 'settings.diagnostics.perfMetric.heap',
	handles: 'settings.diagnostics.perfMetric.handles',
	eventloop: 'settings.diagnostics.perfMetric.eventloop',
	rendererHeap: 'settings.diagnostics.perfMetric.rendererHeap',
	rendererNodes: 'settings.diagnostics.perfMetric.rendererNodes',
};

/** 字节量人性化展示 */
export function formatBytes(value: number): string {
	if (!Number.isFinite(value) || value <= 0) {
		return '0 B';
	}
	if (value < 1024) {
		return `${value} B`;
	}
	if (value < 1024 * 1024) {
		return `${(value / 1024).toFixed(1)} KB`;
	}
	return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/** 按单位格式化指标值 */
export function formatMetricValue(value: number, unit: PerfWatchdogMetricView['unit']): string {
	if (!Number.isFinite(value)) {
		return '—';
	}
	if (unit === 'bytes') {
		return formatBytes(value);
	}
	if (unit === 'ms') {
		return `${Math.round(value)} ms`;
	}
	return String(value);
}

/** 计算实际参与判定的值 */
export function observedValue(row: PerfWatchdogMetricView): number {
	return row.mode === 'p95' ? row.p95 : row.latest;
}

/** 计算使用率（观测值 / 阈值） */
export function usageRatio(row: PerfWatchdogMetricView): number {
	const limit = row.limit > 0 ? row.limit : 1;
	return observedValue(row) / limit;
}

/** 样本数是否达到观察门槛（快照字段缺失时按同口径兜底） */
export function isSampleSufficient(row: PerfWatchdogMetricView): boolean {
	if (row.sampleSufficient !== undefined) {
		return row.sampleSufficient;
	}
	if (row.mode !== 'p95') {
		return row.count >= Math.max(1, row.minSamples);
	}
	return row.count >= Math.max(row.minSamples, P95_OBSERVATION_MIN_SAMPLES);
}

/** 数据条档位（1~5，超限归入最高档） */
export function meterLevel(row: PerfWatchdogMetricView): number {
	const ratio = usageRatio(row);
	if (ratio >= 1) {
		return 5;
	}
	if (ratio >= 0.8) {
		return 4;
	}
	if (ratio >= 0.5) {
		return 3;
	}
	if (ratio >= 0.2) {
		return 2;
	}
	return 1;
}

/** 格式化时间戳 */
export function formatTime(value: number): string {
	if (!Number.isFinite(value) || value <= 0) {
		return '—';
	}
	return new Date(value).toLocaleTimeString();
}

/** CSV 单元格转义（逗号 / 引号 / 换行） */
function escapeCsvCell(value: string): string {
	if (/[",\n\r]/.test(value)) {
		return `"${value.replace(/"/g, '""')}"`;
	}
	return value;
}

/** 构造原始采样 JSON（按写入顺序的有界窗口样本） */
export function buildRawSamplesJson(samples: PerfWatchdogRawSamplesView): string {
	return JSON.stringify(samples, null, 2);
}

/** 构造原始采样 CSV：每行 kind,key,index,value */
export function buildRawSamplesCsv(samples: PerfWatchdogRawSamplesView): string {
	const lines = ['kind,key,index,value'];
	for (const [metric, values] of Object.entries(samples.metrics)) {
		values.forEach((value, index) => {
			lines.push(`metric,${escapeCsvCell(metric)},${index},${value}`);
		});
	}
	for (const [key, values] of Object.entries(samples.dimensions)) {
		values.forEach((value, index) => {
			lines.push(`dimension,${escapeCsvCell(key)},${index},${value}`);
		});
	}
	return `${lines.join('\n')}\n`;
}

/** 构造导出文件名：perf-watchdog-<YYYYMMDD-HHmmss>.<ext> */
export function buildRawSamplesFilename(
	capturedAt: number,
	extension: 'json' | 'csv',
): string {
	const date = new Date(Number.isFinite(capturedAt) ? capturedAt : Date.now());
	const pad = (value: number): string => String(value).padStart(2, '0');
	const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
		date.getHours(),
	)}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
	return `perf-watchdog-${stamp}.${extension}`;
}
