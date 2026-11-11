/**
 * 用户输入表单纯逻辑测试：字段归一化、多选/文本/数字校验、选项备注与旧载荷兼容。
 */
import {
	buildUserInputAnswers,
	buildUserInputOptionNotes,
	coerceUserInputAnswers,
	coerceUserInputOptionNotes,
	createUserInputAnswerDraft,
	resolveUserInputQuestion,
	resolveUserInputQuestions,
	USER_INPUT_OTHER_VALUE,
	validateUserInputAnswer,
	validateUserInputForm,
	type ResolvedUserInputQuestion,
	type UserInputAnswerDraft,
} from '../userInputForm';

/** 构造旧版单选问题（无 kind/multiple 字段） */
function legacyQuestion(): ResolvedUserInputQuestion {
	const question = resolveUserInputQuestion(
		{
			id: 'q1',
			header: '确认',
			question: '是否继续？',
			options: [{ label: '继续' }, { label: '停止' }],
		},
		0,
	);
	if (!question) {
		throw new Error('legacy question should resolve');
	}
	return question;
}

/** 构造可指定类型的归一化问题 */
function makeQuestion(
	overrides: Record<string, unknown>,
): ResolvedUserInputQuestion {
	const question = resolveUserInputQuestion(
		{ id: 'q', question: '问题', ...overrides },
		0,
	);
	if (!question) {
		throw new Error('question should resolve');
	}
	return question;
}

describe('userInputForm 字段归一化', () => {
	it('旧 questions+options 载荷缺省归一化为必填单选', () => {
		const question = legacyQuestion();
		expect(question.kind).toBe('single');
		expect(question.options).toHaveLength(2);
		expect(question.validation.required).toBe(true);
		expect(question.allowOther).toBe(true);
	});

	it('multiple 简写与显式 multiple 类型等价', () => {
		const byFlag = makeQuestion({ multiple: true, options: [{ label: 'A' }] });
		const byKind = makeQuestion({ kind: 'multiple', options: [{ label: 'A' }] });
		expect(byFlag.kind).toBe('multiple');
		expect(byKind.kind).toBe('multiple');
	});

	it('文本与数字字段允许没有选项', () => {
		expect(makeQuestion({ kind: 'text' }).options).toHaveLength(0);
		expect(makeQuestion({ kind: 'number' }).options).toHaveLength(0);
	});

	it('非法校验区间被丢弃', () => {
		const question = makeQuestion({
			kind: 'number',
			validation: { min: 10, max: 1 },
		});
		expect(question.validation.min).toBeUndefined();
		expect(question.validation.max).toBeUndefined();
	});

	it('非法问题项被过滤', () => {
		const questions = resolveUserInputQuestions([
			{ question: '有效', options: [{ label: 'A' }] },
			{ question: '   ' },
			null,
		]);
		expect(questions).toHaveLength(1);
	});
});

describe('userInputForm 字段级校验', () => {
	it('多选要求至少选择一项', () => {
		const question = makeQuestion({
			kind: 'multiple',
			options: [{ label: 'A' }, { label: 'B' }],
		});
		expect(validateUserInputAnswer(question, undefined)).toEqual({
			code: 'required',
		});
		expect(validateUserInputAnswer(question, [])).toEqual({ code: 'required' });
		expect(validateUserInputAnswer(question, ['A'])).toBeUndefined();
	});

	it('多选放开 required:false 后允许空选', () => {
		const question = makeQuestion({
			kind: 'multiple',
			validation: { required: false },
			options: [{ label: 'A' }],
		});
		expect(validateUserInputAnswer(question, [])).toBeUndefined();
	});

	it('数字字段校验 min/max 与非数字输入', () => {
		const question = makeQuestion({
			kind: 'number',
			validation: { min: 2, max: 5 },
		});
		expect(validateUserInputAnswer(question, 6)).toEqual({ code: 'max', max: 5 });
		expect(validateUserInputAnswer(question, 1)).toEqual({ code: 'min', min: 2 });
		expect(validateUserInputAnswer(question, 'abc')).toEqual({
			code: 'notNumber',
		});
		expect(validateUserInputAnswer(question, '3')).toBeUndefined();
	});

	it('文本字段必填与长度校验', () => {
		const question = makeQuestion({
			kind: 'text',
			validation: { minLength: 2, maxLength: 4 },
		});
		expect(validateUserInputAnswer(question, '')).toEqual({ code: 'required' });
		expect(validateUserInputAnswer(question, 'a')).toEqual({
			code: 'minLength',
			minLength: 2,
		});
		expect(validateUserInputAnswer(question, 'abcde')).toEqual({
			code: 'maxLength',
			maxLength: 4,
		});
		expect(validateUserInputAnswer(question, 'abc')).toBeUndefined();
	});

	it('整表校验按问题顺序返回全部错误', () => {
		const questions = [
			makeQuestion({ id: 'a', kind: 'text' }),
			makeQuestion({ id: 'b', kind: 'number' }),
		];
		const errors = validateUserInputForm(questions, {});
		expect(errors.map((item) => item.questionId)).toEqual(['a', 'b']);
	});
});

describe('userInputForm 答案与备注构建', () => {
	const questions = [
		makeQuestion({
			id: 'single',
			options: [{ label: 'A' }, { label: 'B' }],
		}),
		makeQuestion({
			id: 'multi',
			kind: 'multiple',
			allowNotes: true,
			options: [{ label: 'X' }, { label: 'Y' }],
		}),
		makeQuestion({ id: 'number', kind: 'number' }),
		makeQuestion({ id: 'text', kind: 'text', allowNotes: false }),
	];

	/** 构造四项草稿基线 */
	function makeDrafts(): Record<string, UserInputAnswerDraft> {
		return {
			single: {
				...createUserInputAnswerDraft(),
				selected: USER_INPUT_OTHER_VALUE,
				text: '自定义',
			},
			multi: {
				...createUserInputAnswerDraft(),
				selectedValues: ['X', USER_INPUT_OTHER_VALUE],
				text: '补充',
			},
			number: { ...createUserInputAnswerDraft(), text: '7' },
			text: { ...createUserInputAnswerDraft(), text: '  说明  ' },
		};
	}

	it('单选 Other、多选数组与数字类型按载荷构建', () => {
		const answers = buildUserInputAnswers(questions, makeDrafts());
		expect(answers).toEqual({
			single: '自定义',
			multi: ['X', '补充'],
			number: 7,
			text: '说明',
		});
	});

	it('未选中选项的备注同样随答案回传', () => {
		const drafts = makeDrafts();
		drafts.multi.notes = { Y: '未选中也要说明', X: '' };
		const notes = buildUserInputOptionNotes(questions, drafts);
		expect(notes).toEqual([
			{ questionId: 'multi', option: 'Y', text: '未选中也要说明' },
		]);
	});

	it('未开启 allowNotes 的题目不收集备注', () => {
		const drafts = makeDrafts();
		drafts.text.notes = { any: '不会回传' };
		expect(buildUserInputOptionNotes(questions, drafts)).toEqual([]);
	});

	it('答案与备注归一化过滤非法值', () => {
		expect(
			coerceUserInputAnswers({ a: '  x  ', b: ['y', '', 3], c: 2, d: null }),
		).toEqual({ a: 'x', b: ['y'], c: 2 });
		expect(
			coerceUserInputOptionNotes([
				{ questionId: 'a', option: 'A', text: ' 备注 ' },
				{ questionId: '', option: 'B', text: 'x' },
			]),
		).toEqual([{ questionId: 'a', option: 'A', text: '备注' }]);
	});
});
