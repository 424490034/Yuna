/**
 * preflightSplit dynamic_ui 切分测试。
 *
 * 背景：可视化组件围栏切段为 dynamic_ui 段后，必须落在 outcome
 * （assistant 气泡区始终可见），避免被收起在过程壳内。
 */
import type { AssistantSegment } from '../agentChatSegments';
import { splitPreflightAndOutcome, type RenderUnit } from '../preflightSplit';

/** 构造 markdown 渲染单元 */
const md = (text: string): RenderUnit => ({ type: 'markdown', text });

/** 构造 dynamic_ui 渲染单元 */
const dynamicUi = (content: string): RenderUnit => ({ type: 'dynamic_ui', content });

/** 构造探索活动渲染单元 */
const activity = (text: string): RenderUnit =>
	({
		type: 'activity',
		text,
		status: 'info',
	}) satisfies Extract<AssistantSegment, { type: 'activity' }>;

describe('splitPreflightAndOutcome: dynamic_ui 切分', () => {
	it('dynamic_ui 与其前的中间说明文一起归 outcome，活动留壳', () => {
		const units = [activity('Searched files'), md('中间说明'), dynamicUi('<div>chart</div>'), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['activity']);
		expect(outcome.map((u) => u.type)).toEqual(['markdown', 'dynamic_ui', 'markdown']);
	});

	it('dynamic_ui 是首个单元时全部归 outcome', () => {
		const units = [dynamicUi('<div>chart</div>')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight).toHaveLength(0);
		expect(outcome).toHaveLength(1);
	});
});
