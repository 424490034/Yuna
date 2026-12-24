/**
 * preflightSplit 统一切分规则测试。
 *
 * 规则：begin_outcome marker 优先；无 marker 时仅末尾连续 markdown 作为收尾正文外置，
 * 其余内容（思考 / 活动 / 工具卡 / 文件编辑 / 命令 / 动态 UI 等）在正文输出前全部留在过程区壳内；
 * 用户澄清及其上方连续 markdown 兜底外置。
 */
import type { AssistantSegment } from '../../../../../../agent-chat/src/utils/agentChatSegments';
import { preflightHasContent, splitPreflightAndOutcome, type RenderUnit } from '../../../../../../agent-chat/src/utils/preflightSplit';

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

describe('splitPreflightAndOutcome: 正文前全部归分析中', () => {
	it('thinking + tool_call + markdown：思考与工具卡留壳，仅收尾正文外置', () => {
		const units = [thinkingGroup(), toolCall(), md('已执行 ping')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group', 'tool_call']);
		expect(outcome.map((u) => u.type)).toEqual(['markdown']);
	});

	it('activity + tool_call + markdown：活动与工具卡留壳，仅收尾正文外置', () => {
		const units = [activity('Explored'), toolCall(), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['activity', 'tool_call']);
		expect(outcome.map((u) => u.type)).toEqual(['markdown']);
	});

	it('工具调用前的说明文归壳：正文输出前统一收在分析中', () => {
		const units = [thinkingGroup(), md('我先确认端口占用'), toolCall()];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual([
			'thinking_group',
			'markdown',
			'tool_call',
		]);
		expect(outcome).toHaveLength(0);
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

	it('工具卡是首个单元且后接收尾正文：工具卡留壳，正文外置', () => {
		const units = [toolCall(), md('收尾')];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['tool_call']);
		expect(outcome.map((u) => u.type)).toEqual(['markdown']);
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

	it('流式期间未收到 marker：末尾正文与工具卡都先留在壳内', () => {
		const units = [thinkingGroup(), toolCall(), md('正在输出的正文')];
		const { preflight, outcome } = splitPreflightAndOutcome(units, { liveTurn: true });
		expect(preflight.map((u) => u.type)).toEqual([
			'thinking_group',
			'tool_call',
			'markdown',
		]);
		expect(outcome).toHaveLength(0);
	});

	it('流式期间收到 marker：marker 之后正文立即外置', () => {
		const units: RenderUnit[] = [
			thinkingGroup(),
			toolCall(),
			{ type: 'outcome_marker' },
			md('最终正文'),
		];
		const { preflight, outcome } = splitPreflightAndOutcome(units, { liveTurn: true });
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group', 'tool_call']);
		expect(outcome.map((u) => u.type)).toEqual(['outcome_marker', 'markdown']);
	});

	it('末尾收尾正文之后跟 plan_todo：plan_todo 透明，正文仍外置到 outcome', () => {
		const units: RenderUnit[] = [
			thinkingGroup(),
			toolCall(),
			md('最终正文'),
			{
				type: 'plan_todo',
				todos: [{ id: '1', content: '收尾', status: 'completed' }],
			},
		];
		const { preflight, outcome } = splitPreflightAndOutcome(units);
		expect(preflight.map((u) => u.type)).toEqual(['thinking_group', 'tool_call']);
		expect(outcome.map((u) => u.type)).toEqual(['markdown', 'plan_todo']);
	});
});

describe('preflightHasContent: 壳内容判定', () => {
	it('只有工具卡也视为有内容', () => {
		expect(preflightHasContent([toolCall()])).toBe(true);
	});

	it('空思考与不可见单元不算内容', () => {
		expect(
			preflightHasContent([
				{ type: 'thinking_group', chunks: [{ type: 'thinking', text: '  ', id: 't1' }] },
				{ type: 'outcome_marker' },
			])
		).toBe(false);
	});

	it('plan_todo 仅在未跳过渲染时视为有内容', () => {
		const units: RenderUnit[] = [
			{ type: 'plan_todo', todos: [{ id: '1', content: '步骤', status: 'pending' }] },
		];
		expect(preflightHasContent(units)).toBe(true);
		expect(preflightHasContent(units, { skipPlanTodo: true })).toBe(false);
	});
});
