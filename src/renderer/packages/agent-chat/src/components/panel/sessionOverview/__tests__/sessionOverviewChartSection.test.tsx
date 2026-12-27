import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from '../../../../i18n';
import type { SessionContextTimelinePoint } from '../../../../utils/sessionContextTimeline';
import { SessionOverviewChart } from '../SessionOverviewChart';

// jsdom 缺少 PointerEvent 时以 MouseEvent 承接指针事件坐标
if (typeof window !== 'undefined' && typeof window.PointerEvent === 'undefined') {
	Object.defineProperty(window, 'PointerEvent', { value: window.MouseEvent, configurable: true });
}

/** 翻译桩：必要字段做插值，其余返回 key */
const t: TFunction = ((key: string, params?: Record<string, unknown>) => {
	if (key === 'agent.sessionOverview.stepLabel') {
		return `Turn ${String(params?.turn ?? '')} · Step ${String(params?.step ?? '')}`;
	}
	if (key === 'agent.sessionOverview.tooltip.percentOfWindow') {
		return `${String(params?.percent ?? '')}% of window`;
	}
	if (key === 'agent.sessionOverview.tooltip.compactionBeforeAfter') {
		return `${String(params?.before ?? '')} → ${String(params?.after ?? '')} tokens`;
	}
	if (key === 'agent.sessionOverview.tooltip.compactionFreed') {
		return `freed ${String(params?.freed ?? '')} tokens`;
	}
	return key;
}) as TFunction;

/** 构造步骤点 */
function point(
	turn: number,
	step: number,
	promptTokens: number,
	deltaTokens: number | null,
	compaction?: { beforeTokens: number; afterTokens: number },
): SessionContextTimelinePoint {
	return {
		turn,
		step,
		promptTokens,
		deltaTokens,
		startedAt: 1700000000000,
		measuredAt: 1700000001000,
		usage: {
			inputTokens: promptTokens,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			outputTokens: 10,
			reasoningTokens: 2,
			totalTokens: null,
		},
		...(compaction ? { compaction } : {}),
	};
}

/** 构造测试数据 */
function points(): SessionContextTimelinePoint[] {
	return [
		point(1, 0, 100, null),
		point(1, 1, 200, 100),
		point(1, 2, 60, -140, { beforeTokens: 200, afterTokens: 60 }),
	];
}

/** 模拟非空图表尺寸，供指针横坐标命中 */
function mockChartRect(element: HTMLElement): void {
	element.getBoundingClientRect = () =>
		({
			left: 0,
			top: 0,
			width: 100,
			height: 64,
			right: 100,
			bottom: 64,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		}) as DOMRect;
}

describe('SessionOverviewChart', () => {
	it('渲染柱体与压缩点，鼠标移入显示完整浮层并在移出后收起', async () => {
		const { container } = render(
			<SessionOverviewChart
				t={t}
				mode="delta"
				points={points()}
				variant="compact"
				windowTokens={1000}
			/>,
		);
		const chart = screen.getByRole('img', { name: 'agent.sessionOverview.increments.aria' });
		expect(chart.querySelectorAll('rect')).toHaveLength(2);
		expect(chart.querySelectorAll('circle')).toHaveLength(1);
		mockChartRect(chart);
		fireEvent.pointerMove(chart, { clientX: 100, pointerType: 'mouse' });
		expect(await screen.findByText('60 (60) tokens · 6.0% of window')).toBeTruthy();
		expect(screen.getByText('200 → 60 tokens · freed 140 tokens')).toBeTruthy();
		expect(screen.getByText('-140 tokens')).toBeTruthy();
		fireEvent.pointerLeave(chart, { pointerType: 'mouse' });
		await waitFor(() => {
			expect(screen.queryByText('60 (60) tokens · 6.0% of window')).toBeNull();
		});
		expect(container.querySelector('.ref-session-overview-chart-shell')).not.toBeNull();
	});

	it('键盘聚焦与方向键切换柱子，Esc 清除浮层', () => {
		render(<SessionOverviewChart t={t} mode="delta" points={points()} windowTokens={1000} />);
		const chart = screen.getByRole('img', { name: 'agent.sessionOverview.increments.aria' });
		fireEvent.focus(chart);
		const descriptionId = chart.getAttribute('aria-describedby');
		expect(descriptionId).toBeTruthy();
		expect(document.getElementById(descriptionId ?? '')?.textContent).toContain('Turn 1 · Step 1');
		fireEvent.keyDown(chart, { key: 'End' });
		expect(document.getElementById(descriptionId ?? '')?.textContent).toContain('Turn 1 · Step 2');
		fireEvent.keyDown(chart, { key: 'Home' });
		expect(document.getElementById(descriptionId ?? '')?.textContent).toContain('Turn 1 · Step 1');
		fireEvent.keyDown(chart, { key: 'Escape' });
		expect(chart.getAttribute('aria-describedby')).toBeNull();
	});

	it('触屏点按显示浮层，点按图表外部收起', async () => {
		render(<SessionOverviewChart t={t} mode="total" points={points()} windowTokens={1000} />);
		const chart = screen.getByRole('img', { name: 'agent.sessionOverview.timeline.aria' });
		mockChartRect(chart);
		fireEvent.pointerDown(chart, { clientX: 100, pointerType: 'touch' });
		expect(await screen.findByText('60 (60) tokens · 6.0% of window')).toBeTruthy();
		fireEvent.pointerDown(document.body, { pointerType: 'touch' });
		await waitFor(() => {
			expect(chart.getAttribute('aria-describedby')).toBeNull();
		});
	});
});
