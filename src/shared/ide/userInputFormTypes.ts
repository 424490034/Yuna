/**
 * 用户输入提问表单的类型契约：字段类型、校验规则、提交答案与选项备注。
 */

/** 字段类型：单选 / 多选 / 多行文本 / 数字 */
export type UserInputFieldKind = 'single' | 'multiple' | 'text' | 'number';

/** 合法字段类型集合 */
export const USER_INPUT_FIELD_KINDS: readonly UserInputFieldKind[] = [
	'single',
	'multiple',
	'text',
	'number',
];

/** 多选与自定义答案共用的保留取值 */
export const USER_INPUT_OTHER_VALUE = '__other__';

/** 单选/多选选项（归一化后 description 一定存在） */
export interface UserInputChoice {
	label: string;
	description: string;
}

/** 原始选项载荷（description 可缺省） */
export interface UserInputOptionInput {
	label: string;
	description?: string;
}

/** 字段校验规则（required 缺省为 true） */
export interface UserInputValidation {
	required?: boolean;
	min?: number;
	max?: number;
	minLength?: number;
	maxLength?: number;
}

/** 原始问题载荷（兼容旧的 questions + options 形状） */
export interface UserInputQuestion {
	id?: string;
	header?: string;
	question: string;
	kind?: UserInputFieldKind;
	multiple?: boolean;
	options?: UserInputOptionInput[];
	validation?: UserInputValidation;
	placeholder?: string;
	allowOther?: boolean;
	allowNotes?: boolean;
}

/** 归一化后的问题 */
export interface ResolvedUserInputQuestion {
	id: string;
	header: string;
	question: string;
	kind: UserInputFieldKind;
	options: UserInputChoice[];
	validation: UserInputValidation;
	placeholder: string;
	allowOther: boolean;
	allowNotes: boolean;
}

/** 单个字段的提交值：文本、选项数组或数字 */
export type UserInputAnswerValue = string | string[] | number;

/** 提交答案映射（键为问题 id） */
export type UserInputAnswers = Record<string, UserInputAnswerValue>;

/** 附着在单个选项上的备注（未选中的选项也可以有） */
export interface UserInputOptionNote {
	questionId: string;
	option: string;
	text: string;
}

/** 字段级错误（结构由渲染层翻译成当前语言的提示） */
export type UserInputFieldError =
	| { code: 'required' }
	| { code: 'notNumber' }
	| { code: 'min'; min: number }
	| { code: 'max'; max: number }
	| { code: 'minLength'; minLength: number }
	| { code: 'maxLength'; maxLength: number };

/** 表单校验结果 */
export interface UserInputFormError {
	questionId: string;
	error: UserInputFieldError;
}

/** 答案草稿（渲染层受控状态） */
export interface UserInputAnswerDraft {
	selected: string;
	selectedValues: string[];
	text: string;
	notes: Record<string, string>;
}

/** 创建空草稿 */
export function createUserInputAnswerDraft(): UserInputAnswerDraft {
	return { selected: '', selectedValues: [], text: '', notes: {} };
}
