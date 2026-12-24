/**
 * preflightSplit dynamic_ui 切分测试。
 *
 * 背景：无 outcome_marker 时仅末尾连续 markdown 作为收尾正文外置，
 * dynamic_ui 等过程内容在正文输出前统一留在过程区壳内。
 */
import type { AssistantSegment } from '../../../../../../agent-chat/src/utils/agentChatSegments';
import { splitPreflightAndOutcome, type RenderUnit } from '../../../../../../agent-chat/src/utils/preflightSplit';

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
	it('dynamic_ui 与其前的中间说明文留壳，仅末尾收尾正文外置', () => {
		const units = [activity('Searched files'), md('中间说明'), dynamicUi('<div>chart</div>'), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['activity', 'markdown', 'dynamic_ui']);
		expect(outcome.map((u) => u.type)).toEqual(['markdown']);
	});

	it('dynamic_ui 是唯一单元时留壳（无收尾正文）', () => {
		const units = [dynamicUi('<div>chart</div>')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight).toHaveLength(1);
		expect(outcome).toHaveLength(0);
	});
});
