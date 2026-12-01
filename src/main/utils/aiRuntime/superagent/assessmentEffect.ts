// info Assessment effect handler：把一条评估喂给 orchestrator 无头轮，模型经工具集路由/判定
// info 显式批次走 orchestrator_route；推断批次走 orchestrator_eval + orchestrator_eval_decide
// info 模型未产出决定（超时/失败）时抛错交给 effect 层退避重试

import type { SuperAgentEngine } from './engine';
import type { ToolDefinition } from './tools/mainTools';
import {
  ORCHESTRATOR_THREAD_ID,
  orchestratorTaskPrompt,
  type DispatchOrchestratorTurn,
} from './assessmentRunner';
import type { Evaluation } from './evalCore';

/** handler 依赖 */
export interface AssessmentEffectDeps {
  /** Engine 门面（candidate/decide/acceptExplicit 的唯一来源） */
  engine: SuperAgentEngine;
  /** 按 id 找评估（找不到视为已结算，直接出队） */
  findEvaluation(evaluationId: string): Evaluation | undefined;
  /** Main Session 工具集（每次评估轮现取，策略/设置即时生效） */
  tools(): ToolDefinition[];
  /** 派发一轮 orchestrator 对话 */
  dispatchTurn: DispatchOrchestratorTurn;
  /** 当前时刻 */
  now(): string;
}

/**
 * 构造 assessment effect handler。
 * @param deps 依赖
 * @returns effect 执行函数（入参为 enqueue 时的 value）
 */
export function createAssessmentEffectHandler(deps: AssessmentEffectDeps) {
  return async (payload: { triggerId: string }): Promise<void> => {
    /** 批次主候选（决定与路由都以它为轴） */
    const evaluation = deps.findEvaluation(payload.triggerId);
    if (!evaluation) {
      // info 评估已被决定清理：视为完成，直接成功出队
      return;
    }
    const triggerId = evaluation.primaryTriggerId ?? evaluation.triggerIds[0];
    if (!triggerId) {
      return;
    }

    // info 任务提示只给候选摘要；完整上下文由模型经 orchestrator_eval 自取
    const prompt = orchestratorTaskPrompt(triggerId, candidatePreviewOf(evaluation), evaluation.strength);
    const result = await deps.dispatchTurn({
      threadId: ORCHESTRATOR_THREAD_ID,
      text: prompt,
    });
    if (!result.ok) {
      throw new Error(result.finalText ?? 'The orchestrator turn failed');
    }
  };
}

/**
 * 取候选摘要（提示里一句，避免提示过长）。
 * @param evaluation 评估
 * @returns 摘要文本
 */
function candidatePreviewOf(evaluation: Evaluation): string {
  const first = evaluation.triggerIds[0] ?? '';
  return `候选 ${first}（批次 ${evaluation.triggerIds.length} 条，强度 ${evaluation.strength}）`;
}
