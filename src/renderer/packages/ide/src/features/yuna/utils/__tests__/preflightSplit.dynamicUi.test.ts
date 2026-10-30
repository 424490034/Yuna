/**
 * preflightSplit dynamic_ui 强结果切分测试。
 *
 * 背景：可视化组件围栏切段为 dynamic_ui 段后，必须作为「强结果」切入 outcome
 * （assistant 气泡区始终可见），避免被收起在过程壳内。
 */
import type { AssistantSegment } from '../agentChatSegments';
import { isStrongOutcomeUnit, splitPreflightAndOutcome, type RenderUnit } from '../preflightSplit';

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

describe('isStrongOutcomeUnit: dynamic_ui', () => {
	it('dynamic_ui 为强结果单元', () => {
		expect(isStrongOutcomeUnit(dynamicUi('<div>x</div>'))).toBe(true);
	});

	it('markdown 不是强结果单元', () => {
		expect(isStrongOutcomeUnit(md('说明'))).toBe(false);
	});
});

describe('splitPreflightAndOutcome: dynamic_ui 切分', () => {
	it('dynamic_ui 之前归 preflight，dynamic_ui 起全部归 outcome（回合进行中）', () => {
		const units = [activity('Searched files'), md('中间说明'), dynamicUi('<div>chart</div>'), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units, { liveTurn: true });
		expect(preflight.map((u) => u.type)).toEqual(['activity', 'markdown']);
		expect(outcome.map((u) => u.type)).toEqual(['dynamic_ui', 'markdown']);
	});

	it('dynamic_ui 是首个单元时全部归 outcome', () => {
		const units = [dynamicUi('<div>chart</div>')];
		const { preflight, outcome } = splitPreflightAndOutcome(units, { liveTurn: true });
		expect(preflight).toHaveLength(0);
		expect(outcome).toHaveLength(1);
	});
});
