// info 计划角色模型迁移纯核心：进入/退出 plan 的目标决策与流式延后语义
// info 决策与副作用分离：纯函数给出切换决策，执行函数负责切换失败回退原模型并记录

/** 迁移阶段：enter=进入计划模式；exit=退出计划模式 */
export type PlanModelTransitionPhase = 'enter' | 'exit';

/** 决策输入 */
export interface ResolvePlanModelTransitionInput {
  /** 迁移阶段 */
  readonly phase: PlanModelTransitionPhase;
  /** 当前生效的会话模型条目 id */
  readonly currentModelId?: string;
  /** 计划角色模型条目 id（enter 阶段使用） */
  readonly planModelId?: string;
  /** 进入计划前记录的会话模型 id（exit 阶段使用） */
  readonly previousModelId?: string;
  /** 是否流式中；true 时延后到轮次结束后再切换，避免打断 */
  readonly isStreaming: boolean;
}

/** 无迁移原因 */
export type PlanModelTransitionNoneReason =
  | 'no-plan-model'
  | 'no-previous-model'
  | 'already-current';

/** 迁移决策 */
export type PlanModelTransition =
  | { readonly kind: 'none'; readonly reason: PlanModelTransitionNoneReason }
  | {
      readonly kind: 'switch';
      /** 目标模型条目 id */
      readonly targetModelId: string;
      /** 进入计划时记录的会话模型（切换失败回退目标） */
      readonly restoreModelId?: string;
      /** 是否延后到流式结束 */
      readonly deferred: boolean;
    };

/** 执行输入 */
export interface RunPlanModelTransitionInput {
  /** 迁移决策 */
  readonly transition: PlanModelTransition;
  /** 执行模型切换（失败抛错） */
  readonly switchModel: (modelId: string) => Promise<void>;
  /** 记录日志（失败回退等） */
  readonly log?: (message: string) => void;
}

/** 执行产出 */
export interface PlanModelTransitionOutcome {
  /** 是否完成切换 */
  readonly applied: boolean;
  /** 是否延后 */
  readonly deferred: boolean;
  /** 实际生效的模型条目 id（失败回退时为原模型） */
  readonly modelId?: string;
  /** 切换失败原因（回退成功时保留原始错误） */
  readonly error?: string;
}

/** 归一化模型条目 id：空串视为未配置 */
function normalizeModelId(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * 解析计划模式模型迁移决策：
 * - enter：目标为计划角色模型，记录当前会话模型作为回退目标；
 * - exit：目标为进入计划前记录的会话模型；
 * - 目标与当前一致时无迁移；流式中返回 deferred，由调用方在轮末补切。
 */
export function resolvePlanModelTransition(
  input: ResolvePlanModelTransitionInput,
): PlanModelTransition {
  const currentModelId = normalizeModelId(input.currentModelId);
  const targetModelId =
    input.phase === 'enter'
      ? normalizeModelId(input.planModelId)
      : normalizeModelId(input.previousModelId);
  if (!targetModelId) {
    return {
      kind: 'none',
      reason: input.phase === 'enter' ? 'no-plan-model' : 'no-previous-model',
    };
  }
  if (targetModelId === currentModelId) {
    return { kind: 'none', reason: 'already-current' };
  }
  const restoreModelId = input.phase === 'enter' ? currentModelId : undefined;
  return {
    kind: 'switch',
    targetModelId,
    ...(restoreModelId ? { restoreModelId } : {}),
    deferred: input.isStreaming,
  };
}

/**
 * 执行迁移决策：
 * - 延后：仅返回目标，由调用方在流式结束后再次执行；
 * - 立即切换失败：回退到进入计划前的会话模型并记录，避免停留在不可用模型。
 */
export async function runPlanModelTransition(
  input: RunPlanModelTransitionInput,
): Promise<PlanModelTransitionOutcome> {
  if (input.transition.kind === 'none') {
    return { applied: false, deferred: false };
  }
  const { targetModelId, restoreModelId, deferred } = input.transition;
  if (deferred) {
    return { applied: false, deferred: true, modelId: targetModelId };
  }
  try {
    await input.switchModel(targetModelId);
    return { applied: true, deferred: false, modelId: targetModelId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    input.log?.(`计划模型切换失败，回退原模型：${message}`);
    if (!restoreModelId) {
      return { applied: false, deferred: false, error: message };
    }
    try {
      await input.switchModel(restoreModelId);
      return { applied: false, deferred: false, modelId: restoreModelId, error: message };
    } catch (fallbackError) {
      const fallbackMessage =
        fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
      input.log?.(`计划模型回退失败：${fallbackMessage}`);
      return { applied: false, deferred: false, error: message };
    }
  }
}
