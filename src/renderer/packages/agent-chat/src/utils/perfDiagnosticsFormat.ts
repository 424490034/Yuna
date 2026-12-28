/** 性能诊断展示格式化工具（纯函数，便于复用与测试）。 */

import type { PerfWatchdogMetricView } from '../types/perfWatchdogTypes';

/** 分维最多展示行数（快照本身有界，此处再做展示上限） */
export const MAX_DIMENSION_ROWS = 32;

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
