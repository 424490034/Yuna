/**
 * taskStepsToolSchemaCore — TaskCreate 的 steps / autoParallel 入参 schema（纯函数）。
 *
 * 广告面与校验面分离：能力关闭时不对外声明步骤级 model/isolated，
 * 但校验面保留这两个键，交由派发前逐项拒绝。
 */

import { z } from 'zod';
import { MAX_TASK_STEPS } from './taskStepsTypes';

/** steps 字段说明 */
export const TASK_CREATE_STEPS_FIELD_DESCRIPTION =
  'Explicit step graph: each step is a sub-agent with optional dependsOn ids. Steps run in dependency order; ' +
  'pass autoParallel to run independent steps concurrently. Mutually exclusive with prompt/tasks[].';

/** autoParallel 字段说明 */
export const TASK_CREATE_AUTO_PARALLEL_FIELD_DESCRIPTION =
  'Step scheduling: true enables automatic parallelism with defaults; pass an object to set maxConcurrency, ' +
  'stepTimeoutMs, totalTimeoutMs and failurePolicy (fail-fast or continue). Omit to run steps sequentially.';

/** 步骤项 schema 构建选项 */
export interface TaskStepItemShapeOptions {
  /** 是否对外声明按调用模型 */
  advertiseModel: boolean;
  /** 是否对外声明按任务隔离 */
  advertiseIsolated: boolean;
  /** 校验面放宽 model/isolated（保留擅自传入的键交由派发前拒绝） */
  relaxed?: boolean;
}

/** 构建单个步骤项的 schema 字段 */
export function buildTaskStepItemShape(
  options: TaskStepItemShapeOptions,
): Record<string, z.ZodType> {
  const relaxed = options.relaxed === true;
  return {
    id: z.string().optional().describe('Step id (defaults to step-<index>)'),
    prompt: z.string().min(1).describe('Self-contained instruction for this step sub-agent'),
    dependsOn: z
      .array(z.string())
      .optional()
      .describe('Ids of steps that must complete before this one starts'),
    context: z.string().optional().describe('Extra context for this step sub-agent'),
    subagentType: z.string().optional().describe('Configured subagent name'),
    ...(relaxed || options.advertiseModel
      ? {
          model: relaxed
            ? z.unknown().optional()
            : z.string().optional().describe('Configured model entry id for this step'),
        }
      : {}),
    ...(relaxed || options.advertiseIsolated
      ? {
          isolated: relaxed
            ? z.unknown().optional()
            : z.boolean().optional().describe('Run this step in an isolated git worktree'),
        }
      : {}),
  };
}

/** 构建 steps 字段（步骤项数组与上限） */
export function buildTaskStepsShape(options: TaskStepItemShapeOptions): z.ZodType {
  return z.array(z.object(buildTaskStepItemShape(options))).max(MAX_TASK_STEPS);
}

/** 构建 autoParallel 字段（布尔开关或配置对象） */
export function buildTaskAutoParallelShape(): z.ZodType {
  return z.union([
    z.boolean(),
    z.object({
      enabled: z.boolean().optional().describe('Enable automatic parallelism'),
      maxConcurrency: z
        .number()
        .int()
        .positive()
        .optional()
        .describe('Maximum concurrently running steps'),
      stepTimeoutMs: z.number().int().positive().optional().describe('Per-step timeout in ms'),
      totalTimeoutMs: z.number().int().positive().optional().describe('Whole-graph timeout in ms'),
      failurePolicy: z
        .enum(['fail-fast', 'continue'])
        .optional()
        .describe('fail-fast cancels remaining steps; continue keeps independent branches running'),
    }),
  ]);
}
