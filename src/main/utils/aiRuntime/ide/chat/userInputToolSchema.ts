/**
 * request_user_input 工具的输入契约：结构化字段类型、校验规则与选项备注开关。
 * 单问/多选/文本/数字共用一套可选字段，缺省保持既有单选语义。
 */
import { z } from 'zod';

/** 工具描述（会话主循环与团队规划器共用） */
export const REQUEST_USER_INPUT_DESCRIPTION =
	'Ask the user 1-3 structured questions and wait for their answers. ' +
	'Each question is single-choice by default; set kind to "multiple" for a checkbox group, ' +
	'"text" for a multiline answer, or "number" for numeric input. ' +
	'Option questions need 2-6 options; text/number questions need no options. ' +
	'Use validation for required/min/max/minLength/maxLength and allowNotes to let the user note choices.';

/** 字段类型枚举 */
const fieldKindSchema = z.enum(['single', 'multiple', 'text', 'number']);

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
	description: z.string().optional().describe('Optional option description'),
});

/** 问题 schema */
const questionSchema = z.object({
	id: z.string().optional().describe('Stable question id'),
	header: z.string().optional().describe('Short section header shown above the question'),
	question: z.string().min(1).describe('The question text'),
	kind: fieldKindSchema.optional().describe('single | multiple | text | number (default single)'),
	multiple: z.boolean().optional().describe('Shorthand for kind=multiple'),
	options: z.array(optionSchema).max(6).optional().describe('2-6 options for single/multiple'),
	placeholder: z.string().optional().describe('Placeholder for text/number fields'),
	allowOther: z.boolean().optional().describe('Offer a free-text Other answer (choice fields, default true)'),
	allowNotes: z.boolean().optional().describe('Let the user attach a note to any option, chosen or not'),
	validation: validationSchema.optional().describe('Field-level validation rules'),
});

/** 工具输入 schema */
export const requestUserInputInputSchema = z.object({
	questions: z.array(questionSchema).min(1).max(3).describe('Questions to ask'),
});

/** 工具输入类型 */
export type RequestUserInputToolInput = z.infer<typeof requestUserInputInputSchema>;
