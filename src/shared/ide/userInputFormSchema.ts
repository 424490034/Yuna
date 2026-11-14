/**
 * 用户输入提问表单的字段归一化：兼容旧 questions+options 载荷与新增字段。
 */
import {
	USER_INPUT_FIELD_KINDS,
	USER_INPUT_FIELD_TYPES,
	type ResolvedUserInputQuestion,
	type UserInputChoice,
	type UserInputDefaultValue,
	type UserInputFieldKind,
	type UserInputFieldType,
	type UserInputValidation,
} from './userInputFormTypes';

/** 判断是否为合法字段类型 */
export function isUserInputFieldKind(value: unknown): value is UserInputFieldKind {
	return (
		typeof value === 'string' &&
		(USER_INPUT_FIELD_KINDS as readonly string[]).includes(value)
	);
}

/** 判断是否为合法表单字段声明类型 */
export function isUserInputFieldType(value: unknown): value is UserInputFieldType {
	return (
		typeof value === 'string' &&
		(USER_INPUT_FIELD_TYPES as readonly string[]).includes(value)
	);
}

/** 表单字段声明类型映射到内部字段类型 */
function kindFromFieldType(type: UserInputFieldType): UserInputFieldKind {
	switch (type) {
		case 'textarea':
			return 'textarea';
		case 'select':
			return 'select';
		case 'boolean':
			return 'boolean';
		case 'number':
			return 'number';
		case 'text':
		default:
			return 'input';
	}
}

/** 从原始载荷推断字段类型（优先 type，其次 kind，缺省等价既有单选） */
function resolveFieldKind(row: Record<string, unknown>): UserInputFieldKind {
	if (isUserInputFieldType(row.type)) {
		return kindFromFieldType(row.type);
	}
	if (isUserInputFieldKind(row.kind)) {
		return row.kind;
	}
	if (row.multiple === true) {
		return 'multiple';
	}
	return 'single';
}

/** 按字段类型归一化默认值 */
function resolveDefaultValue(
	raw: unknown,
	kind: UserInputFieldKind,
): UserInputDefaultValue | undefined {
	if (kind === 'boolean') {
		return typeof raw === 'boolean' ? raw : undefined;
	}
	if (kind === 'number') {
		if (typeof raw === 'number' && Number.isFinite(raw)) {
			return raw;
		}
		const numeric = typeof raw === 'string' ? Number(raw.trim()) : Number.NaN;
		return Number.isFinite(numeric) ? numeric : undefined;
	}
	if (kind === 'multiple') {
		const list = Array.isArray(raw)
			? raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
			: typeof raw === 'string' && raw.trim()
				? [raw.trim()]
				: [];
		return list.length > 0 ? list : undefined;
	}
	if (typeof raw === 'string' && raw.trim()) {
		return raw.trim();
	}
	if (typeof raw === 'number' && Number.isFinite(raw)) {
		return String(raw);
	}
	return undefined;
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
		const label = String(row.label ?? row.value ?? '').trim();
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
	const label = String(row.label ?? '').trim();
	const resolvedQuestion = question || label;
	if (!resolvedQuestion) {
		return null;
	}
	const kind = resolveFieldKind(row);
	const defaultValue = resolveDefaultValue(row.defaultValue, kind);
	return {
		id:
			String(row.name ?? '').trim() ||
			String(row.id ?? '').trim() ||
			`question_${index + 1}`,
		header: String(row.header ?? '').trim(),
		label,
		question: resolvedQuestion,
		kind,
		options: resolveChoices(row.options),
		validation: resolveValidation(row.validation),
		placeholder: String(row.placeholder ?? '').trim(),
		help: String(row.help ?? '').trim(),
		...(defaultValue !== undefined ? { defaultValue } : {}),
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

/**
 * 归一化富表单 fields[]：name/label/type/options/required/defaultValue/placeholder/help
 * 转成与 questions[] 同一套已解析结构，后续渲染、校验与提交映射完全复用。
 */
export function resolveUserInputFields(
	raw: unknown,
	startIndex = 0,
): ResolvedUserInputQuestion[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const out: ResolvedUserInputQuestion[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			continue;
		}
		const row = item as Record<string, unknown>;
		const type = isUserInputFieldType(row.type) ? row.type : 'text';
		const kind = kindFromFieldType(type);
		const resolved = resolveUserInputQuestion(
			{
				name: String(row.name ?? '').trim(),
				id: String(row.name ?? '').trim(),
				label: String(row.label ?? '').trim(),
				header: '',
				question: String(row.label ?? row.name ?? '').trim(),
				type,
				options: row.options,
				validation: {
					required:
						typeof row.required === 'boolean' ? row.required : true,
				},
				placeholder: row.placeholder,
				help: row.help,
				defaultValue: row.defaultValue,
				allowOther: false,
			},
			startIndex + out.length,
		);
		if (!resolved) {
			continue;
		}
		// select 必须至少有一个选项，否则降级为单行文本避免无效控件
		if (kind === 'select' && resolved.options.length === 0) {
			out.push({ ...resolved, kind: 'input' });
			continue;
		}
		out.push(resolved);
	}
	return out;
}
