/**
 * 轮次前置检查点管线核心
 *
 * 职责：
 * - 解析设置域 `agent.turnPrewalk` 配置（默认关闭）；
 * - 逐步骤执行核验：失败/超时记 failed 并继续后续步骤，管线绝不抛出；
 * - 检查点落库（按线程覆盖）并回读校验（可查询）；
 * - 同线程任务经排队器串行执行（单任务互斥 + 排队）。
 */
import { aiLogger } from '../../../../logger';
import { enqueueThreadPrewalk } from './prewalkQueue';
import {
  readThreadPrewalkCheckpoint,
  writePrewalkCheckpoint,
} from './prewalkCheckpointStore';
import {
  BUILTIN_PREWALK_STEPS,
  CONTEXT_BUDGET_STEP_ID,
  LEDGER_CONSISTENCY_STEP_ID,
} from './prewalkSteps';
import type {
  PrewalkRunCheckpoint,
  PrewalkStepCheckpoint,
  PrewalkStepContext,
  PrewalkStepDefinition,
  TurnPrewalkConfig,
} from './prewalkTypes';

/** 默认步骤清单（顺序即执行顺序） */
const DEFAULT_STEP_IDS = [LEDGER_CONSISTENCY_STEP_ID, CONTEXT_BUDGET_STEP_ID];

/** 单步骤默认超时（毫秒） */
const DEFAULT_STEP_TIMEOUT_MS = 5000;

/**
 * 解析轮次前置管线配置（缺省关闭）
 *
 * @param raw 设置域原始值（agent.turnPrewalk）
 * @returns 管线配置（未知步骤 id 过滤；全部未知回退默认集）
 */
export function parseTurnPrewalkConfig(raw: unknown): TurnPrewalkConfig {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const knownIds = new Set(BUILTIN_PREWALK_STEPS.map((step) => step.id));
  const requested = Array.isArray(record.steps)
    ? record.steps.filter(
        (value): value is string => typeof value === 'string' && knownIds.has(value),
      )
    : [];
  const timeoutRaw = record.stepTimeoutMs;
  return {
    enabled: record.enabled === true,
    steps: requested.length > 0 ? requested : [...DEFAULT_STEP_IDS],
    stepTimeoutMs:
      typeof timeoutRaw === 'number' && Number.isFinite(timeoutRaw) && timeoutRaw >= 100
        ? Math.floor(timeoutRaw)
        : DEFAULT_STEP_TIMEOUT_MS,
  };
}

/** 带超时执行步骤（超时以 reject 表达，计时器必定清理） */
async function runStepWithTimeout(
  run: () => Promise<{ status: 'ok' | 'warn'; issues: PrewalkStepCheckpoint['issues']; metrics?: Record<string, number> }>,
  timeoutMs: number,
): Promise<Awaited<ReturnType<typeof run>>> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`步骤超时（${timeoutMs}ms）`)), timeoutMs);
    });
    return await Promise.race([run(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** 执行单步骤并产出检查点（异常承接为 failed） */
async function runSingleStep(input: {
  step: PrewalkStepDefinition;
  timeoutMs: number;
  context: PrewalkStepContext;
}): Promise<PrewalkStepCheckpoint> {
  const { step, timeoutMs, context } = input;
  const startedAt = Date.now();
  try {
    const outcome = await runStepWithTimeout(() => step.run(context), timeoutMs);
    return {
      id: step.id,
      name: step.name,
      status: outcome.status,
      durationMs: Date.now() - startedAt,
      issues: outcome.issues,
      ...(outcome.metrics ? { metrics: outcome.metrics } : {}),
    };
  } catch (error) {
    return {
      id: step.id,
      name: step.name,
      status: 'failed',
      durationMs: Date.now() - startedAt,
      issues: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 按配置执行步骤集并产出运行检查点（本函数不抛出）
 *
 * @param input.config 管线配置（步骤 id 清单与超时）
 * @param input.context 步骤上下文（发送基线快照）
 * @param input.steps 步骤集（缺省内置步骤集；测试可注入）
 */
export async function runPrewalkSteps(input: {
  config: TurnPrewalkConfig;
  context: PrewalkStepContext;
  steps?: readonly PrewalkStepDefinition[];
}): Promise<PrewalkRunCheckpoint> {
  const steps = (input.steps ?? BUILTIN_PREWALK_STEPS).filter((step) =>
    input.config.steps.includes(step.id),
  );
  const startedAt = Date.now();
  const checkpoints: PrewalkStepCheckpoint[] = [];
  for (const step of steps) {
    checkpoints.push(await runSingleStep({ step, timeoutMs: input.config.stepTimeoutMs, context: input.context }));
  }
  return {
    threadId: input.context.threadId,
    modelId: input.context.modelId,
    startedAt,
    finishedAt: Date.now(),
    steps: checkpoints,
  };
}

/**
 * 执行轮次前置管线（对外入口；关闭态零开销直返，开启态失败也不抛出）。
 * 仅主轮调用：子代理轮有独立预算/超时，不重复执行该管线（有意设计）。
 *
 * @param input.config 已解析配置
 * @param input.context 步骤上下文
 * @param input.steps 步骤集（缺省内置步骤集；测试可注入）
 */
export async function runTurnPrewalk(input: {
  config: TurnPrewalkConfig;
  context: PrewalkStepContext;
  steps?: readonly PrewalkStepDefinition[];
}): Promise<void> {
  if (!input.config.enabled) {
    return;
  }
  await enqueueThreadPrewalk(input.context.threadId, async () => {
    try {
      const checkpoint = await runPrewalkSteps(input);
      await writePrewalkCheckpoint(checkpoint);
      // info 落库回读校验（检查点可查询）；回读失败仅告警
      const stored = await readThreadPrewalkCheckpoint(input.context.threadId);
      aiLogger.info(
        `[ide-agent] prewalk 检查点落库: thread=${input.context.threadId}, model=${input.context.modelId}, steps=${checkpoint.steps.map((step) => `${step.id}:${step.status}`).join(',')}${stored ? '' : '（回读失败）'}`,
      );
    } catch (error) {
      // info 管线异常不阻断主轮
      aiLogger.warn(
        `[ide-agent] prewalk 管线异常跳过: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });
}
