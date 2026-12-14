/**
 * preflightSplit tool_call 强结果切分测试。
 *
 * 背景：通用工具卡（tool_call）与 command 同为执行结果单元。历史缺陷：带 reasoning
 * 回放的轮次里，segments = [thinking_group, tool_call, markdown]，tool_call 不在强结果
 * 列表导致切分点不触发，isProcessUnit 又认 thinking_group，「整体归 outcome」兜底不生效，
 * 工具卡被留进 preflight 壳；壳完成后折叠（仅见「分析完成」），卡片不可见。
 */
import type { AssistantSegment } from '../agentChatSegments';
import { isStrongOutcomeUnit, splitPreflightAndOutcome, type RenderUnit } from '../preflightSplit';

/** 构造 markdown 渲染单元 */
const md = (text: string): RenderUnit => ({ type: 'markdown', text });

/** 构造通用工具卡渲染单元 */
const toolCall = (): RenderUnit =>
	({
		type: 'tool_call',
		name: 'bash',
		args: { command: 'ping -n 8 127.0.0.1' },
		result: '8 发 8 收',
		success: true,
	}) satisfies Extract<AssistantSegment, { type: 'tool_call' }>;

/** 构造思考分组渲染单元（reasoning 回放） */
const thinkingGroup = (): RenderUnit => ({
	type: 'thinking_group',
	chunks: [{ type: 'thinking', text: 'User wants ping 127.0.0.1', id: 't1' }],
});

/** 构造探索活动渲染单元 */
const activity = (text: string): RenderUnit =>
	({
		type: 'activity',
		text,
		status: 'info',
	}) satisfies Extract<AssistantSegment, { type: 'activity' }>;

describe('isStrongOutcomeUnit: tool_call', () => {
	it('tool_call 为强结果单元', () => {
		expect(isStrongOutcomeUnit(toolCall())).toBe(true);
	});

	it('thinking_group 不是强结果单元', () => {
		expect(isStrongOutcomeUnit(thinkingGroup())).toBe(false);
	});
});

describe('splitPreflightAndOutcome: tool_call 切分', () => {
	it('thinking + tool_call + markdown：思考留壳，工具卡与收尾归 outcome（回合已结束）', () => {
		const units = [thinkingGroup(), toolCall(), md('已执行 ping')];
		const { preflight, outcome } = splitPreflightAndOutcome(units, { liveTurn: false });
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group']);
		expect(outcome.map((u) => u.type)).toEqual(['tool_call', 'markdown']);
	});

	it('activity + tool_call + markdown：活动留壳，工具卡外置（回合进行中）', () => {
		const units = [activity('Explored'), toolCall(), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units, { liveTurn: true });
		expect(preflight.map((u) => u.type)).toEqual(['activity']);
		expect(outcome.map((u) => u.type)).toEqual(['tool_call', 'markdown']);
	});

	it('tool_call 是首个单元时全部归 outcome', () => {
		const units = [toolCall(), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units, { liveTurn: false });
		expect(preflight).toHaveLength(0);
		expect(outcome.map((u) => u.type)).toEqual(['tool_call', 'markdown']);
	});
});
