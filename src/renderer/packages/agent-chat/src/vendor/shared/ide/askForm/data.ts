/**
 * ask 表单的提交数据、默认值、校验与问答文本生成。
 */
import { spansText } from './spans';
import type {
	ChoiceField,
	FormBlock,
	FormField,
	HtmlForm,
	HtmlFormData,
	HtmlFormValue,
	OptionNote,
	TextField,
	FormAnswer,
} from './types';

/** UI 自动追加的“其他”选项文案 */
export const OTHER_LABEL = 'Other';

/** 是否按数组提交（多选组或多选下拉） */
export function isArrayChoice(field: ChoiceField): boolean {
	return field.multi && field.options.length > 1;
}

/** 计算选择题提交值；未选择返回 undefined，填空的“其他”视为未答 */
export function choiceValue(
	field: ChoiceField,
	checked: ReadonlySet<number>,
	other?: string,
): HtmlFormValue | undefined {
	const typed = field.other ? other?.trim() : undefined;
	const values = field.options.flatMap((option, index) =>
		checked.has(index) && !option.disabled ? [option.value] : [],
	);
	if (isArrayChoice(field)) {
		return typed ? [...values, typed] : values;
	}
	return typed || values[0];
}

/** 计算文本字段提交值：number/range 转数字，其余保留文本 */
export function textValue(field: TextField, text: string): HtmlFormValue {
	if ((field.type === 'number' || field.type === 'range') && text.trim() !== '') {
		const numeric = Number(text);
		if (Number.isFinite(numeric)) {
			return numeric;
		}
	}
	return text;
}

/** 字段校验错误；通过时返回 undefined */
export function fieldError(
	field: FormField,
	value: HtmlFormValue | undefined,
): string | undefined {
	if (field.kind === 'choice') {
		const empty = value === undefined || (Array.isArray(value) && value.length === 0);
		if (!field.required || !empty) {
			return undefined;
		}
		return isArrayChoice(field) ? 'Select at least one' : 'Required';
	}
	const text = value === undefined ? '' : String(value);
	if (text.trim() === '') {
		return field.required ? 'Required' : undefined;
	}
	if (field.type === 'number' || field.type === 'range') {
		const numeric = Number(text);
		if (!Number.isFinite(numeric)) {
			return 'Enter a number';
		}
		if (field.min !== undefined && numeric < field.min) {
			return `Must be at least ${field.min}`;
		}
		if (field.max !== undefined && numeric > field.max) {
			return `Must be at most ${field.max}`;
		}
	}
	if (field.minLength !== undefined && text.length < field.minLength) {
		return `Needs at least ${field.minLength} characters`;
	}
	if (field.maxLength !== undefined && text.length > field.maxLength) {
		return `At most ${field.maxLength} characters`;
	}
	if (field.type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(text)) {
		return 'Enter an email address';
	}
	if (field.type === 'url' && !isValidUrl(text)) {
		return 'Enter a full URL';
	}
	if (field.pattern && compilePattern(field.pattern)?.test(text) === false) {
		return `Must match ${field.pattern.length > 40 ? `${field.pattern.slice(0, 39)}…` : field.pattern}`;
	}
	return undefined;
}

/** 按 HTML 规则锚定匹配 pattern；非法正则返回 undefined */
function compilePattern(pattern: string): RegExp | undefined {
	for (const flags of ['v', 'u'] as const) {
		try {
			return new RegExp(`^(?:${pattern})$`, flags);
		} catch {
			// info 换下一个 flags 重试
		}
	}
	return undefined;
}

/** 判断是否为完整 URL */
function isValidUrl(text: string): boolean {
	try {
		new URL(text);
		return true;
	} catch {
		return false;
	}
}

