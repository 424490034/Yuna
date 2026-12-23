/**
 * AgentWebSearchCard 渲染测试：提供方/模型/来源/用量、外开安全、缺字段隐藏、空来源与折叠。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { WebSearchDetails, WebSearchSource } from '../../../../../../../agent-chat/src/utils/webSearchDetails';
import { AgentWebSearchCard } from '../../../../../../../agent-chat/src/components/panel/AgentWebSearchCard';

/** 构造来源列表 */
function makeSources(count: number): WebSearchSource[] {
	return Array.from({ length: count }, (_, index) => ({
		title: `Result ${index + 1}`,
		url: `https://example.com/${index + 1}`,
		snippet: `Snippet ${index + 1}`,
	}));
}

/** 渲染卡片，默认返回容器 */
function renderCard(details: WebSearchDetails) {
	return render(
		<I18nProvider>
			<AgentWebSearchCard details={details} />
		</I18nProvider>,
	);
}

describe('AgentWebSearchCard', () => {
	/** 提供方、来源数、模型、用量与来源字段全部按真实值展示 */
	it('展示提供方、模型、来源与用量', () => {
		const { container } = renderCard({
			provider: 'tavily',
			model: 'tavily-pro',
			sources: [
				{ title: 'Example', url: 'https://www.example.com/a', snippet: '片段' },
				{ title: 'Second', url: 'https://second.com/b', snippet: '片段二' },
			],
			usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30, searchRequests: 1 },
		});
		expect(container.querySelector('.ref-web-search-meta')?.textContent).toBe('Tavily · 2 个来源');
		expect(container.querySelector('.ref-web-search-model')?.textContent).toBe('tavily-pro');
		expect(container.querySelector('.ref-web-search-usage')?.textContent).toBe(
			'输入 10 · 输出 20 · 合计 30 · 搜索 1 次',
		);
		const titles = Array.from(container.querySelectorAll('.ref-web-search-source-title')).map(
			(node) => node.textContent,
		);
		expect(titles).toEqual(['Example', 'Second']);
		expect(container.querySelector('.ref-web-search-source-meta')?.textContent).toBe('example.com');
		expect(container.querySelector('.ref-web-search-source-snippet')?.textContent).toBe('片段');
	});

	/** 来源标题外开使用 noopener 安全属性 */
	it('来源链接外开且带 noopener', () => {
		const { container } = renderCard({
			sources: [{ title: 'Example', url: 'https://www.example.com/a' }],
		});
		const link = container.querySelector<HTMLAnchorElement>('.ref-web-search-source-title');
		expect(link).not.toBeNull();
		expect(link?.getAttribute('href')).toBe('https://www.example.com/a');
		expect(link?.getAttribute('target')).toBe('_blank');
		expect(link?.getAttribute('rel')).toContain('noopener');
	});

	/** 缺字段隐藏：无模型/用量时不渲染对应节点 */
	it('缺失模型与用量时隐藏对应节点', () => {
		const { container } = renderCard({
			sources: [{ title: 'Only', url: 'https://only.com' }],
		});
		expect(container.querySelector('.ref-web-search-model')).toBeNull();
		expect(container.querySelector('.ref-web-search-usage')).toBeNull();
	});

	/** 空来源明确空态 */
	it('空来源显示明确空态', () => {
		const { container } = renderCard({ provider: 'exa', sources: [] });
		expect(container.querySelector('.ref-web-search-empty')?.textContent).toBe('没有返回来源');
		expect(container.querySelector('.ref-web-search-sources')).toBeNull();
	});

	/** 长列表默认折叠 5 条，展开后显示全部 */
	it('超过 5 条来源时折叠并可展开', () => {
		const { container } = renderCard({ sources: makeSources(7) });
		expect(container.querySelectorAll('.ref-web-search-source')).toHaveLength(5);
		const toggle = container.querySelector<HTMLButtonElement>('.ref-web-search-toggle');
		expect(toggle?.textContent).toBe('展开全部 2 个来源');
		fireEvent.click(toggle!);
		expect(container.querySelectorAll('.ref-web-search-source')).toHaveLength(7);
		expect(toggle?.textContent).toBe('收起来源');
	});
});
