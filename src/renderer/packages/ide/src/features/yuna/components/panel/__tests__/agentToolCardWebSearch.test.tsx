/**
 * AgentToolCard web_search 接线测试：可解析结果走来源专用卡，无详情回退通用结果区。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ToolCallSegment } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import { AgentToolCard } from '../../../../../../../agent-chat/src/components/panel/AgentToolCard';

jest.mock('../../../../../../../agent-chat/src/components/panel/AgentResultCard', () => ({ AgentResultCard: () => null }));

/** 渲染工具卡并返回容器 */
function renderCard(segment: ToolCallSegment) {
	return render(
		<I18nProvider>
			<AgentToolCard segment={segment} />
		</I18nProvider>,
	);
}

describe('AgentToolCard web_search 分支', () => {
	/** 可解析详情时展开渲染来源专用卡 */
	it('web_search 展开后渲染来源专用卡', () => {
		const result = JSON.stringify({
			details: {
				response: {
					provider: 'tavily',
					model: 'tavily-pro',
					sources: [{ title: 'Example', url: 'https://example.com/a' }],
				},
			},
		});
		const { container } = renderCard({
			type: 'tool_call',
			name: 'web_search',
			args: { query: 'query' },
			result,
			success: true,
		});
		fireEvent.click(container.querySelector<HTMLButtonElement>('.ref-tool-card-header')!);
		expect(container.querySelector('.ref-web-search-card')).not.toBeNull();
		expect(container.querySelector('.ref-web-search-meta')?.textContent).toBe('Tavily · 1 个来源');
	});

	/** 无详情回退通用结果区并保留原始输出 */
	it('不可解析结果回退通用结果区', () => {
		const { container } = renderCard({
			type: 'tool_call',
			name: 'web_search',
			args: { query: 'query' },
			result: 'plain output text',
			success: true,
		});
		fireEvent.click(container.querySelector<HTMLButtonElement>('.ref-tool-card-header')!);
		expect(container.querySelector('.ref-web-search-card')).toBeNull();
		const preTexts = Array.from(container.querySelectorAll('.ref-tool-card-pre')).map(
			(node) => node.textContent ?? '',
		);
		expect(preTexts.some((text) => text.includes('plain output text'))).toBe(true);
	});

	/** 失败结果不渲染来源卡 */
	it('失败结果不渲染来源卡', () => {
		const result = JSON.stringify({ details: { response: { provider: 'tavily', sources: [] } } });
		const { container } = renderCard({
			type: 'tool_call',
			name: 'web_search',
			args: { query: 'query' },
			result,
			success: false,
		});
		expect(container.querySelector('.ref-web-search-card')).toBeNull();
	});
});
