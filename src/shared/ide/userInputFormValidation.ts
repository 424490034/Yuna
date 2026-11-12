/**
 * 用户输入提问表单的字段级校验。
 */
import type {
	ResolvedUserInputQuestion,
	UserInputAnswerValue,
	UserInputAnswers,
	UserInputFieldError,
	UserInputFormError,
} from './userInputFormTypes';

/** 归一化单个答案（保留非法数字字符串，供校验给出 notNumber） */
export function normalizeUserInputAnswer(
	question: ResolvedUserInputQuestion,
	value: unknown,
): UserInputAnswerValue | undefined {
	if (question.kind === 'multiple') {
		const list = Array.isArray(value)
			? value.flatMap((item) =>
					typeof item === 'string' && item.trim() ? [item.trim()] : [],
				)
			: typeof value === 'string' && value.trim()
				? [value.trim()]
				: [];
		return list.length > 0 ? list : undefined;
	}
	if (Array.isArray(value)) {
		return normalizeUserInputAnswer(question, value[0]);
	}
	if (question.kind === 'boolean') {
		if (typeof value === 'boolean') {
			return value;
		}
		if (value === 'true') {
			return true;
		}
		if (value === 'false') {
			return false;
		}
		return undefined;
	}
	if (question.kind === 'number') {
		if (typeof value === 'number') {
			return Number.isFinite(value) ? value : undefined;
		}
		if (typeof value === 'string') {
			const text = value.trim();
			return text ? text : undefined;
		}
		return undefined;
	}
	if (typeof value === 'number') {
		return String(value);
	}
	if (typeof value === 'string') {
		const text = value.trim();
		return text ? text : undefined;
	}
	return undefined;
}

/** 校验单个答案（返回结构化错误，未通过时由渲染层翻译提示） */
export function validateUserInputAnswer(
	question: ResolvedUserInputQuestion,
	value: unknown,
): UserInputFieldError | undefined {
	const normalized = normalizeUserInputAnswer(question, value);
	const empty =
		normalized === undefined ||
		(Array.isArray(normalized) && normalized.length === 0);
	if (empty) {
		return question.validation.required === false ? undefined : { code: 'required' };
	}
	if (question.kind === 'number') {
		const numeric =
			typeof normalized === 'number' ? normalized : Number(normalized);
		if (!Number.isFinite(numeric)) {
			return { code: 'notNumber' };
		}
		if (
			question.validation.min !== undefined &&
			numeric < question.validation.min
		) {
			return { code: 'min', min: question.validation.min };
		}
		if (
			question.validation.max !== undefined &&
			numeric > question.validation.max
		) {
			return { code: 'max', max: question.validation.max };
		}
	}
	if (
		question.kind === 'text' ||
		question.kind === 'input' ||
		question.kind === 'textarea'
	) {
		const text = String(normalized);
		if (
			question.validation.minLength !== undefined &&
			text.length < question.validation.minLength
		) {
			return { code: 'minLength', minLength: question.validation.minLength };
		}
		if (
			question.validation.maxLength !== undefined &&
			text.length > question.validation.maxLength
		) {
			return { code: 'maxLength', maxLength: question.validation.maxLength };
		}
	}
	return undefined;
}

/** 校验整张表单（按问题顺序返回全部错误） */
export function validateUserInputForm(
	questions: readonly ResolvedUserInputQuestion[],
	answers: UserInputAnswers,
): UserInputFormError[] {
	const errors: UserInputFormError[] = [];
	for (const question of questions) {
		const error = validateUserInputAnswer(question, answers[question.id]);
		if (error) {
			errors.push({ questionId: question.id, error });
		}
	}
	return errors;
}
