/**
 * goalTool — goal 模型通道工具（IDE goals/tools/goal-tool.ts 1:1）
 * 五 op 分派宿主 runtime；description 为 IDE prompts/tools/goal.md 中文对译（PAR-33~40）
 */

import { z } from 'zod';
import {
  Goal,
  remainingTokens,
  completionBudgetReport,
} from './goalModeCore';
import {
  computeGoalBudgetProgress,
  formatGoalBudgetProgress,
  goalBudgetInputFromGoal,
  type GoalBudgetProgress,
} from './goalBudgetProgress';
import { GoalModeRuntime } from './goalModeRuntime';

/** 工具入参 schema（IDE goalSchema 同形：op 五枚举 + objective 可选 + token_budget 正整数） */
export const goalToolInputSchema = z.object({
  op: z.enum(['create', 'get', 'complete', 'resume', 'drop']),
  objective: z.string().optional(),
  token_budget: z.number().int().optional(),
});

/** 工具入参类型 */
export type GoalToolInput = z.infer<typeof goalToolInputSchema>;

/** 工具响应结构（IDE GoalToolResponse 同形） */
export interface GoalToolResponse {
  goal: Goal | null;
  remainingTokens: number | null;
  completionBudgetReport: string | null;
  /** 结构化预算进度（无 goal 为 null；展示/日志可用） */
  budgetProgress: GoalBudgetProgress | null;
}

/**
 * 组装工具响应（IDE buildGoalToolResponse 1:1）
 * @param goal 当前 goal（可空）
 * @param options includeCompletionReport：complete op 时附预算报告
 */
export function buildGoalToolResponse(
  goal: Goal | null | undefined,
  options?: { includeCompletionReport?: boolean },
): GoalToolResponse {
  const resolvedGoal = goal ?? null;
  return {
    goal: resolvedGoal,
    remainingTokens: remainingTokens(resolvedGoal),
    completionBudgetReport:
      options?.includeCompletionReport && resolvedGoal?.status === 'complete'
        ? completionBudgetReport(resolvedGoal)
        : null,
    budgetProgress: resolvedGoal
      ? computeGoalBudgetProgress(goalBudgetInputFromGoal(resolvedGoal))
      : null,
  };
}

/**
 * create 参数校验（IDE validateCreateParams 1:1，错误文案保留英文）
 * @param params 工具入参
 */
function validateCreateParams(params: GoalToolInput): {
  objective: string;
  tokenBudget?: number;
} {
  const objective = params.objective?.trim();
  if (!objective) {
    throw new Error('objective is required when op=create');
  }
  const tokenBudget = params.token_budget;
  if (
    tokenBudget !== undefined &&
    (!Number.isInteger(tokenBudget) || tokenBudget <= 0)
  ) {
    throw new Error('token_budget must be a positive integer when provided');
  }
  return { objective, tokenBudget: tokenBudget as number | undefined };
}

/** 工具描述（IDE prompts/tools/goal.md 中文对译，五 op 契约逐条保留） */
const GOAL_TOOL_DESCRIPTION = `Manage active goal-mode objective.

Single \`op\` field:
- \`create\`: starts goal; enables goal mode. Requires \`objective\`; optional positive \`token_budget\`. Only when no goal exists and none is paused.
- \`get\`: returns current active/paused goal and remaining token budget.
- \`resume\`: re-activates paused goal for continued work.
- \`complete\`: marks goal complete only when actually done and every deliverable verified against current evidence. NEVER because budget low or turn ending.
- \`drop\`: discards current goal without completing it.

Paused goal from \`get\` → MUST \`resume\` before continuing work.`;

/**
 * 构造 goal 工具注册条目（buildIdeToolSet 条件注册消费）
 * @param runtime 线程绑定的 GoalModeRuntime
 */
export function createGoalToolEntry(runtime: GoalModeRuntime): {
  name: 'goal';
  description: string;
  inputSchema: typeof goalToolInputSchema;
  execute: (input: GoalToolInput) => Promise<string>;
} {
  return {
    name: 'goal',
    description: GOAL_TOOL_DESCRIPTION,
    inputSchema: goalToolInputSchema,
    execute: async (params: GoalToolInput): Promise<string> => {
      let response: GoalToolResponse;
      if (params.op === 'create') {
        const created = await runtime.createGoal(validateCreateParams(params));
        response = buildGoalToolResponse(created.goal);
      } else if (params.op === 'get') {
        const state = runtime.peekState();
        response = buildGoalToolResponse(state?.goal ?? null);
      } else if (params.op === 'resume') {
        const resumed = await runtime.resumeGoal();
        response = buildGoalToolResponse(resumed.goal);
      } else if (params.op === 'drop') {
        const dropped = await runtime.dropGoal();
        response = buildGoalToolResponse(dropped ?? null);
      } else {
        const completed = await runtime.completeGoalFromTool();
        response = buildGoalToolResponse(completed, {
          includeCompletionReport: true,
        });
      }
      // info 文本回复格式（IDE execute 1:1）
      let text: string;
      if (response.goal) {
        text = `Goal: ${response.goal.objective}\nStatus: ${response.goal.status}\nTokens: ${response.goal.tokensUsed} used`;
        if (response.goal.tokenBudget !== undefined) {
          text += ` / ${response.goal.tokenBudget} budget`;
        }
        if (response.remainingTokens !== null) {
          text += `\nRemaining tokens: ${response.remainingTokens}`;
        }
        if (response.budgetProgress) {
          text += `\nBudget progress: ${formatGoalBudgetProgress(response.budgetProgress)}`;
        }
        if (response.completionBudgetReport) {
          text += `\n\n${response.completionBudgetReport}`;
        }
      } else {
        text = 'No active goal.';
      }
      return text;
    },
  };
}
