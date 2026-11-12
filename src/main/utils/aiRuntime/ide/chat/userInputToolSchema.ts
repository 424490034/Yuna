/**
 * request_user_input 工具的输入契约：结构化字段类型、校验规则与选项备注开关。
 * 单问/多选/文本/数字共用一套可选字段，缺省保持既有单选语义。
 */
import { z } from 'zod';

/** 工具描述（会话主循环与团队规划器共用） */
export const REQUEST_USER_INPUT_DESCRIPTION =
	'Ask the user a rich form and wait for their answers. ' +
	'Use fields[] for a real form: each field has name/label/type (text|textarea|select|boolean|number), ' +
	'optional options/defaultValue/placeholder/help and required (default true). ' +
	'A form with defaultValue can be submitted automatically on timeout. ' +
	'Legacy questions[] (single/multiple/text/number) remain supported. ' +
	'Choice questions need 2-6 options; validation accepts required/min/max/minLength/maxLength.';

/** 字段类型枚举 */
const fieldKindSchema = z.enum([
	'single',
	'multiple',
	'text',
	'input',
	'textarea',
	'select',
	'boolean',
	'number',
]);

/** 表单字段类型枚举 */
const fieldTypeSchema = z.enum(['text', 'textarea', 'select', 'boolean', 'number']);

/** 字段默认值枚举 */
const fieldDefaultValueSchema = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.array(z.string()),
]);

/** 校验规则 schema */
const validationSchema = z.object({
	required: z.boolean().optional().describe('Whether the field needs an answer (default true)'),
	min: z.number().optional().describe('Minimum value for number fields'),
	max: z.number().optional().describe('Maximum value for number fields'),
	minLength: z.number().int().nonnegative().optional().describe('Minimum text length'),
	maxLength: z.number().int().nonnegative().optional().describe('Maximum text length'),
});

/** 选项 schema */
const optionSchema = z.object({
	label: z.string().min(1).describe('Option label'),
	value: z.string().optional().describe('Option value (defaults to label)'),
	description: z.string().optional().describe('Optional option description'),
});

/** 问题 schema */
const questionSchema = z.object({
	id: z.string().optional().describe('Stable question id'),
	name: z.string().optional().describe('Answer key (defaults to id)'),
	header: z.string().optional().describe('Short section header shown above the question'),
	label: z.string().optional().describe('Field label'),
	question: z.string().min(1).describe('The question text'),
	kind: fieldKindSchema.optional().describe('Legacy field kind (default single)'),
	type: fieldTypeSchema.optional().describe('Field type: text|textarea|select|boolean|number'),
	multiple: z.boolean().optional().describe('Shorthand for kind=multiple'),
	options: z.array(optionSchema).max(6).optional().describe('2-6 options for choice fields'),
	placeholder: z.string().optional().describe('Placeholder for text/number fields'),
	help: z.string().optional().describe('Helper text shown under the field'),
	defaultValue: fieldDefaultValueSchema.optional().describe('Prefilled/default value'),
	allowOther: z.boolean().optional().describe('Offer a free-text Other answer (choice fields, default true)'),
	allowNotes: z.boolean().optional().describe('Let the user attach a note to any option, chosen or not'),
	validation: validationSchema.optional().describe('Field-level validation rules'),
});

/** 富表单字段 schema */
const fieldSchema = z.object({
	name: z.string().min(1).describe('Answer key returned in the answers map'),
	label: z.string().optional().describe('Field label'),
	type: fieldTypeSchema.describe('text | textarea | select | boolean | number'),
	options: z.array(optionSchema).max(20).optional().describe('Options for select fields'),
	required: z.boolean().optional().describe('Whether the field must be answered (default true)'),
	defaultValue: fieldDefaultValueSchema.optional().describe('Prefilled value and timeout default'),
	placeholder: z.string().optional().describe('Placeholder text'),
	help: z.string().optional().describe('Helper text shown under the field'),
});

/** 工具输入 schema */
export const requestUserInputInputSchema = z.object({
	questions: z.array(questionSchema).min(1).max(3).optional().describe('Legacy questions to ask'),
	fields: z.array(fieldSchema).min(1).max(20).optional().describe('Rich form fields'),
});

/** 工具输入类型 */
export type RequestUserInputToolInput = z.infer<typeof requestUserInputInputSchema>;
