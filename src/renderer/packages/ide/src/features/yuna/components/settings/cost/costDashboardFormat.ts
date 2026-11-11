// info 消耗统计展示格式化：金额、token 缩写、补零日序列与 CSV
import { priceCurrencySymbol, type PriceCurrency } from '../../../../../../../../../shared/ide/petPricing';
import { formatLocalDayKey, listLocalDayKeys } from '../../../../../../../../../shared/ide/usagePeriod';
import type {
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
