// info AskUserQuestion 工具 — 允许 AI 模型向用户提出结构化问题
// info F36 核心工具：使用 needsApproval 机制暂停 AI 流，等待用户回答
// info 作为 ToolRegistry 内置工具注册，始终需要审批

import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { catalogToolDesc } from './catalogToolDesc';

/** askUserQuestion 工具描述（目录覆盖优先） */
const ASK_USER_QUESTION_DESC =
  '向用户提出结构化问题以收集信息。使用场景：1. 需要用户做出选择时；2. 需要澄清模糊意图时；3. 需要确认关键决策时。支持单选和多选，最多4个问题，每个问题2-4个选项。';

// info 单个选项 Schema
const optionSchema = z.object({
  label: z.string().describe('选项显示文本'),
  description: z.string().optional().describe('选项的补充说明'),
});

// info 单个问题 Schema
const questionSchema = z.object({
  question: z.string().describe('向用户提出的问题文本'),
  header: z.string().describe('短标签（最多12字符），用于 UI 中的 chip/tag 显示'),
  options: z
    .array(optionSchema)
    .min(2)
    .max(4)
    .describe('可选择项列表（2-4个选项）'),
  multiSelect: z
    .boolean()
    .optional()
    .default(false)
    .describe('是否允许多选，默认 false'),
});

// info AskUserQuestion 工具参数 Schema
const askUserQuestionSchema = z.object({
  questions: z
    .array(questionSchema)
    .min(1)
    .max(4)
    .describe('问题列表（1-4个问题）'),
  answers: z
    .record(z.string(), z.string())
    .optional()
    .describe('用户答案（审批通过后由 updatedInput 填入）'),
});

// info AskUserQuestion 工具参数类型
type AskUserQuestionInput = z.infer<typeof askUserQuestionSchema>;

// info 格式化用户答案返回给模型
function formatAnswers(
  questions: AskUserQuestionInput['questions'],
  answers: Record<string, string>,
): string {
  const parts: string[] = ['用户已回答以下问题：'];

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const questionKey = `question_${i}`;
    const answer = answers[questionKey];

    if (answer) {
      const selectedLabels = answer
        .split(',')
        .map((val) => {
          const idx = parseInt(val, 10);
          return q.options[idx]?.label ?? val;
        })
        .join(', ');
      parts.push(`- ${q.header}: ${selectedLabels}`);
    } else {
      parts.push(`- ${q.header}: 未回答`);
    }
  }

  return parts.join('\n');
}

// info 创建 AskUserQuestion 工具 ToolEntry
export function createAskUserQuestionToolEntry(): ToolEntry {
  return {
    name: 'askUserQuestion',
    namespace: 'builtin',
    description: catalogToolDesc('tool.askUserQuestion', ASK_USER_QUESTION_DESC),
    defer: 'never',
    applies: () => true,
    tool: aiTool({
      description: ASK_USER_QUESTION_DESC,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: askUserQuestionSchema as any,
      // info F36: 始终需要用户审批
      needsApproval: async () => true,
      execute: async (input: AskUserQuestionInput): Promise<unknown> => {
        const { questions, answers } = input;

        // info 审批通过后 answers 由 updatedInput 填入
        if (answers && Object.keys(answers).length > 0) {
          return formatAnswers(questions, answers);
        }

        // info 无答案时返回问题摘要（模型可据此告知用户待回答问题）
        const questionSummaries = questions
          .map((q, i) => `${i + 1}. [${q.header}] ${q.question}`)
          .join('\n');
        return `已向用户提出以下问题，等待回答：\n${questionSummaries}`;
      },
    }),
  };
}
