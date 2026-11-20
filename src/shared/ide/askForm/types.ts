/**
 * ask 表单（HTML form）解析与提交的共享类型：主进程解析后下发，渲染层按同一模型绘制。
 */

/** 行内文本样式 */
export type FormSpanStyle = 'code' | 'strong' | 'em';

/** 行内文本片段 */
export interface FormSpan {
	/** 文本内容，`\n` 表示硬换行 */
	text: string;
	/** 强调样式 */
	style?: FormSpanStyle;
}

/** 单个选项 */
export interface ChoiceOption {
	/** 提交值 */
	value: string;
	/** 展示文本 */
	label: FormSpan[];
	/** 是否预选 */
	checked: boolean;
	/** 是否禁用 */
	disabled: boolean;
}

/** 单选框组、复选框组或下拉框 */
export interface ChoiceField {
	/** 字段种类 */
	kind: 'choice';
	/** 提交键名 */
	name: string;
	/** 是否多选 */
	multi: boolean;
	/** 是否来自 select（单行下拉） */
	select: boolean;
	/** 是否由 UI 自动追加“其他”自由输入 */
	other: boolean;
	/** 控件自身标签 */
	label: FormSpan[];
	/** 选项列表 */
	options: ChoiceOption[];
	/** 是否必填 */
	required: boolean;
}

/** 单行输入或文本域 */
export interface TextField {
	/** 字段种类 */
	kind: 'text';
	/** 提交键名 */
	name: string;
	/** 输入类型（text/number/date/email/url 等） */
	type: string;
	/** 是否多行 */
	multiline: boolean;
	/** 控件自身标签 */
	label: FormSpan[];
	/** 预填值 */
	value: string;
	/** 占位提示 */
	placeholder: string;
	/** 是否必填 */
	required: boolean;
	/** 数字下限 */
	min?: number;
	/** 数字上限 */
	max?: number;
	/** 正则约束 */
	pattern?: string;
	/** 最短长度 */
	minLength?: number;
	/** 最长长度 */
	maxLength?: number;
	/** 文本域行数 */
	rows: number;
}

/** 表单字段 */
export type FormField = ChoiceField | TextField;

/** 表单区块 */
export type FormBlock =
	| { kind: 'text'; spans: FormSpan[]; heading: boolean }
	| { kind: 'list'; items: FormSpan[][]; ordered: boolean }
	| { kind: 'pre'; text: string }
	| { kind: 'table'; rows: FormSpan[][][]; headerRows: number }
	| { kind: 'image'; src: string; alt: string; error?: string }
	| { kind: 'svg'; markup: string; alt: string; dataUrl?: string; error?: string }
	| { kind: 'field'; field: FormField; optionsEnd?: number };

/** 表单分组（fieldset 或松散内容） */
export interface FormSection {
	/** 分组标题 */
	title: FormSpan[];
	/** 区块列表 */
	blocks: FormBlock[];
	/** 是否来自 fieldset */
	fieldset: boolean;
}

/** 解析后的表单 */
export interface HtmlForm {
	/** 分组列表 */
	sections: FormSection[];
	/** 按文档顺序的字段列表 */
	fields: FormField[];
	/** 隐藏字段 */
	hidden: [name: string, value: string][];
}

/** 表单提交值 */
export type HtmlFormValue = string | number | string[];

/** 表单提交数据（按字段 name 索引） */
export type HtmlFormData = Record<string, HtmlFormValue>;

/** ask 提交结果 */
export interface AskSubmission {
	/** 表单数据 */
	data: HtmlFormData;
	/** 选项备注 */
	optionNotes?: OptionNote[];
	/** 是否因超时提交 */
	timedOut?: boolean;
	/** 是否被取消 */
	aborted?: boolean;
}

/** 单个字段的问题与答案 */
export interface FormAnswer {
	/** 字段 name */
	name: string;
	/** 问题文本 */
	question: string;
	/** 答案文本 */
	answer: string;
}

/** 选项备注 */
export interface OptionNote {
	/** 字段 name */
	name: string;
	/** 问题文本 */
	question: string;
	/** 选项展示文本 */
	option: string;
	/** 选项提交值 */
	value: string;
	/** 备注内容 */
	text: string;
}
