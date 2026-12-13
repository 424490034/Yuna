/**
 * 宿主等待输入归一：交互门类型映射、最紧迫优先级与标题摘要。
 */
import type { PendingInteractionSnapshot } from '../../chat/agentInteractionCore';
import { classifyPendingInputKind, summarizePendingInput } from '../collabInputCore';

/** 构造工具审批挂起快照 */
function approval(detail?: string): PendingInteractionSnapshot {
	return {
		kind: 'tool_approval',
		id: 'a1',
		threadId: 't1',
		createdAt: 1,
		request: { approvalId: 'a1', toolName: 'write_file', ...(detail ? { detail } : {}) },
	};
}

/** 构造 ask 表单挂起快照 */
function ask(title: string): PendingInteractionSnapshot {
	return {
		kind: 'user_input',
		id: 'u1',
		threadId: 't1',
		createdAt: 2,
		request: {
			requestId: 'u1',
			agentId: 'ide-agent',
			agentTitle: title,
			html: '',
			form: { sections: [], fields: [], hidden: [] },
			createdAt: 2,
		},
	};
}

/** 构造计划提问挂起快照 */
function planQuestion(text: string): PendingInteractionSnapshot {
	return {
		kind: 'plan_question',
		id: 'p1',
		threadId: 't1',
		createdAt: 3,
		request: { requestId: 'p1', question: { text, options: [] } },
	};
}

/** 构造错误上限挂起快照 */
function mistakeLimit(): PendingInteractionSnapshot {
	return {
		kind: 'mistake_limit',
		id: 'm1',
		threadId: 't1',
		createdAt: 4,
		request: { recoveryId: 'm1', consecutiveFailures: 3, threshold: 3 },
	};
}

describe('collabInputCore 等待类型映射', () => {
	it('把各类交互门映射为对外等待类型', () => {
		expect(classifyPendingInputKind('tool_approval')).toBe('approval');
		expect(classifyPendingInputKind('user_input')).toBe('ask');
		expect(classifyPendingInputKind('plan_question')).toBe('ask');
		expect(classifyPendingInputKind('mistake_limit')).toBe('dialog');
		expect(classifyPendingInputKind('first_chunk_gate')).toBe('dialog');
	});

	it('无挂起时返回空闲', () => {
		expect(summarizePendingInput([])).toEqual({
			inputRequired: false,
			inputKind: null,
			waitingTitle: '',
		});
	});

	it('审批优先于提问与对话框，并携带审批标题', () => {
		const result = summarizePendingInput([mistakeLimit(), ask('确认执行'), approval('允许写文件')]);
		expect(result.inputRequired).toBe(true);
		expect(result.inputKind).toBe('approval');
		expect(result.waitingTitle).toBe('允许写文件');
	});

	it('无审批时提问优先于对话框', () => {
		const result = summarizePendingInput([mistakeLimit(), ask('确认执行'), planQuestion('用哪个方案？')]);
		expect(result.inputKind).toBe('ask');
		// info 同优先级取首个出现项
		expect(result.waitingTitle).toBe('确认执行');
	});

	it('仅对话框类挂起时归为 dialog 且标题为空', () => {
		const result = summarizePendingInput([mistakeLimit()]);
		expect(result.inputKind).toBe('dialog');
		expect(result.waitingTitle).toBe('');
	});

	it('标题超过上限时截断', () => {
		const long = 'x'.repeat(200);
		const result = summarizePendingInput([ask(long)]);
		expect(result.waitingTitle.length).toBe(120);
	});
});
