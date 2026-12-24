/**
 * pendingQuestionInteraction 单元测试：CUA 审批识别 / 答案映射 / 关闭态与防重复提交。
 */
import type { AgentUserInputRequest } from '../../../../../../../agent-chat/src/types/agentSessionTypes';
import {
	createPendingQuestionInteraction,
	isCuaApprovalRequest,
} from '../../../../../../../agent-chat/src/components/panel/pendingQuestionInteraction';
import type { PendingQuestionAnswerInput } from '../../../../../../../agent-chat/src/components/panel/pendingQuestionInteraction';

/** 构造最小用户输入请求 */
function buildRequest(
	questions: AgentUserInputRequest['questions'],
	overrides: Partial<AgentUserInputRequest> = {},
): AgentUserInputRequest {
	return {
		requestId: 'req-1',
		agentId: 'ide-agent',
		agentTitle: 'IDE Agent',
		html: '',
		form: { sections: [], fields: [], hidden: [] },
		questions,
		createdAt: 1,
		...overrides,
	};
}

/** 构造 CUA 应用审批题 */
function cuaApprovalQuestion(): NonNullable<AgentUserInputRequest['questions']>[number] {
	return {
		id: 'cua-app-access',
		question: 'Allow computer use to control Notepad?',
		detail: 'Read and control Notepad',
		options: [
			{ label: 'Allow for this session' },
			{ label: 'Deny' },
			{ label: 'Always allow' },
			{ label: 'Always deny' },
		],
		intent: {
			kind: 'approval',
			approve: 'Allow for this session',
			reject: 'Deny',
			remember: { approve: 'Always allow', reject: 'Always deny' },
			display: {
				question: { en: 'Allow computer use?', zh: '允许使用电脑？' },
				detail: { en: 'Read and control Notepad' },
			},
		},
	};
}

describe('isCuaApprovalRequest', () => {
	it('识别 CUA 应用审批与系统输入审批', () => {
		expect(isCuaApprovalRequest(buildRequest([cuaApprovalQuestion()]))).toBe(true);
		const systemInput = {
			...cuaApprovalQuestion(),
			id: 'cua-system-input',
		};
		expect(isCuaApprovalRequest(buildRequest([systemInput]))).toBe(true);
	});

	it('非审批意图、多题或其它 id 不识别', () => {
		expect(isCuaApprovalRequest(null)).toBe(false);
		expect(isCuaApprovalRequest(buildRequest(undefined))).toBe(false);
		expect(
			isCuaApprovalRequest(
				buildRequest([
					{
						id: 'cua-app-access',
						question: 'Pick one',
						options: [{ label: 'A' }],
						intent: { kind: 'plan-review', approve: 'A' },
					},
				]),
			),
		).toBe(false);
		expect(
			isCuaApprovalRequest(
				buildRequest([
					cuaApprovalQuestion(),
					{ ...cuaApprovalQuestion(), id: 'cua-system-input' },
				]),
			),
		).toBe(false);
		expect(
			isCuaApprovalRequest(
				buildRequest([{ id: 'other', question: 'Q?', intent: cuaApprovalQuestion().intent }]),
			),
		).toBe(false);
	});
});

describe('createPendingQuestionInteraction', () => {
	it('无结构化提问时返回 null', () => {
		expect(createPendingQuestionInteraction(null, async () => true)).toBeNull();
		expect(createPendingQuestionInteraction(buildRequest(undefined), async () => true)).toBeNull();
		expect(createPendingQuestionInteraction(buildRequest([]), async () => true)).toBeNull();
	});

	it('构造官方最小待答交互对象并按题 id 回传标签', async () => {
		const submit = jest.fn(async () => true);
		const request = buildRequest([cuaApprovalQuestion()]);
		const interaction = createPendingQuestionInteraction(request, submit);
		expect(interaction).not.toBeNull();
		if (!interaction) return;
		expect(interaction.kind).toBe('question');
		expect(interaction.key).toBe('question:req-1');
		expect(interaction.snapshot()).toEqual({ state: 'open', channel: 'ui', closed: false });
		await interaction.answer({
			answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }],
		});
		expect(submit).toHaveBeenCalledWith({ data: { 'cua-app-access': 'Allow for this session' } });
		expect(interaction.snapshot().closed).toBe(true);
	});

	it('多选与自定义文本映射到表单数据', async () => {
		const submit = jest.fn(async () => undefined);
		const interaction = createPendingQuestionInteraction(
			buildRequest([cuaApprovalQuestion()]),
			submit,
		);
		if (!interaction) return;
		await interaction.answer({
			answers: [{ id: 'q1', selected: ['A', 'B'] }, { id: 'q2', selected: [], custom: '  其他  ' }],
		});
		expect(submit).toHaveBeenCalledWith({ data: { q1: ['A', 'B'], q2: '其他' } });
		expect(interaction.snapshot().closed).toBe(true);
	});

	it('宿主拒绝或抛错时保持可答并允许重试', async () => {
		const submit = jest
			.fn()
			.mockResolvedValueOnce(false)
			.mockRejectedValueOnce(new Error('boom'))
			.mockResolvedValueOnce(true);
		const interaction = createPendingQuestionInteraction(
			buildRequest([cuaApprovalQuestion()]),
			submit,
		);
		if (!interaction) return;
		const input: PendingQuestionAnswerInput = {
			answers: [{ id: 'cua-app-access', selected: ['Deny'] }],
		};
		await interaction.answer(input);
		expect(interaction.snapshot().closed).toBe(false);
		await interaction.answer(input);
		expect(interaction.snapshot().closed).toBe(false);
		await interaction.answer(input);
		expect(interaction.snapshot().closed).toBe(true);
		expect(submit).toHaveBeenCalledTimes(3);
	});

	it('提交进行中与关闭后忽略重复调用', async () => {
		let resolveSubmit: ((value: boolean) => void) | undefined;
		const submit = jest.fn(
			() => new Promise<boolean>((resolve) => {
				resolveSubmit = resolve;
			}),
		);
		const interaction = createPendingQuestionInteraction(
			buildRequest([cuaApprovalQuestion()]),
			submit,
		);
		if (!interaction) return;
		const input: PendingQuestionAnswerInput = {
			answers: [{ id: 'cua-app-access', selected: ['Deny'] }],
		};
		const first = interaction.answer(input);
		const second = interaction.answer(input);
		expect(submit).toHaveBeenCalledTimes(1);
		resolveSubmit?.(true);
		await Promise.all([first, second]);
		await interaction.answer(input);
		expect(submit).toHaveBeenCalledTimes(1);
	});

	it('关闭态广播订阅者', async () => {
		const submit = jest.fn(async () => true);
		const interaction = createPendingQuestionInteraction(
			buildRequest([cuaApprovalQuestion()]),
			submit,
		);
		if (!interaction) return;
		const listener = jest.fn();
		const unsubscribe = interaction.subscribe(listener);
		await interaction.answer({
			answers: [{ id: 'cua-app-access', selected: ['Deny'] }],
		});
		expect(listener).toHaveBeenCalledTimes(1);
		unsubscribe();
		expect(interaction.getSnapshot().closed).toBe(true);
	});
});