/** 未作答时提交的数据：隐藏字段 + 预选选项 + 预填文本 */
export function defaultFormData(form: HtmlForm): HtmlFormData {
	const data: HtmlFormData = {};
	for (const [name, value] of form.hidden) {
		data[name] = value;
	}
	for (const field of form.fields) {
		if (!field.name) {
			continue;
		}
		const checked = new Set(
			field.kind === 'choice'
				? field.options.flatMap((option, index) => (option.checked ? [index] : []))
				: [],
		);
		const value =
			field.kind === 'text' ? textValue(field, field.value) : choiceValue(field, checked);
		if (value !== undefined) {
			data[field.name] = value;
		}
	}
	return data;
}

/** 每个字段对应的问题文本：自身标签 → 前一个文本块 → 分组标题 → 单选项标签 → 字段名 */
export function fieldQuestions(form: HtmlForm): Map<FormField, string> {
	const questions = new Map<FormField, string>();
	for (const section of form.sections) {
		const title = spansText(section.title);
		let caption = '';
		for (const block of section.blocks) {
			if (block.kind === 'field') {
				const field = block.field;
				const own = spansText(field.label);
				const lone =
					field.kind === 'choice' && field.options.length === 1
						? spansText(field.options[0]?.label ?? [])
						: '';
				questions.set(field, oneLine(own || caption || title || lone || field.name));
				caption = '';
				continue;
			}
			caption = block.kind === 'text' ? spansText(block.spans) : '';
		}
	}
	return questions;
}

/** 上下文区块的纯文本；字段与图片返回 undefined */
export function blockText(block: FormBlock): string | undefined {
	switch (block.kind) {
		case 'text':
			return spansText(block.spans);
		case 'pre':
			return block.text;
		case 'list':
			return block.items
				.map((item, index) => `${block.ordered ? `${index + 1}.` : '-'} ${spansText(item)}`)
				.join('\n');
		case 'table':
			return block.rows
				.map((cells) => cells.map((cell) => spansText(cell)).join(' | '))
				.join('\n');
		default:
			return undefined;
	}
}

/** 表单的标题与上下文文本（去掉与字段问题重复的部分） */
export function formContext(form: HtmlForm): string[] {
	const questions = new Set<string>();
	for (const [field, question] of fieldQuestions(form)) {
		if (field.name) {
			questions.add(question);
		}
	}
	const parts: string[] = [];
	for (const section of form.sections) {
		const texts = [spansText(section.title).trim(), ...section.blocks.map(blockText)];
		for (const text of texts) {
			if (text?.trim() && !questions.has(oneLine(text))) {
				parts.push(text);
			}
		}
	}
	return parts;
}

/** 每个字段的上下文文本（逐字段提问时使用） */
export function fieldContexts(form: HtmlForm): Map<FormField, string> {
	const questions = fieldQuestions(form);
	const parts = new Map<FormField, string[]>();
	let pending: string[] = [];
	let last: string[] | undefined;
	for (const section of form.sections) {
		const title = spansText(section.title).trim();
		if (title) {
			pending.push(title);
		}
		let owner: string[] | undefined;
		let ownerEnd = 0;
		for (const [index, block] of section.blocks.entries()) {
			if (block.kind === 'field') {
				if (!block.field.name) {
					continue;
				}
				const question = questions.get(block.field);
				const own = pending.filter((part) => oneLine(part) !== question);
				parts.set(block.field, own);
				pending = [];
				last = own;
				owner = own;
				const end = block.optionsEnd ?? 0;
				const intervening = section.blocks.some(
					(later, at) => at > index && at < end && later.kind === 'field' && later.field.name,
				);
				ownerEnd = intervening ? 0 : end;
				continue;
			}
			const text = blockText(block);
			if (!text?.trim()) {
				continue;
			}
			if (owner && index < ownerEnd) {
				owner.push(text);
			} else {
				pending.push(text);
			}
		}
	}
	last?.push(...pending);
	const contexts = new Map<FormField, string>();
	for (const [field, own] of parts) {
		contexts.set(field, own.join('\n\n'));
	}
	return contexts;
}

