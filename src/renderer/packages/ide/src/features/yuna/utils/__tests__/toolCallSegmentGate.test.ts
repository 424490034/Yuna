import { shouldRenderToolCallSegment } from '../../../../../../agent-chat/src/utils/toolCallSegmentGate';

describe('shouldRenderToolCallSegment', () => {
	it('live blocks 路径下即使处于抑制态也渲染（工具卡唯一来源）', () => {
		expect(
			shouldRenderToolCallSegment({
				hidePendingActivityTextCluster: true,
				showAgentWorking: true,
				useLiveBlockRender: true,
			}),
		).toBe(true);
	});

	it('文本 marker 路径下与同工具流式预览重复时不渲染（去重）', () => {
		expect(
			shouldRenderToolCallSegment({
				hidePendingActivityTextCluster: true,
				showAgentWorking: true,
				useLiveBlockRender: false,
				previewMatchesTool: true,
			}),
		).toBe(false);
	});

	it('文本 marker 路径下无同工具预览时渲染（消除 tool_call 到 tool_result 执行期空窗）', () => {
		expect(
			shouldRenderToolCallSegment({
				hidePendingActivityTextCluster: true,
				showAgentWorking: true,
				useLiveBlockRender: false,
				previewMatchesTool: false,
			}),
		).toBe(true);
		expect(
			shouldRenderToolCallSegment({
				hidePendingActivityTextCluster: true,
				showAgentWorking: true,
				useLiveBlockRender: false,
			}),
		).toBe(true);
	});

	it('回合已结束时不受抑制态影响照常渲染', () => {
		expect(
			shouldRenderToolCallSegment({
				hidePendingActivityTextCluster: true,
				showAgentWorking: false,
				useLiveBlockRender: false,
			}),
		).toBe(true);
	});

	it('未处于抑制态时照常渲染', () => {
		expect(
			shouldRenderToolCallSegment({
				hidePendingActivityTextCluster: false,
				showAgentWorking: true,
				useLiveBlockRender: false,
			}),
		).toBe(true);
	});
});
