// info 消耗统计面板渲染单测：汇总/表格可见，统计关闭时整块隐藏
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { CostDashboardData } from '../../../../../../../../agent-chat/src/types/costDashboard';
import { CostDashboardPanel } from '../../../../../../../../agent-chat/src/components/settings/cost/CostDashboardPanel';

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
	weekly: [
		{
			currency: 'USD',
			bucketKey: '2026-01-05',
			startMs: new Date(2026, 0, 5, 0, 0, 0).getTime(),
			endMs: new Date(2026, 0, 12, 0, 0, 0).getTime(),
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			total: 1,
			tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
			turnCount: 1,
		},
	],
	monthly: [
		{
			currency: 'USD',
			bucketKey: '2026-01',
			startMs: new Date(2026, 0, 1, 0, 0, 0).getTime(),
			endMs: new Date(2026, 1, 1, 0, 0, 0).getTime(),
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
	byPurpose: [
		{
			currency: 'USD',
			purpose: 'turn',
			kind: 'turn',
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			total: 1,
			tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
			turnCount: 1,
		},
	],
	byKind: [
		{
			currency: 'USD',
			kind: 'turn',
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			total: 1,
			tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
			turnCount: 1,
		},
	],
	pricing: [
		{
			providerId: 'prov-a',
			modelId: 'gpt-x',
			currency: 'USD',
			inputPerMillion: 1,
			outputPerMillion: 2,
			cacheReadPerMillion: 0.1,
			cacheWritePerMillion: 0.5,
			source: 'settings',
		},
	],
	details: [],
	duplicatesSkipped: 0,
};

/** 可切换的 mock 数据源（jest.mock 工厂只读此引用） */
const mockDashboard = { current: data as CostDashboardData | null };
const mockRefresh = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/useCostDashboard', () => ({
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
		expect(screen.getByText('按用途')).toBeInTheDocument();
		expect(screen.getByText('主轮')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '按周' })).toBeInTheDocument();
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

	it('渲染本地模型网关用量分区', () => {
		mockDashboard.current = {
			...data,
			details: [
				{
					at: 1,
					modelId: 'glm-5',
					providerId: 'prov-a',
					threadId: '',
					mode: 'local-gateway',
					purpose: 'local-gateway',
					gatewayId: 'lmg-1',
					gatewayName: '测试网关',
					input: 1,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					total: 1,
					tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
				},
			],
		};
		render(
			<I18nProvider>
				<CostDashboardPanel period="month" onPeriodChange={jest.fn()} />
			</I18nProvider>
		);
		expect(screen.getByText('本地模型网关用量')).toBeInTheDocument();
		expect(screen.getByText('测试网关')).toBeInTheDocument();
	});
});
