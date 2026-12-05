// info 消耗统计展示格式化：金额、token 缩写、补零日序列与 CSV
import { priceCurrencySymbol, type PriceCurrency } from '../../../../../../../../../shared/ide/petPricing';
import {
	bucketRangeOf,
	formatLocalDayKey,
	listLocalDayKeys,
	listUsageBucketKeys,
	type UsageBucketGranularity,
} from '../../../../../../../../../shared/ide/usagePeriod';
import type {
	CostDashboardBucket,
	CostDashboardData,
	CostDashboardDay,
	CostDashboardDetailRow,
} from '../../../types/costDashboard';

/** 金额展示（0 显 0，小于 0.01 显 <0.01，其余 2 位小数） */
export function formatCostMoney(amount: number, currency: PriceCurrency): string {
	const symbol = priceCurrencySymbol(currency);
	if (!Number.isFinite(amount) || amount <= 0) {
		return `${symbol}0.00`;
	}
	if (amount < 0.01) {
		return '<0.01';
	}
	return `${symbol}${amount.toFixed(2)}`;
}

/** token 缩写（1.2K / 3.4M / 5.6B） */
export function formatCostTokens(value: number): string {
	if (!Number.isFinite(value) || value <= 0) {
		return '0';
	}
	if (value < 1000) {
		return String(Math.round(value));
	}
	if (value < 1_000_000) {
		return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
	}
	if (value < 1_000_000_000) {
		return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
	}
	return `${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
}

/** 按日补零（区间内每天一行，缺失日费用/token 记 0） */
export function fillCostDays(
	data: CostDashboardData,
	fromMs: number,
	toMs: number
): Array<CostDashboardDay & { dayLabel: string }> {
	const byDay = new Map(data.daily.map((row) => [row.dayKey, row]));
	return listLocalDayKeys(fromMs, toMs).map((dayKey) => {
		const row = byDay.get(dayKey);
		return {
			...(row ?? {
				currency: data.currency,
				dayKey,
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				total: 0,
				tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				turnCount: 0,
			}),
			dayLabel: dayKey.slice(5),
		};
	});
}

/** 单位单价展示（每百万 token，去掉尾部多余零） */
export function formatUnitPrice(amount: number, currency: PriceCurrency): string {
	if (!Number.isFinite(amount) || amount <= 0) {
		return `${priceCurrencySymbol(currency)}0`;
	}
	return `${priceCurrencySymbol(currency)}${amount.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`;
}

/** 由桶键还原本地桶范围（周键为周一日期，月键为 YYYY-MM） */
function bucketRangeFromKey(
	key: string,
	granularity: UsageBucketGranularity
): { startMs: number; endMs: number } {
	if (granularity === 'month') {
		const year = Number(key.slice(0, 4));
		const month = Number(key.slice(5, 7)) - 1;
		const start = new Date(year, month, 1, 0, 0, 0, 0);
		const range = bucketRangeOf(start.getTime(), 'month');
		return { startMs: range.startMs, endMs: range.endMs };
	}
	const year = Number(key.slice(0, 4));
	const month = Number(key.slice(5, 7)) - 1;
	const day = Number(key.slice(8, 10));
	const start = new Date(year, month, day, 0, 0, 0, 0);
	const range = bucketRangeOf(start.getTime(), granularity);
	return { startMs: range.startMs, endMs: range.endMs };
}

/** 周/月桶补齐（缺失桶补零，便于曲线连续） */
export function fillCostBuckets(
	data: CostDashboardData,
	fromMs: number,
	toMs: number,
	granularity: 'week' | 'month'
): Array<CostDashboardBucket & { bucketLabel: string }> {
	const source = granularity === 'week' ? data.weekly : data.monthly;
	const byKey = new Map(source.map((row) => [row.bucketKey, row]));
	return listUsageBucketKeys(fromMs, toMs, granularity).map((bucketKey) => {
		const row = byKey.get(bucketKey);
		const range = bucketRangeFromKey(bucketKey, granularity);
		return {
			...(row ?? {
				currency: data.currency,
				bucketKey,
				startMs: range.startMs,
				endMs: range.endMs,
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				total: 0,
				tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				turnCount: 0,
			}),
			bucketLabel: granularity === 'month' ? bucketKey : bucketKey.slice(5),
		};
	});
}

/** 当前本地日期键（CSV 文件名用） */
export function todayKey(): string {
	return formatLocalDayKey(new Date());
}

/** CSV 转义 */
function csvCell(value: string): string {
	return `"${value.replace(/"/g, '""')}"`;
}

/** 导出逐事件费用明细 CSV */
export function buildCostCsv(
	data: CostDashboardData,
	modelLabel: (row: CostDashboardDetailRow) => string,
	providerLabel: (row: CostDashboardDetailRow) => string
): string {
	const header = [
		'isoTime',
		'model',
		'provider',
		'threadId',
		'mode',
		'purpose',
		'gatewayId',
		'gatewayName',
		'currency',
		'inputTokens',
		'outputTokens',
		'cacheReadTokens',
		'cacheWriteTokens',
		'totalTokens',
		'inputCost',
		'outputCost',
		'cacheReadCost',
		'cacheWriteCost',
		'totalCost',
	];
	const lines = [header.join(',')];
	for (const row of data.details) {
		lines.push(
			[
				new Date(row.at).toISOString(),
				csvCell(modelLabel(row)),
				csvCell(providerLabel(row)),
				csvCell(row.threadId),
				csvCell(row.mode),
				csvCell(row.purpose),
				csvCell(row.gatewayId ?? ''),
				csvCell(row.gatewayName ?? ''),
				data.currency,
				String(row.tokens.input),
				String(row.tokens.output),
				String(row.tokens.cacheRead),
				String(row.tokens.cacheWrite),
				String(row.tokens.total),
				row.input.toFixed(6),
				row.output.toFixed(6),
				row.cacheRead.toFixed(6),
				row.cacheWrite.toFixed(6),
				row.total.toFixed(6),
			].join(',')
		);
	}
	return lines.join('\n');
}
