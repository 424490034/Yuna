/**
 * 结构化历史回放：begin_outcome 应还原为不可见 outcome_marker，
 * 不得渲染成可见工具卡（否则回合结束后过程区出现多余调用卡且丢失切分点）。
 */
import { segmentAssistantContentUnified } from '../../../../../../agent-chat/src/utils/agentChatSegments';
import { defaultT } from '../../../../../../agent-chat/src/i18n';

describe('segmentAssistantContentUnified begin_outcome', () => {
	it('结构化 begin_outcome 产出 outcome_marker 而非 tool_call', () => {
		const content = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text: '分析完成。' },
				{
					type: 'tool',
					toolUseId: 'call-out-1',
					name: 'begin_outcome',
					args: {},
					result: 'ok',
					success: true,
				},
				{ type: 'text', text: '这是最终答复。' },
			],
		});
		const segs = segmentAssistantContentUnified(content, { t: defaultT });
		expect(segs.filter((s) => s.type === 'outcome_marker')).toHaveLength(1);
		expect(segs.some((s) => s.type === 'tool_call')).toBe(false);
	});
});
