// info 消耗统计面板渲染单测：汇总/表格可见，统计关闭时整块隐藏
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../i18n';
import type { CostDashboardData } from '../../../../types/costDashboard';
import { CostDashboardPanel } from '../CostDashboardPanel';

/** 面板数据夹具 */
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
		tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
		turnCount: 2,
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
			tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
			turnCount: 1,
		},
	],
	byModel: [
		{
			currency: 'USD',
			providerId: 'prov-a',
			modelId: 'gpt-x',
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			total: 1,
			tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
			turnCount: 1,
		},
	],
	byProvider: [
		{
			currency: 'USD',
			providerId: 'prov-a',
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			total: 1,
			tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
			turnCount: 1,
		},
	],
	details: [],
};

/** 可切换的 mock 数据源（jest.mock 工厂只读此引用） */
const mockDashboard = { current: data as CostDashboardData | null };
const mockRefresh = jest.fn();

jest.mock('../../../../hooks/useCostDashboard', () => ({
	useCostDashboard: () => ({ data: mockDashboard.current, loading: false, refresh: mockRefresh }),
}));

describe('CostDashboardPanel', () => {
	beforeEach(() => {
		mockDashboard.current = data;
	});

	it('渲染汇总、趋势与汇总表', () => {
		render(
			<I18nProvider>
				<CostDashboardPanel period="month" onPeriodChange={jest.fn()} />
			</I18nProvider>
		);
		expect(screen.getByText('消耗统计')).toBeInTheDocument();
		expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0);
		expect(screen.getByText('按模型')).toBeInTheDocument();
		expect(screen.getByText('按提供商')).toBeInTheDocument();
		expect(screen.getByText('导出 CSV')).toBeInTheDocument();
	});

	it('统计关闭（data 为空）时不渲染区块', () => {
		mockDashboard.current = null;
		const { container } = render(
			<I18nProvider>
				<CostDashboardPanel period="month" onPeriodChange={jest.fn()} />
			</I18nProvider>
		);
		expect(container.querySelectorAll('.ref-cost-panel')).toHaveLength(0);
	});
});
