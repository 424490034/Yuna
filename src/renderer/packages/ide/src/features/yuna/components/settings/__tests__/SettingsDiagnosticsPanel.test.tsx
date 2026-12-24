/** 诊断面板性能快照测试：空态 / 错误态 / 数据态 / 刷新交互。 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type {
	PerfWatchdogDimensionView,
	PerfWatchdogMetricView,
	PerfWatchdogSnapshotView,
} from '../../../../../../../agent-chat/src/types/perfWatchdogTypes';
import { SettingsDiagnosticsPanel } from '../../../../../../../agent-chat/src/components/settings/SettingsDiagnosticsPanel';

/** 可切换的快照状态 */
const mockState = jest.fn();

jest.mock('../../../../../../../agent-chat/src/hooks/usePerfWatchdogDiagnostics', () => ({
	usePerfWatchdogDiagnostics: () => mockState(),
}));

/** 构造指标视图 */
function makeMetric(patch: Partial<PerfWatchdogMetricView>): PerfWatchdogMetricView {
	return {
		metric: 'rpc',
		count: 0,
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

/** 构造维度视图 */
function makeDimension(patch: Partial<PerfWatchdogDimensionView>): PerfWatchdogDimensionView {
	return {
		...makeMetric({}),
		dimension: 'rpc|routeGroup=common|ioClass=download|stream=0',
		labels: {},
		...patch,
	};
}

/** 构造空快照 */
function makeEmptySnapshot(): PerfWatchdogSnapshotView {
	return {
		capturedAt: 1_000,
		cooldownMs: 300_000,
		metrics: { rpc: makeMetric({ count: 0 }) },
		dimensions: {},
		recentAlerts: [],
	};
}

/** 渲染面板 */
function renderPanel(): void {
	render(
		<I18nProvider>
			<SettingsDiagnosticsPanel shell={null} />
		</I18nProvider>,
	);
}

describe('SettingsDiagnosticsPanel 性能快照', () => {
	beforeEach(() => {
		mockState.mockReset();
	});

	it('无采样时展示空态而非假数据', () => {
		mockState.mockReturnValue({
			snapshot: makeEmptySnapshot(),
			loading: false,
			error: null,
			refresh: jest.fn(),
		});
		renderPanel();
		expect(screen.getByText('暂无性能采样数据。')).toBeInTheDocument();
		expect(screen.queryByText('总览')).not.toBeInTheDocument();
	});

	it('读取失败时展示明确错误', () => {
		mockState.mockReturnValue({
			snapshot: null,
			loading: false,
			error: 'watchdog offline',
			refresh: jest.fn(),
		});
		renderPanel();
		expect(screen.getByText(/watchdog offline/)).toBeInTheDocument();
	});

	it('有数据时展示总览与分维 P95/阈值/告警/抑制', () => {
		const snapshot: PerfWatchdogSnapshotView = {
			capturedAt: 2_000,
			cooldownMs: 300_000,
			metrics: {
				rpc: makeMetric({
					count: 3,
					p95: 150,
					latest: 150,
					exceeded: true,
					suppressed: 2,
					lastAlertAt: 1_500,
				}),
			},
			dimensions: {
				'rpc|routeGroup=common|ioClass=download|stream=0': makeDimension({
					count: 2,
					p95: 90_000,
					latest: 90_000,
					exceeded: true,
					suppressed: 1,
					lastAlertAt: 1_800,
				}),
			},
			recentAlerts: [
				{
					metric: 'rpc',
					dimension: 'rpc|routeGroup=common|ioClass=download|stream=0',
					mode: 'p95',
					severity: 'warn',
					value: 90_000,
					threshold: 60_000,
					p95: 90_000,
					latest: 90_000,
					unit: 'ms',
					sampleCount: 2,
					at: 1_800,
					suppressed: 1,
					message: '[perf-watchdog] rpc 下载超阈值',
				},
			],
		};
		mockState.mockReturnValue({
			snapshot,
			loading: false,
			error: null,
			refresh: jest.fn(),
		});
		renderPanel();

		expect(screen.getByText('总览')).toBeInTheDocument();
		expect(screen.getAllByText('RPC').length).toBeGreaterThan(0);
		expect(screen.getAllByText('150 ms').length).toBeGreaterThan(0);
		expect(screen.getAllByText('120 ms').length).toBeGreaterThan(0);
		expect(screen.getByText('分维')).toBeInTheDocument();
		expect(screen.getAllByText('告警').length).toBeGreaterThan(0);
		expect(screen.getByText('[perf-watchdog] rpc 下载超阈值')).toBeInTheDocument();
	});

	it('点击刷新触发快照重载', () => {
		const refresh = jest.fn();
		mockState.mockReturnValue({
			snapshot: makeEmptySnapshot(),
			loading: false,
			error: null,
			refresh,
		});
		renderPanel();
		fireEvent.click(screen.getByRole('button', { name: '刷新快照' }));
		expect(refresh).toHaveBeenCalledTimes(1);
	});
});