/** 所有命名字段的问答列表，选项值展示为标签 */
export function formAnswers(form: HtmlForm, data: HtmlFormData): FormAnswer[] {
	const questions = fieldQuestions(form);
	const answers: FormAnswer[] = [];
	for (const field of form.fields) {
		if (!field.name) {
			continue;
		}
		answers.push({
			name: field.name,
			question: questions.get(field) ?? field.name,
			answer: answerText(field, data[field.name]),
		});
	}
	return answers;
}

/** 单个字段答案的展示文本 */
function answerText(field: FormField, value: HtmlFormValue | undefined): string {
	if (value === undefined) {
		return '';
	}
	if (field.kind === 'text') {
		return String(value);
	}
	const labelOf = (raw: string): string => {
		const option = field.options.find((candidate) => candidate.value === raw);
		if (option) {
			return oneLine(spansText(option.label)) || raw;
		}
		return field.other ? `${OTHER_LABEL}: ${raw}` : raw;
	};
	return Array.isArray(value) ? value.map(labelOf).join(', ') : labelOf(String(value));
}

/** 归一化外部提交的表单数据：只保留字符串、有限数字与字符串数组 */
export function coerceFormData(raw: unknown): HtmlFormData {
	const data: HtmlFormData = {};
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return data;
	}
	for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
		const name = key.trim();
		if (!name) {
			continue;
		}
		if (typeof value === 'string') {
			data[name] = value;
			continue;
		}
		if (typeof value === 'number' && Number.isFinite(value)) {
			data[name] = value;
			continue;
		}
		if (Array.isArray(value)) {
			const list = value.filter(
				(item): item is string => typeof item === 'string' && item.trim() !== '',
			);
			if (list.length > 0) {
				data[name] = list;
			}
		}
	}
	return data;
}

/** 归一化选项备注列表 */
export function coerceOptionNotes(raw: unknown): OptionNote[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const notes: OptionNote[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			continue;
		}
		const row = item as Record<string, unknown>;
		const name = typeof row.name === 'string' ? row.name.trim() : '';
		const question = typeof row.question === 'string' ? row.question.trim() : '';
		const option = typeof row.option === 'string' ? row.option.trim() : '';
		const value = typeof row.value === 'string' ? row.value : '';
		const text = typeof row.text === 'string' ? row.text.trim() : '';
		if (!name || !option || !text) {
			continue;
		}
		notes.push({ name, question, option, value, text });
	}
	return notes;
}

/** 汇总选项备注（键为 `name\0value`） */
export function buildOptionNotes(
	form: HtmlForm,
	notes: ReadonlyMap<string, string>,
): OptionNote[] {
	const questions = fieldQuestions(form);
	const out: OptionNote[] = [];
	for (const field of form.fields) {
		if (field.kind !== 'choice' || !field.name) {
			continue;
		}
		for (const option of field.options) {
			const text = notes.get(`${field.name}\0${option.value}`)?.trim();
			if (!text) {
				continue;
			}
			out.push({
				name: field.name,
				question: questions.get(field) ?? field.name,
				option: oneLine(spansText(option.label)),
				value: option.value,
				text,
			});
		}
	}
	return out;
}

/** 单行化文本 */
export function oneLine(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

/** 持久化快照用表单：移除内联图片数据，避免 gate 记录被 base64 撑大 */
export function stripAskFormMedia(form: HtmlForm): HtmlForm {
	return {
		...form,
		sections: form.sections.map((section) => ({
			...section,
			blocks: section.blocks.map((block) => {
				if (block.kind === 'image' && block.src.startsWith('data:')) {
					return { ...block, src: '', error: 'image omitted from snapshot' };
				}
				if (block.kind === 'svg' && block.dataUrl) {
					return { ...block, dataUrl: undefined, error: 'image omitted from snapshot' };
				}
				return block;
			}),
		})),
	};
}