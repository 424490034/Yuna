/**
 * 结构化提问扩展语义测试：旧载荷兼容、多选/文本/数字校验、选项备注回传与后端权威校验。
 */
import {
	listPendingInteractionsForThread,
	normalizeInteractionQuestions,
	resolveUserInput,
	waitUserInput,
} from '../agentInteractionCore';
import { buildGateResumeResponse } from '../gateResumeCore';

describe('normalizeInteractionQuestions 扩展字段', () => {
	it('旧 questions+options 载荷保持单选语义', () => {
		const result = normalizeInteractionQuestions([
			{ question: '选哪个', options: [{ label: 'A' }, { label: 'B' }] },
		]);
		expect(result.ok).toBe(true);
		expect(result.questions[0]).toMatchObject({
			kind: 'single',
			options: [
				{ label: 'A', description: '' },
				{ label: 'B', description: '' },
			],
		});
	});

	it('支持多选、文本、数字与校验规则', () => {
		const result = normalizeInteractionQuestions([
			{
				id: 'multi',
				question: '多选',
				kind: 'multiple',
				options: [{ label: 'A' }, { label: 'B' }],
				allowNotes: true,
			},
			{ id: 'text', question: '说明', kind: 'text', validation: { minLength: 2 } },
			{ id: 'num', question: '数量', kind: 'number', validation: { min: 1, max: 9 } },
		]);
		expect(result.ok).toBe(true);
		expect(result.questions.map((q) => q.kind)).toEqual([
			'multiple',
			'text',
			'number',
		]);
		expect(result.questions[0]?.allowNotes).toBe(true);
		expect(result.questions[1]?.options).toEqual([]);
		expect(result.questions[2]?.validation).toMatchObject({ min: 1, max: 9 });
	});

	it('单选/多选不足两个选项时视为非法', () => {
		const result = normalizeInteractionQuestions([
			{ question: '单选', options: [{ label: 'A' }] },
		]);
		expect(result.ok).toBe(false);
	});
});

describe('resolveUserInput 后端权威校验', () => {
	it('多选空答案被拒绝且保留等待器，有效答案带备注解锁', async () => {
		const promise = waitUserInput({
			threadId: 'ui-ext-1',
			signal: new AbortController().signal,
			emit: () => {},
			questions: [
				{
					id: 'q1',
					header: 'H',
					question: '多选',
					kind: 'multiple',
					options: [
						{ label: 'A', description: '' },
						{ label: 'B', description: '' },
					],
					allowNotes: true,
				},
			],
		});
		const pending = listPendingInteractionsForThread('ui-ext-1');
		const id = pending[0]?.id ?? '';
		expect(resolveUserInput(id, { q1: [] }, [])).toBe(false);
		expect(listPendingInteractionsForThread('ui-ext-1')).toHaveLength(1);
		expect(
			resolveUserInput(id, { q1: ['A'] }, [
				{ questionId: 'q1', option: 'B', text: '未选中备注' },
			]),
		).toBe(true);
		await expect(promise).resolves.toBe(
			JSON.stringify(
				{
					answers: { q1: ['A'] },
					optionNotes: [{ questionId: 'q1', option: 'B', text: '未选中备注' }],
				},
				null,
				2,
			),
		);
	});

	it('数字越界被拒绝', async () => {
		const promise = waitUserInput({
			threadId: 'ui-ext-2',
			signal: new AbortController().signal,
			emit: () => {},
			questions: [
				{
					id: 'num',
					header: 'H',
					question: '数量',
					kind: 'number',
					options: [],
					validation: { min: 1, max: 9 },
				},
			],
		});
		const id = listPendingInteractionsForThread('ui-ext-2')[0]?.id ?? '';
		expect(resolveUserInput(id, { num: 12 })).toBe(false);
		expect(resolveUserInput(id, { num: 3 })).toBe(true);
		await expect(promise).resolves.toBe(
			JSON.stringify({ answers: { num: 3 } }, null, 2),
		);
	});
});

describe('buildGateResumeResponse 扩展载荷', () => {
	it('数组与数字答案保留，备注随响应恢复', () => {
		expect(
			buildGateResumeResponse('user_input', {
				answers: { multi: ['A', 'B'], num: 3 },
				optionNotes: [{ questionId: 'q1', option: 'A', text: '说明' }],
			}),
		).toEqual({
			kind: 'user_input',
			answers: { multi: ['A', 'B'], num: 3 },
			optionNotes: [{ questionId: 'q1', option: 'A', text: '说明' }],
		});
	});
});
