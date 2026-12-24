/**
 * AgentToolCard write 分支接线测试：write/write_to_file 展开后渲染专用写卡。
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

describe('AgentToolCard write 分支', () => {
	/** write_to_file 展开后走专用写卡 */
	it('write_to_file 展开后渲染专用写卡', () => {
		const { container } = renderCard({
			type: 'tool_call',
			name: 'write_to_file',
			args: { file_path: 'src/a.ts', content: 'a\nb\nc' },
			result: 'Successfully wrote 3 bytes',
			success: true,
		});
		const header = container.querySelector<HTMLButtonElement>('.ref-tool-card-header');
		fireEvent.click(header!);
		expect(container.querySelector('.ref-write-card')).not.toBeNull();
		expect(container.querySelector('.ref-write-meta')?.textContent).toBe('3 行');
	});

	/** Write 无 content 时保持通用参数/结果区 */
	it('Write 缺少 content 时回退通用展开区', () => {
		const { container } = renderCard({
			type: 'tool_call',
			name: 'Write',
			args: { file_path: 'src/a.ts' },
			result: 'Successfully wrote 3 bytes',
			success: true,
		});
		const header = container.querySelector<HTMLButtonElement>('.ref-tool-card-header');
		fireEvent.click(header!);
		expect(container.querySelector('.ref-write-card')).toBeNull();
		expect(container.querySelector('.ref-tool-card-body')).not.toBeNull();
	});
});
