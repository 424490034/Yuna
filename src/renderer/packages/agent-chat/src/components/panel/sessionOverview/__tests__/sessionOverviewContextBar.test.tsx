import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from '../../../../i18n';
import type { SessionContextUsageView } from '../../../../utils/sessionContextTimeline';
import { SessionOverviewContextBar } from '../SessionOverviewContextBar';

// jsdom 缺少 PointerEvent 时以 MouseEvent 承接指针事件坐标
if (typeof window !== 'undefined' && typeof window.PointerEvent === 'undefined') {
	Object.defineProperty(window, 'PointerEvent', { value: window.MouseEvent, configurable: true });
}

/** 翻译桩：返回 key，保持数值断言不受文案影响 */
const t: TFunction = ((key: string) => key) as TFunction;

/** 构造上下文用量视图 */
function usage(): SessionContextUsageView {
	return {
		usedTokens: 1000,
		maxTokens: 1000,
		percent: 100,
		source: 'provider',
		segments: [
			{ kind: 'input', tokens: 400 },
			{ kind: 'cacheRead', tokens: 300 },
			{ kind: 'cacheWrite', tokens: 200 },
			{ kind: 'output', tokens: 100 },
		],
	};
}

/** 模拟上下文条宽度 */
function mockRect(element: HTMLElement): void {
	element.getBoundingClientRect = () =>
		({
			left: 0,
			top: 0,
			width: 100,
			height: 8,
			right: 100,
			bottom: 8,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		}) as DOMRect;
}

describe('SessionOverviewContextBar', () => {
	it('鼠标移入显示分段占比，移出后收起', async () => {
		render(<SessionOverviewContextBar t={t} usage={usage()} summary={null} />);
		const bar = screen.getByRole('img', { name: 'agent.sessionOverview.context.barAria' });
		mockRect(bar);
		fireEvent.pointerMove(bar, { clientX: 50, pointerType: 'mouse' });
		expect(await screen.findByText('33.3%')).toBeTruthy();
		expect(screen.getByText('30.0%')).toBeTruthy();
		fireEvent.pointerLeave(bar, { pointerType: 'mouse' });
		await waitFor(() => {
			expect(bar.getAttribute('aria-describedby')).toBeNull();
		});
	});

	it('键盘聚焦与方向键切换分段，Esc 清除', async () => {
		render(<SessionOverviewContextBar t={t} usage={usage()} summary={null} />);
		const bar = screen.getByRole('img', { name: 'agent.sessionOverview.context.barAria' });
		fireEvent.focus(bar);
		const descriptionId = bar.getAttribute('aria-describedby');
		expect(descriptionId).toBeTruthy();
		expect(await screen.findByText('agent.sessionOverview.context.kind.input')).toBeTruthy();
		fireEvent.keyDown(bar, { key: 'ArrowRight' });
		expect(await screen.findByText('agent.sessionOverview.context.kind.cacheRead')).toBeTruthy();
		fireEvent.keyDown(bar, { key: 'Escape' });
		expect(bar.getAttribute('aria-describedby')).toBeNull();
	});
});
