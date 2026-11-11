// info 消耗统计格式化单测：金额/token 缩写、日序列补零与 CSV
import type { CostDashboardData } from '../../../../types/costDashboard';
import {
	buildCostCsv,
	fillCostDays,
	formatCostMoney,
	formatCostTokens,
} from '../costDashboardFormat';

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
	byModel: [],
	byProvider: [],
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

	it('CSV 含币种与逐事件费用', () => {
		const csv = buildCostCsv(data, () => 'GPT-X', () => 'Acme');
		expect(csv.split('\n')).toHaveLength(2);
		expect(csv).toContain('currency');
		expect(csv).toContain('"GPT-X"');
		expect(csv).toContain('USD');
	});
});
