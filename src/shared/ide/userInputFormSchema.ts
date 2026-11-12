/**
 * 用户输入提问表单的字段归一化：兼容旧 questions+options 载荷与新增字段。
 */
import {
	USER_INPUT_FIELD_KINDS,
	type ResolvedUserInputQuestion,
	type UserInputChoice,
	type UserInputFieldKind,
	type UserInputValidation,
} from './userInputFormTypes';

/** 判断是否为合法字段类型 */
export function isUserInputFieldKind(value: unknown): value is UserInputFieldKind {
	return (
		typeof value === 'string' &&
		(USER_INPUT_FIELD_KINDS as readonly string[]).includes(value)
	);
}

/** 从原始载荷推断字段类型（缺省等价既有单选） */
function resolveFieldKind(row: Record<string, unknown>): UserInputFieldKind {
	if (isUserInputFieldKind(row.kind)) {
		return row.kind;
	}
	if (row.multiple === true) {
		return 'multiple';
	}
	return 'single';
}

/** 归一化选项列表（字符串与对象混用均兼容） */
function resolveChoices(raw: unknown): UserInputChoice[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const choices: UserInputChoice[] = [];
	for (const item of raw) {
		if (typeof item === 'string') {
			const label = item.trim();
			if (label) {
				choices.push({ label, description: '' });
			}
			continue;
		}
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			continue;
		}
		const row = item as Record<string, unknown>;
		const label = String(row.label ?? '').trim();
		if (!label) {
			continue;
		}
		choices.push({ label, description: String(row.description ?? '').trim() });
	}
	return choices;
}

/** 读取有限数字 */
function readFiniteNumber(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 读取非负整数 */
function readNonNegativeInteger(value: unknown): number | undefined {
	const numeric = readFiniteNumber(value);
	return numeric === undefined ? undefined : Math.max(0, Math.trunc(numeric));
}

/** 归一化校验规则（非法区间直接丢弃，避免永远无法通过的字段） */
function resolveValidation(raw: unknown): UserInputValidation {
	const row =
		raw && typeof raw === 'object' && !Array.isArray(raw)
			? (raw as Record<string, unknown>)
			: {};
	let min = readFiniteNumber(row.min);
	let max = readFiniteNumber(row.max);
	if (min !== undefined && max !== undefined && min > max) {
		min = undefined;
		max = undefined;
	}
	let minLength = readNonNegativeInteger(row.minLength);
	let maxLength = readNonNegativeInteger(row.maxLength);
	if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) {
		minLength = undefined;
		maxLength = undefined;
	}
	return {
		required: typeof row.required === 'boolean' ? row.required : true,
		...(min !== undefined ? { min } : {}),
		...(max !== undefined ? { max } : {}),
		...(minLength !== undefined ? { minLength } : {}),
		...(maxLength !== undefined ? { maxLength } : {}),
	};
}

/** 归一化单个问题（非法项返回 null） */
export function resolveUserInputQuestion(
	raw: unknown,
	index: number,
): ResolvedUserInputQuestion | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return null;
	}
	const row = raw as Record<string, unknown>;
	const question = String(row.question ?? '').trim();
	if (!question) {
		return null;
	}
	const kind = resolveFieldKind(row);
	return {
		id: String(row.id ?? '').trim() || `question_${index + 1}`,
		header: String(row.header ?? '').trim(),
		question,
		kind,
		options: resolveChoices(row.options),
		validation: resolveValidation(row.validation),
		placeholder: String(row.placeholder ?? '').trim(),
		allowOther:
			typeof row.allowOther === 'boolean'
				? row.allowOther
				: kind === 'single' || kind === 'multiple',
		allowNotes: row.allowNotes === true,
	};
}

/** 归一化问题列表 */
export function resolveUserInputQuestions(
	raw: unknown,
): ResolvedUserInputQuestion[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw
		.map((item, index) => resolveUserInputQuestion(item, index))
		.filter((item): item is ResolvedUserInputQuestion => item !== null);
}
