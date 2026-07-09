// info AskUserQuestion 工具 — 允许 AI 模型向用户提出结构化问题
// info F36 核心工具：使用 needsApproval 机制暂停 AI 流，等待用户回答
// info forceApproval: true = 始终需要审批，即使 bypassPermissions 模式也不例外
// info D5: 添加 outputSchema + strict + toModelOutput，统一返回 toolOk 包装

import * as z from 'zod';
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolOk } from '../_shared/toolResult';

// info 单个选项
const askUserQuestionOptionSchema = z.object({
  label: z.string().describe('选项显示文本'),
  description: z.string().describe('选项的补充说明').optional(),
});

// info 单个问题
const askUserQuestionItemSchema = z.object({
  question: z.string().describe('向用户提出的问题文本'),
  header: z.string().describe('短标签（最多12字符），用于 UI 中的 chip/tag 显示'),
  options: z.array(askUserQuestionOptionSchema).min(2).max(4).describe('可选择项列表（2-4个选项）'),
  multiSelect: z.boolean().default(false).describe('是否允许多选，默认 false').optional(),
});

// info AskUserQuestion 工具参数 Schema
const askUserQuestionSchema = z.object({
  questions: z.array(askUserQuestionItemSchema).min(1).max(4).describe('问题列表（1-4个问题）'),
  answers: z.record(z.string(), z.string()).describe('用户答案（审批通过后由 updatedInput 填入，工具内部不直接接受）').optional(),
});

// info AskUserQuestion 工具参数类型
type AskUserQuestionParams = {
  questions: Array<{
    question: string;
    header: string;
    options: Array<{ label: string; description?: string }>;
    multiSelect?: boolean;
  }>;
  answers?: Record<string, string>;
};

// info D5: 提问成功输出 Schema — 含问题列表和可选答案
const askUserQuestionSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    questions: z.array(z.object({
      question: z.string().describe('问题文本'),
      header: z.string().describe('短标签'),
      options: z.array(z.object({
        label: z.string().describe('选项显示文本'),
        description: z.string().optional().describe('选项补充说明'),
      })).describe('选项列表'),
      multiSelect: z.boolean().optional().describe('是否多选'),
    })).describe('问题列表'),
    answers: z.record(z.string(), z.string()).optional().describe('用户答案（有答案时存在）'),
  }),
});

// info D5: 提问输出 Schema — 仅成功态（此工具无错误路径）
export const askUserQuestionOutputSchema = askUserQuestionSuccessSchema;

// info D5: 提问输出类型
export type AskUserQuestionOutput = z.infer<typeof askUserQuestionOutputSchema>;

// info D5: 把 execute 返回值转为模型可见内容
// info 成功透传 details 让模型看到结构化的问题和答案
function askUserQuestionModelOutput(output: unknown): ToolModelOutput {
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

// info AskUserQuestion 工具定义
// info forceApproval: true = 始终需要审批，审批通过后 args.answers 由 SDK 通过 updatedInput 填入
export const askUserQuestion: AnyAgentTool<AskUserQuestionParams> = {
  name: 'askUserQuestion',
  description:
    '向用户提出结构化问题以收集信息。' +
    '使用场景：1. 需要用户做出选择时；2. 需要澄清模糊意图时；3. 需要确认关键决策时。' +
    '支持单选和多选，最多4个问题，每个问题2-4个选项。',
  parameters: askUserQuestionSchema,
  // info F36: 强制审批 — 始终需要用户响应
  forceApproval: true,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: askUserQuestionOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 成功透传 details
  toModelOutput: ({ output }) => askUserQuestionModelOutput(output),
  execute: async (params: AskUserQuestionParams): Promise<unknown> => {
    const { questions, answers } = params;

    // info D5: 统一返回 toolOk 包装（不再返回纯字符串），让 outputSchema 能约束返回结构
    // info 审批通过后 answers 由 updatedInput 填入
    if (answers && Object.keys(answers).length > 0) {
      return toolOk({
        summary: '用户已回答',
        details: {
          questions,
          answers,
        },
      });
    }

    // info 无答案时返回问题摘要（模型可据此告知用户待回答问题）
    return toolOk({
      summary: '等待用户回答',
      details: {
        questions,
      },
    });
  },
};
