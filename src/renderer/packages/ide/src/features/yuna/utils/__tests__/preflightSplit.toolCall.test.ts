/**
 * preflightSplit 统一切分规则测试。
 *
 * 规则：壳内只保留开头连续的「过程单元」（思考 / 活动 / 探索分组），
 * 首个非过程单元（正文 markdown / 工具卡 / 命令 / 动态 UI）起全部归 outcome。
 *
 * 背景：旧规则在流式期把正文留在 preflight，正文被塞进限高滚动的过程壳内部，
 * 回合结束再整体迁到 assistant 气泡，产生持续内部滚动与落定位移。
 * 统一切分后正文恒在气泡，流式与历史渲染完全一致。
 */
import type { AssistantSegment } from '../agentChatSegments';
import { splitPreflightAndOutcome, type RenderUnit } from '../preflightSplit';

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

/** 构造用户澄清活动渲染单元 */
const clarification = (): RenderUnit =>
	({
		type: 'activity',
		text: '请选择目标分支',
		status: 'info',
		purpose: 'user_clarification',
	}) satisfies Extract<AssistantSegment, { type: 'activity' }>;

describe('splitPreflightAndOutcome: 壳只装过程', () => {
	it('thinking + tool_call + markdown：思考留壳，工具卡与收尾归 outcome', () => {
		const units = [thinkingGroup(), toolCall(), md('已执行 ping')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group']);
		expect(outcome.map((u) => u.type)).toEqual(['tool_call', 'markdown']);
	});

	it('activity + tool_call + markdown：活动留壳，工具卡外置', () => {
		const units = [activity('Explored'), toolCall(), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['activity']);
		expect(outcome.map((u) => u.type)).toEqual(['tool_call', 'markdown']);
	});

	it('工具调用前的说明文归 outcome：不再被塞进壳内限高滚动', () => {
		const units = [thinkingGroup(), md('我先确认端口占用'), toolCall()];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group']);
		expect(outcome.map((u) => u.type)).toEqual(['markdown', 'tool_call']);
	});

	it('纯文字回答：无过程单元时全部归 outcome（不渲染空壳）', () => {
		const units = [md('先解释宏任务'), md('再解释微任务')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight).toHaveLength(0);
		expect(outcome.map((u) => u.type)).toEqual(['markdown', 'markdown']);
	});

	it('只有过程单元（思考中）：全部留在壳内，outcome 为空', () => {
		const units = [thinkingGroup()];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group']);
		expect(outcome).toHaveLength(0);
	});

	it('工具卡是首个单元时全部归 outcome', () => {
		const units = [toolCall(), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight).toHaveLength(0);
		expect(outcome.map((u) => u.type)).toEqual(['tool_call', 'markdown']);
	});

	it('用户澄清与其上方题面一并外置到 outcome', () => {
		const units = [thinkingGroup(), md('需要你确认'), clarification(), md('后续正文')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group']);
		expect(outcome.map((u) => u.type)).toEqual([
			'markdown',
			'activity',
			'markdown',
		]);
	});

	it('显式 outcome_marker：marker 之前留壳，marker 起归 outcome', () => {
		const units: RenderUnit[] = [
			thinkingGroup(),
			md('过程说明'),
			{ type: 'outcome_marker' },
			md('最终答案'),
		];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group', 'markdown']);
		expect(outcome.map((u) => u.type)).toEqual(['outcome_marker', 'markdown']);
	});
});
