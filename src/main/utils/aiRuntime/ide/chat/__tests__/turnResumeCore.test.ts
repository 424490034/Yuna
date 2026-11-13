/**
 * 原生续跑计划单测：待回答 prompt 识别、截断空助手轮丢弃、合成续跑回落。
 */
import {
	isCutOffAssistantMessage,
	resolveTurnResumePlan,
	type ResumeTurnMessage,
} from '../turnResumeCore';

/** 构造用户消息 */
function user(text: string): ResumeTurnMessage {
	return { role: 'user', text, hasToolCall: false, conversational: true };
}

/** 构造助手消息 */
function assistant(input: {
	text?: string;
	hasToolCall?: boolean;
	conversational?: boolean;
} = {}): ResumeTurnMessage {
	return {
		role: 'assistant',
		text: input.text ?? '',
		hasToolCall: input.hasToolCall ?? false,
		conversational: input.conversational ?? true,
	};
}

describe('isCutOffAssistantMessage', () => {
	it('无正文且无工具调用的助手轮判定为截断', () => {
		expect(isCutOffAssistantMessage(assistant())).toBe(true);
	});

	it('有正文或有工具调用的助手轮不是截断', () => {
		expect(isCutOffAssistantMessage(assistant({ text: '已产出' }))).toBe(false);
		expect(isCutOffAssistantMessage(assistant({ hasToolCall: true }))).toBe(false);
	});

	it('非对话消息不参与截断判定', () => {
		expect(isCutOffAssistantMessage(assistant({ conversational: false }))).toBe(false);
	});
});

describe('resolveTurnResumePlan', () => {
	it('末尾单个截断空助手轮：原样续跑该 prompt 并标记丢弃', () => {
		const plan = resolveTurnResumePlan([user('实现登录'), assistant()]);
		expect(plan).toEqual({
			kind: 'resume',
			promptIndex: 0,
			promptText: '实现登录',
			dropIndexes: [1],
		});
	});

	it('末尾连续多个截断空助手轮全部丢弃', () => {
		const plan = resolveTurnResumePlan([
			user('实现登录'),
			assistant(),
			assistant(),
			assistant(),
		]);
		expect(plan.kind).toBe('resume');
		if (plan.kind === 'resume') {
			expect(plan.dropIndexes).toEqual([1, 2, 3]);
		}
	});

	it('上轮已有正文产出：回落合成续跑（避免重复回答）', () => {
		const plan = resolveTurnResumePlan([user('实现登录'), assistant({ text: '登录已实现' })]);
		expect(plan).toEqual({ kind: 'continue' });
	});

	it('上轮仅有工具调用：回落合成续跑', () => {
		const plan = resolveTurnResumePlan([user('实现登录'), assistant({ hasToolCall: true })]);
		expect(plan).toEqual({ kind: 'continue' });
	});

	it('末条用户消息尚未有助手回复：原样续跑且无需丢弃', () => {
		const plan = resolveTurnResumePlan([
			user('第一轮'),
			assistant({ text: '完成' }),
			user('第二轮'),
		]);
		expect(plan).toEqual({
			kind: 'resume',
			promptIndex: 2,
			promptText: '第二轮',
			dropIndexes: [],
		});
	});

	it('非对话消息夹在尾部时不阻断截断识别', () => {
		const aside: ResumeTurnMessage = {
			role: 'user',
			text: '后台任务结果',
			hasToolCall: false,
			conversational: false,
		};
		const plan = resolveTurnResumePlan([user('实现登录'), assistant(), aside]);
		expect(plan).toEqual({
			kind: 'resume',
			promptIndex: 0,
			promptText: '实现登录',
			dropIndexes: [1],
		});
	});

	it('没有待回答 prompt：回落合成续跑', () => {
		expect(resolveTurnResumePlan([])).toEqual({ kind: 'continue' });
		expect(resolveTurnResumePlan([assistant({ text: '孤立回复' })])).toEqual({
			kind: 'continue',
		});
	});

	it('空文本用户消息不作为续跑目标', () => {
		expect(resolveTurnResumePlan([user(''), assistant()])).toEqual({ kind: 'continue' });
	});
});
