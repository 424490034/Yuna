// info 消耗统计格式化单测：金额/token 缩写、日序列补零与 CSV
import type { CostDashboardData } from '../../../../../../../../agent-chat/src/types/costDashboard';
import {
	buildCostCsv,
	fillCostBuckets,
	fillCostDays,
	formatCostMoney,
	formatCostTokens,
	formatUnitPrice,
} from '../../../../../../../../agent-chat/src/components/settings/cost/costDashboardFormat';

/** 空 token 桶 */
const tokens = (total: number) => ({
	input: total,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	total,
});

/** 基准数据 */
const data: CostDashboardData = {
	ok: true,
	currency: 'USD',
	fromMs: new Date(2026, 0, 5, 0, 0, 0).getTime(),
	toMs: new Date(2026, 0, 7, 12, 0, 0).getTime(),
	totals: {
		currency: 'USD',
		input: 1,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		total: 1,
		tokens: tokens(1_000_000),
		turnCount: 1,
	},
	daily: [
		{
			currency: 'USD',
			dayKey: '2026-01-05',
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			total: 1,
			tokens: tokens(1_000_000),
			turnCount: 1,
		},
	],
	weekly: [],
	monthly: [],
	byModel: [],
	byProvider: [],
	byPurpose: [],
	byKind: [],
	pricing: [],
	duplicatesSkipped: 0,
	details: [
		{
			at: new Date(2026, 0, 5, 10, 0, 0).getTime(),
			modelId: 'gpt-x',
			providerId: 'prov-a',
			threadId: 't1',
			mode: 'agent',
			purpose: 'turn',
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			total: 1,
			tokens: tokens(1_000_000),
		},
	],
};

describe('costDashboardFormat', () => {
	it('金额按币种符号展示，小于一分显示占位', () => {
		expect(formatCostMoney(0, 'USD')).toBe('$0.00');
		expect(formatCostMoney(1.234, 'USD')).toBe('$1.23');
		expect(formatCostMoney(0.009, 'CNY')).toBe('<0.01');
		expect(formatCostMoney(2, 'CNY')).toBe('¥2.00');
	});

	it('token 缩写', () => {
		expect(formatCostTokens(999)).toBe('999');
		expect(formatCostTokens(1500)).toBe('1.5K');
		expect(formatCostTokens(2_000_000)).toBe('2M');
	});

	it('按日补零覆盖区间内每一天', () => {
		const rows = fillCostDays(
			data,
			new Date(2026, 0, 5, 0, 0, 0).getTime(),
			new Date(2026, 0, 7, 12, 0, 0).getTime()
		);
		expect(rows.map((row) => row.dayKey)).toEqual([
			'2026-01-05',
			'2026-01-06',
			'2026-01-07',
		]);
		expect(rows[0]?.total).toBe(1);
		expect(rows[1]?.total).toBe(0);
	});

	it('周/月桶补零并使用共享本地日历键', () => {
		const weekly = fillCostBuckets(
			data,
			new Date(2026, 0, 5, 0, 0, 0).getTime(),
			new Date(2026, 0, 20, 0, 0, 0).getTime(),
			'week'
		);
		expect(weekly.map((row) => row.bucketKey)).toEqual([
			'2026-01-05',
			'2026-01-12',
			'2026-01-19',
		]);
		const monthly = fillCostBuckets(
			data,
			new Date(2026, 0, 5, 0, 0, 0).getTime(),
			new Date(2026, 2, 1, 0, 0, 0).getTime(),
			'month'
		);
		expect(monthly.map((row) => row.bucketKey)).toEqual(['2026-01', '2026-02', '2026-03']);
	});

	it('单价展示去掉多余零', () => {
		expect(formatUnitPrice(1.5, 'USD')).toBe('$1.5');
		expect(formatUnitPrice(0, 'CNY')).toBe('¥0');
	});

	it('CSV 含币种与逐事件费用', () => {
		const csv = buildCostCsv(data, () => 'GPT-X', () => 'Acme');
		expect(csv.split('\n')).toHaveLength(2);
		expect(csv).toContain('currency');
		expect(csv).toContain('"GPT-X"');
		expect(csv).toContain('USD');
	});
});
