import { shouldRenderToolCallSegment } from '../toolCallSegmentGate';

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

	it('文本 marker 路径下抑制态不渲染（避免与预览卡片重复）', () => {
		expect(
			shouldRenderToolCallSegment({
				hidePendingActivityTextCluster: true,
				showAgentWorking: true,
				useLiveBlockRender: false,
			}),
		).toBe(false);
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
