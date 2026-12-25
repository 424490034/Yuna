/**
 * 工具卡性能回归：折叠态不解析展开专属详情，未知工具摘要不遍历超大参数字段尾部。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ToolCallSegment } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import * as webSearchDetails from '../../../../../../../agent-chat/src/utils/webSearchDetails';
import { AgentToolCard } from '../../../../../../../agent-chat/src/components/panel/AgentToolCard';

jest.mock('../../../../../../../agent-chat/src/components/panel/AgentWriteCard', () => ({
	AgentWriteCard: () => null,
}));

/** 渲染工具卡并返回容器与标题节点 */
function renderCard(segment: ToolCallSegment) {
	const utils = render(
		<I18nProvider>
			<AgentToolCard segment={segment} />
		</I18nProvider>,
	);
	const header = utils.container.querySelector<HTMLButtonElement>('.ref-tool-card-header');
	if (!header) {
		throw new Error('工具卡标题行未渲染');
	}
	return { ...utils, header };
}

/** 网页搜索结果详情只在展开后解析 */
it('折叠态延迟解析 web_search 详情，展开后才调用解析器', () => {
	const result = JSON.stringify({
		details: { response: { provider: 'tavily', sources: [{ title: 'Example', url: 'https://example.com/a' }] } },
	});
	const parse = jest.spyOn(webSearchDetails, 'parseWebSearchToolResult');
	try {
		const { header } = renderCard({
			type: 'tool_call',
			name: 'web_search',
			args: { query: 'query' },
			result,
			success: true,
		});
		expect(parse).not.toHaveBeenCalled();
		fireEvent.click(header);
		expect(parse).toHaveBeenCalledTimes(1);
	} finally {
		parse.mockRestore();
	}
});

/** 摘要限制对象/数组/字符串的预览量，避免为了 80 字摘要遍历整个大参数 */
it('未知工具的摘要只读取大参数数组头部', () => {
	const args: Record<string, unknown> = {
		items: Array.from({ length: 40 }, (_, index) => {
			if (index === 30) {
				return {
					get explode(): string {
						throw new Error('summary traversed the tail of a huge array');
					},
				};
			}
			return index;
		}),
	};
	expect(() =>
		render(
			<I18nProvider>
				<AgentToolCard segment={{ type: 'tool_call', name: 'CustomBulkTool', args }} />
			</I18nProvider>,
		),
	).not.toThrow();
	const summary = document.querySelector('.ref-tool-card-summary')?.textContent ?? '';
	expect(summary).toContain('"items":[0,1,2,3');
});
