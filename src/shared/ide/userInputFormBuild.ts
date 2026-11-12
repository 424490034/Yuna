/**
 * 用户输入提问表单的答案构建、选项备注收集与外部载荷归一化。
 */
import {
	USER_INPUT_OTHER_VALUE,
	type ResolvedUserInputQuestion,
	type UserInputAnswerDraft,
	type UserInputAnswers,
	type UserInputOptionNote,
} from './userInputFormTypes';

/** 由字段默认值构建答案（超时提交与无 UI 降级共用） */
export function buildUserInputDefaultAnswers(
	questions: readonly ResolvedUserInputQuestion[],
): UserInputAnswers {
	const answers: UserInputAnswers = {};
	for (const question of questions) {
		const value = question.defaultValue;
		if (value === undefined) {
			continue;
		}
		if (question.kind === 'boolean') {
			answers[question.id] = value === true || value === 'true';
			continue;
		}
		if (question.kind === 'multiple') {
			const list = Array.isArray(value)
				? value.filter((item): item is string => typeof item === 'string')
				: [String(value)];
			if (list.length > 0) {
				answers[question.id] = list;
			}
			continue;
		}
		if (question.kind === 'number') {
			const numeric = typeof value === 'number' ? value : Number(value);
			if (Number.isFinite(numeric)) {
				answers[question.id] = numeric;
			}
			continue;
		}
		answers[question.id] = String(value);
	}
	return answers;
}

/**
 * 构建超时提交答案：仅收集声明了默认值的字段。
 * 返回空对象表示没有可用默认值，调用方继续走中止语义。
 */
export function buildUserInputTimeoutAnswers(
	questions: readonly ResolvedUserInputQuestion[],
): UserInputAnswers {
	const answers = buildUserInputDefaultAnswers(questions);
	return Object.keys(answers).length > 0 ? answers : {};
}

/** 由草稿构建提交答案 */
export function buildUserInputAnswers(
	questions: readonly ResolvedUserInputQuestion[],
	drafts: Record<string, UserInputAnswerDraft>,
): UserInputAnswers {
	const answers: UserInputAnswers = {};
	for (const question of questions) {
		const draft = drafts[question.id];
		if (!draft) {
			continue;
		}
		if (question.kind === 'multiple') {
			const values = draft.selectedValues.filter(
				(value) => value !== USER_INPUT_OTHER_VALUE,
			);
			const other = draft.selectedValues.includes(USER_INPUT_OTHER_VALUE)
				? draft.text.trim()
				: '';
			const merged = other ? [...values, other] : values;
			if (merged.length > 0) {
				answers[question.id] = merged;
			}
			continue;
		}
		if (question.kind === 'single' || question.kind === 'select') {
			const value =
				draft.selected === USER_INPUT_OTHER_VALUE
					? draft.text.trim()
					: draft.selected.trim();
			if (value) {
				answers[question.id] = value;
			}
			continue;
		}
		if (question.kind === 'boolean') {
			answers[question.id] = draft.checked;
			continue;
		}
		const text = draft.text.trim();
		if (!text) {
			continue;
		}
		if (question.kind === 'number') {
			const numeric = Number(text);
			answers[question.id] = Number.isFinite(numeric) ? numeric : text;
			continue;
		}
		answers[question.id] = text;
	}
	return answers;
}

/** 无 UI 通道降级载荷：返回已填默认值与仍需人工回答的字段说明 */
export function buildUserInputHeadlessPayload(
	questions: readonly ResolvedUserInputQuestion[],
): { answers: UserInputAnswers; pendingFields: string[] } {
	const answers = buildUserInputDefaultAnswers(questions);
	const pendingFields = questions
		.filter((question) => !(question.id in answers))
		.map((question) => `${question.id}: ${question.question}`);
	return { answers, pendingFields };
}

/** 收集某题的选项备注（未选中的选项同样保留） */
export function collectUserInputOptionNotes(
	question: ResolvedUserInputQuestion,
	notes: Record<string, string> | undefined,
): UserInputOptionNote[] {
	if (!question.allowNotes || !notes) {
		return [];
	}
	const allowed = new Set(question.options.map((option) => option.label));
	const collected: UserInputOptionNote[] = [];
	for (const [option, raw] of Object.entries(notes)) {
		const text = String(raw ?? '').trim();
		if (!text) {
			continue;
		}
		if (allowed.size > 0 && !allowed.has(option)) {
			continue;
		}
		collected.push({ questionId: question.id, option, text });
	}
	return collected;
}

/** 收集整张表单的选项备注 */
export function buildUserInputOptionNotes(
	questions: readonly ResolvedUserInputQuestion[],
	drafts: Record<string, UserInputAnswerDraft>,
): UserInputOptionNote[] {
	const notes: UserInputOptionNote[] = [];
	for (const question of questions) {
		notes.push(
			...collectUserInputOptionNotes(question, drafts[question.id]?.notes),
		);
	}
	return notes;
}

/** 归一化外部传入的答案映射（后端防御 + 前端宽松兼容） */
export function coerceUserInputAnswers(raw: unknown): UserInputAnswers {
	const answers: UserInputAnswers = {};
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return answers;
	}
	for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
		const id = key.trim();
		if (!id) {
			continue;
		}
		if (typeof value === 'boolean') {
			answers[id] = value;
			continue;
		}
		if (typeof value === 'number' && Number.isFinite(value)) {
			answers[id] = value;
			continue;
		}
		if (typeof value === 'string') {
			const text = value.trim();
			if (text) {
				answers[id] = text;
			}
			continue;
		}
		if (Array.isArray(value)) {
			const list = value.flatMap((item) =>
				typeof item === 'string' && item.trim() ? [item.trim()] : [],
			);
			if (list.length > 0) {
				answers[id] = list;
			}
		}
	}
	return answers;
}

/** 归一化外部传入的选项备注 */
export function coerceUserInputOptionNotes(raw: unknown): UserInputOptionNote[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const notes: UserInputOptionNote[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			continue;
		}
		const row = item as Record<string, unknown>;
		const questionId = String(row.questionId ?? '').trim();
		const option = String(row.option ?? '').trim();
		const text = String(row.text ?? '').trim();
		if (questionId && option && text) {
			notes.push({ questionId, option, text });
		}
	}
	return notes;
}
