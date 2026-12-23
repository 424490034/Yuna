/**
 * 壳内思考条目独立收起回归：
 * 流式阶段点击「思考用时」标题可在展开 / 收起之间切换，不再只能依赖外层壳整体折叠。
 */
import type { ComponentProps, ReactNode } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { PreflightThinkingItem } from '../../../../../../../agent-chat/src/components/panel/PreflightThinkingItem';

// info Jest（CJS）下不解析 ESM 包，替换 markdown 渲染器为纯文本容器保留文案断言
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

/** 渲染思考条目并注入 i18n 上下文 */
function renderItem(props: Partial<ComponentProps<typeof PreflightThinkingItem>> = {}) {
	return render(
		<I18nProvider>
			<PreflightThinkingItem
				phase="streaming"
				elapsedSeconds={3.2}
				chunks={[{ id: 't1', text: '正在分析仓库结构' }]}
				{...props}
			/>
		</I18nProvider>,
	);
}

describe('PreflightThinkingItem: 思考用时独立收起', () => {
	it('流式阶段点击标题可收起正文，再次点击可重新展开', () => {
		const nowSpy = jest.spyOn(Date, 'now');
		let now = 1_000_000;
		nowSpy.mockImplementation(() => now);
		const { container } = renderItem();
		const toggle = container.querySelector<HTMLButtonElement>('.ref-preflight-thinking-toggle');
		const grid = container.querySelector<HTMLElement>('.ref-preflight-thinking .ref-collapse-grid');
		expect(toggle).not.toBeNull();
		expect(toggle?.getAttribute('aria-expanded')).toBe('true');
		expect(grid?.classList.contains('is-open')).toBe(true);

		// 节流窗口外点击：收起正文
		now += 500;
		fireEvent.click(toggle!);
		expect(toggle?.getAttribute('aria-expanded')).toBe('false');
		expect(grid?.classList.contains('is-open')).toBe(false);

		// 节流窗口内连点被忽略
		now += 50;
		fireEvent.click(toggle!);
		expect(toggle?.getAttribute('aria-expanded')).toBe('false');

		// 节流窗口外再次点击：重新展开
		now += 500;
		fireEvent.click(toggle!);
		expect(toggle?.getAttribute('aria-expanded')).toBe('true');
		expect(grid?.classList.contains('is-open')).toBe(true);
		nowSpy.mockRestore();
	});

	it('无思考正文时标题按钮禁用且不渲染折叠体', () => {
		const { container } = renderItem({ chunks: [], streamingThinking: '' });
		const toggle = container.querySelector<HTMLButtonElement>('.ref-preflight-thinking-toggle');
		expect(toggle?.disabled).toBe(true);
		expect(container.querySelector('.ref-preflight-thinking-body')).toBeNull();
	});
});
