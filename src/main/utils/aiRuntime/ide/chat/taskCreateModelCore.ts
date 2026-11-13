/**
 * taskCreateModelCore — TaskCreate 按调用模型选择核心（纯函数 + 工具入参 schema）
 *
 * 职责：
 *  - 归一按调用 `model`：空串/纯空白/空数组/空值视为未指定，不报错；
 *  - 判定请求是否可受理：能力未开启时，擅自传入的模型在派发前拒绝；
 *  - 判定模型可用性：未配置、解析失败或解析到其他模型均拒绝，且不产生半启动子代理；
 *  - 按能力开关拼装工具入参 schema 与描述：未开启时不对外声明 `model`，
 *    但校验仍保留该键，保证擅自传入会进入派发前拒绝而不是被静默丢弃。
 */

import { jsonSchema, zodSchema, type Schema } from 'ai';
import { z } from 'zod';
import type { TaskAutoParallelInput, TaskStepInput } from './taskStepsTypes';
import {
  TASK_CREATE_AUTO_PARALLEL_FIELD_DESCRIPTION,
  TASK_CREATE_STEPS_FIELD_DESCRIPTION,
  buildTaskAutoParallelShape,
  buildTaskStepsShape,
} from './taskStepsToolSchemaCore';

/** 按调用模型的 `model` 字段描述（仅在能力开启时对外声明） */
export const TASK_CREATE_MODEL_FIELD_DESCRIPTION =
  'Optional model entry id configured in IDE model settings; omit to keep the agent normal model routing.';

/** 能力开启时追加到 TaskCreate 描述末尾的按调用模型说明 */
export const TASK_CREATE_MODEL_DESCRIPTION_SUFFIX =
  '\n\nPer-call model: pass `model` (or `tasks[].model`) with a configured model entry id to run that sub-agent ' +
  'on that model. Omit it to keep the agent normal model routing; an unknown or unavailable model is rejected ' +
  'before dispatch.';

/** 隔离能力可用时 `isolated` 字段描述（仅在能力可用时对外声明） */
export const TASK_CREATE_ISOLATED_FIELD_DESCRIPTION =
  'Optional per-task isolation: true runs this sub-agent in an isolated git worktree; false opts out even when ' +
  'global isolation is enabled; omit to follow the global isolation setting.';

/** 隔离能力可用时追加到 TaskCreate 描述末尾的按任务隔离说明 */
export const TASK_CREATE_ISOLATED_DESCRIPTION_SUFFIX =
  '\n\nPer-task isolation: pass `isolated` (or `tasks[].isolated`) to choose whether this sub-agent runs in an ' +
  'isolated git worktree. Omit it to follow the global isolation setting; isolation unavailable in a non-git ' +
  'workspace is rejected before dispatch.';

/** 能力关闭时收到 `model` 的拒绝文案 */
const MODEL_CAPABILITY_DISABLED_MESSAGE =
  '当前未启用按调用模型能力（设置项 agent.subagentPerCallModel），请省略 model 字段。';

/** 非字符串模型值的拒绝文案 */
const MODEL_INVALID_TYPE_MESSAGE =
  'model 只接受字符串形式的模型条目 id；省略该字段可改用代理的常规模型路由。';

/** 按调用模型选择结果 */
export type SubagentModelSelection =
  | { kind: 'unspecified' }
  | { kind: 'invalid'; message: string }
  | { kind: 'selected'; selector: string };

/** 按调用模型请求判定结果 */
export type SubagentModelRequestVerdict =
  | { ok: true; selector?: string }
  | { ok: false; message: string };

/** 模型解析摘要（与运行时解析结果解耦，便于纯函数单测） */
export interface SubagentModelResolutionSummary {
  /** 解析是否成功 */
  ok: boolean;
  /** 解析实际命中的模型条目 id（成功时提供） */
  entryId?: string;
  /** 解析失败原因（失败时提供） */
  error?: string;
}

/**
 * 归一按调用模型值。
 *
 * 空串、纯空白字符串、空数组、undefined 与 null 都表示未指定，使用代理常规路由；
 * 非空字符串去首尾空白后作为模型条目 id；其余类型视为非法。
 *
 * @param value 工具入参中的原始 model 值
 * @returns 归一后的选择结果
 */
export function normalizeSubagentModelSelection(value: unknown): SubagentModelSelection {
  if (value === undefined || value === null) {
    return { kind: 'unspecified' };
  }
  if (Array.isArray(value)) {
    return value.length === 0
      ? { kind: 'unspecified' }
      : { kind: 'invalid', message: MODEL_INVALID_TYPE_MESSAGE };
  }
  if (typeof value === 'string') {
    const selector = value.trim();
    return selector ? { kind: 'selected', selector } : { kind: 'unspecified' };
  }
  return { kind: 'invalid', message: MODEL_INVALID_TYPE_MESSAGE };
}

/**
 * 判定按调用模型请求：先归一，再按能力开关决定是否放行。
 *
 * 未指定（含空值）恒放行；能力关闭时任何实质模型值都拒绝；
 * 能力开启但值非法时返回可读原因。
 *
 * @param params 原始值与能力开关
 * @returns 放行时携带归一后的选择器，否则携带拒绝文案
 */
export function judgeSubagentModelRequest(params: {
  value: unknown;
  capabilityEnabled: boolean;
}): SubagentModelRequestVerdict {
  const selection = normalizeSubagentModelSelection(params.value);
  if (selection.kind === 'unspecified') {
    return { ok: true };
  }
  if (!params.capabilityEnabled) {
    return { ok: false, message: MODEL_CAPABILITY_DISABLED_MESSAGE };
  }
  if (selection.kind === 'invalid') {
    return { ok: false, message: selection.message };
  }
  return { ok: true, selector: selection.selector };
}

/**
 * 解析批量派发时单个子任务的有效模型值。
 *
 * 子任务项显式给出实质模型（含非法值）时以项为准，交由逐项派发前校验；
 * 项为未指定（缺省/空串/空白/空数组）时继承调用级默认模型；
 * 两者都未指定时返回 undefined，保持常规路由。
 *
 * @param params 子任务项模型值与调用级默认模型值
 * @returns 传给单个子任务的原始模型值
 */
export function resolveTaskBatchModelValue(params: {
  itemValue: unknown;
  rootValue: unknown;
}): unknown {
  const item = normalizeSubagentModelSelection(params.itemValue);
  if (item.kind !== 'unspecified') {
    return params.itemValue;
  }
  const root = normalizeSubagentModelSelection(params.rootValue);
  return root.kind === 'selected' || root.kind === 'invalid' ? params.rootValue : undefined;
}

/**
 * 判定指定模型是否可用。
 *
 * 不在配置条目内、解析失败或解析实际命中其他条目（无凭据降级、供应商缺失）
 * 均视为不可用，返回可读拒绝原因；只有解析条目与请求条目一致才放行。
 *
 * @param params 选择器、已配置模型条目 id 列表与解析摘要
 * @returns 放行或拒绝
 */
export function judgeSubagentModelSelection(params: {
  selector: string;
  configuredModelIds: readonly string[];
  resolution: SubagentModelResolutionSummary;
}): { ok: true } | { ok: false; message: string } {
  const { selector, configuredModelIds, resolution } = params;
  if (!configuredModelIds.includes(selector)) {
    return {
      ok: false,
      message: `模型「${selector}」未在 IDE 模型设置中配置；省略 model 字段可改用代理的常规模型路由。`,
    };
  }
  if (!resolution.ok) {
    return {
      ok: false,
      message: `模型「${selector}」不可用：${resolution.error ?? '解析失败'}；省略 model 字段可改用代理的常规模型路由。`,
    };
  }
  if (resolution.entryId !== selector) {
    return {
      ok: false,
      message:
        `模型「${selector}」不可用：实际解析到「${resolution.entryId ?? '其他模型'}」` +
        '（可能缺少凭据或供应商配置）；省略 model 字段可改用代理的常规模型路由。',
    };
  }
  return { ok: true };
}

/** TaskCreate 广告快照：工具表面建立时冻结的能力开关 */
export interface TaskCreateAdvertSnapshot {
  /** 快照建立时按调用模型能力是否开启 */
  perCallModelEnabled: boolean;
  /** 快照建立时按任务隔离能力是否可用 */
  isolationEnabled: boolean;
}

/** TaskCreate 广告面判定结果 */
export interface TaskCreateAdvert {
  /** 是否对外声明按调用模型字段 */
  advertiseModel: boolean;
  /** 是否对外声明按任务隔离字段 */
  advertiseIsolated: boolean;
}

/**
 * 由工具表面快照判定 TaskCreate 广告面。
 *
 * 同一快照内跨轮恒定：能力开关变化不中途改写描述，避免打断提示词前缀缓存；
 * 能力关闭时对应字段不广告，表面重建后按新开关重新判定。
 *
 * @param snapshot 表面建立时冻结的能力开关
 * @returns 广告面判定结果
 */
export function resolveTaskCreateAdvert(snapshot: TaskCreateAdvertSnapshot): TaskCreateAdvert {
  return {
    advertiseModel: snapshot.perCallModelEnabled === true,
    advertiseIsolated: snapshot.isolationEnabled === true,
  };
}

/**
 * 按能力开关拼装 TaskCreate 工具描述。
 *
 * 能力关闭时原样返回基础描述，模型看不到对应提示；
 * 能力开启时分别追加按调用模型与按任务隔离说明。
 *
 * @param baseDescription 基础描述（含子代理目录）
 * @param advertiseModel 是否对外声明按调用模型
 * @param advertiseIsolated 是否对外声明按任务隔离
 * @returns 工具描述
 */
export function buildTaskCreateToolDescription(
  baseDescription: string,
  advertiseModel: boolean,
  advertiseIsolated = false,
): string {
  // info 描述后缀按能力拼接，能力关闭时保持基础描述原样
  const modelSuffix = advertiseModel ? TASK_CREATE_MODEL_DESCRIPTION_SUFFIX : '';
  const isolatedSuffix = advertiseIsolated ? TASK_CREATE_ISOLATED_DESCRIPTION_SUFFIX : '';
  return `${baseDescription}${modelSuffix}${isolatedSuffix}`;
}

/** 输出 schema 字段说明 */
export const TASK_CREATE_OUTPUT_SCHEMA_FIELD_DESCRIPTION =
  'Optional JSON Schema object (or JSON string) describing the structured result; parsed final JSON is validated against it.';

/** 输出 schema 模式字段说明 */
export const TASK_CREATE_SCHEMA_MODE_FIELD_DESCRIPTION =
  'Optional schema validation mode: strict validates and falls back to permissive with a marker; permissive parses JSON without validation.';

/** TaskCreate 批量子任务入参 */
export interface TaskCreateBatchItemInput {
  /** 子任务指令 */
  prompt: string;
  /** 子任务共享上下文 */
  context?: string;
  /** 子代理类型 */
  subagentType?: string;
  /** 是否复制父对话历史 */
  fork_context?: boolean;
  /** workpool keep-alive worker 标记 */
  keepAlive?: boolean;
  /** 按调用模型（原始值，由派发前归一与校验处理） */
  model?: unknown;
  /** 按任务隔离（原始值，由派发前归一与校验处理） */
  isolated?: unknown;
  /** 输出 schema（对象或 JSON 字符串） */
  outputSchema?: unknown;
  /** 输出 schema 模式（strict/permissive） */
  schemaMode?: unknown;
}

/** TaskCreate 工具入参 */
export interface TaskCreateToolInput {
  /** 单任务指令 */
  prompt?: string;
  /** 单任务共享上下文 */
  context?: string;
  /** 子代理类型 */
  subagentType?: string;
  /** 是否复制父对话历史 */
  fork_context?: boolean;
  /** workpool keep-alive worker 标记 */
  keepAlive?: boolean;
  /** 按调用模型（原始值，由派发前归一与校验处理） */
  model?: unknown;
  /** 按任务隔离（原始值，由派发前归一与校验处理） */
  isolated?: unknown;
  /** 输出 schema（对象或 JSON 字符串） */
  outputSchema?: unknown;
  /** 输出 schema 模式（strict/permissive） */
  schemaMode?: unknown;
  /** 批量并行派发 */
  tasks?: TaskCreateBatchItemInput[];
  /** 显式步骤图（与 prompt/tasks 互斥） */
  steps?: TaskStepInput[];
  /** 自动并行配置（缺省顺序执行） */
  autoParallel?: TaskAutoParallelInput;
}

/** 工具入参 schema 变体（单任务定义 / 批量外壳定义，仅影响字段描述文本） */
export type TaskCreateSchemaVariant = 'single' | 'batch';

/** 批量子任务 schema 字段 */
function buildBatchItemShape(
  advertiseModel: boolean,
  advertiseIsolated: boolean,
  variant: TaskCreateSchemaVariant,
): Record<string, z.ZodType> {
  const batch = variant === 'batch';
  return {
    prompt: batch
      ? z.string().min(1).describe('Self-contained task instruction for this sub-agent')
      : z.string().min(1),
    context: batch ? z.string().optional().describe('Extra context for this sub-agent') : z.string().optional(),
    subagentType: batch
      ? z.string().optional().describe('Configured subagent name')
      : z.string().optional(),
    fork_context: z.boolean().optional().describe('Copy recent parent history into this sub-agent'),
    keepAlive: z.boolean().optional().describe('Internal: keep the sub-agent alive for more work'),
    outputSchema: z
      .union([z.record(z.string(), z.unknown()), z.string()])
      .optional()
      .describe(TASK_CREATE_OUTPUT_SCHEMA_FIELD_DESCRIPTION),
    schemaMode: z
      .enum(['strict', 'permissive'])
      .optional()
      .describe(TASK_CREATE_SCHEMA_MODE_FIELD_DESCRIPTION),
    ...(advertiseModel
      ? { model: z.string().optional().describe(TASK_CREATE_MODEL_FIELD_DESCRIPTION) }
      : {}),
    ...(advertiseIsolated
      ? { isolated: z.boolean().optional().describe(TASK_CREATE_ISOLATED_FIELD_DESCRIPTION) }
      : {}),
  };
}

/** 工具顶层 schema 字段 */
function buildTaskCreateShape(
  advertiseModel: boolean,
  advertiseIsolated: boolean,
  variant: TaskCreateSchemaVariant,
): Record<string, z.ZodType> {
  const batch = variant === 'batch';
  return {
    prompt: batch
      ? z.string().optional().describe('Single task instruction (single mode)')
      : z
          .string()
          .min(1)
          .optional()
          .describe(
            'Self-contained task instruction for the sub-agent (required unless tasks[] is used)',
          ),
    context: batch
      ? z.string().optional().describe('Shared context for single/batch mode')
      : z.string().optional().describe('Extra shared context appended to the prompt'),
    subagentType: batch
      ? z.string().optional().describe('Configured subagent name (single mode)')
      : z
          .string()
          .optional()
          .describe(
            'Name of a configured subagent (from Available Agents); "explore" runs a read-only exploration agent without configuration; ' +
              '"seance" runs a focused read-only session (read/search tools only)',
          ),
    fork_context: batch
      ? z.boolean().optional().describe('Copy recent parent history (single mode)')
      : z
          .boolean()
          .optional()
          .describe('Copy recent parent-conversation history into the sub-agent prompt'),
    keepAlive: batch
      ? z.boolean().optional().describe('Internal: keep-alive worker (single mode)')
      : z
          .boolean()
          .optional()
          .describe('Internal: keep the sub-agent alive to await more work (workpool)'),
    outputSchema: z
      .union([z.record(z.string(), z.unknown()), z.string()])
      .optional()
      .describe(TASK_CREATE_OUTPUT_SCHEMA_FIELD_DESCRIPTION),
    schemaMode: z
      .enum(['strict', 'permissive'])
      .optional()
      .describe(TASK_CREATE_SCHEMA_MODE_FIELD_DESCRIPTION),
    ...(advertiseModel
      ? { model: z.string().optional().describe(TASK_CREATE_MODEL_FIELD_DESCRIPTION) }
      : {}),
    ...(advertiseIsolated
      ? { isolated: z.boolean().optional().describe(TASK_CREATE_ISOLATED_FIELD_DESCRIPTION) }
      : {}),
    tasks: z
      .array(z.object(buildBatchItemShape(advertiseModel, advertiseIsolated, variant)))
      .max(8)
      .optional()
      .describe(
        batch
          ? 'Batch mode: independent sub-agent tasks (max 8)'
          : 'Batch dispatch: one sub-agent per item; runs in parallel. Prefer this over multiple separate calls for independent reviewer tasks.',
      ),
    steps: buildTaskStepsShape({
      advertiseModel,
      advertiseIsolated,
    })
      .optional()
      .describe(TASK_CREATE_STEPS_FIELD_DESCRIPTION),
    autoParallel: buildTaskAutoParallelShape()
      .optional()
      .describe(TASK_CREATE_AUTO_PARALLEL_FIELD_DESCRIPTION),
  };
}

/** 判断是否为普通对象（非数组/非 null） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 构建 TaskCreate 工具入参 schema。
 *
 * 广告面与校验面分离：
 *  - 能力开启：广告面声明字符串 `model` 与布尔 `isolated`；校验面放宽类型，
 *    非法值交给派发前拒绝；
 *  - 能力关闭：广告面不含对应字段（顶层与 tasks[] 项均不出现），
 *    校验仍保留擅自传入的键并剔除其他未知键，交由派发前拒绝。
 *
 * @param options 是否对外声明按调用模型与按任务隔离
 * @returns AI SDK 工具入参 schema
 */
export function buildTaskCreateInputSchema(options: {
  advertiseModel: boolean;
  /** 是否对外声明按任务隔离（仅在隔离能力可用时为 true） */
  advertiseIsolated?: boolean;
  /** schema 变体：单任务定义（默认）或批量外壳定义（字段描述与原批次工具一致） */
  variant?: TaskCreateSchemaVariant;
}): Schema<TaskCreateToolInput> {
  const variant: TaskCreateSchemaVariant = options.variant ?? 'single';
  const advertiseIsolated = options.advertiseIsolated === true;
  const advertisedShape = buildTaskCreateShape(options.advertiseModel, advertiseIsolated, variant);
  const advertisedSchema = z.object(advertisedShape);
  // info 校验面放宽 model/isolated 类型：占位值与非法类型交给派发前归一与可读拒绝
  const validatorShape: Record<string, z.ZodType> = {
    ...advertisedShape,
    ...(options.advertiseModel ? { model: z.unknown().optional() } : {}),
    isolated: z.unknown().optional(),
    tasks: z
      .array(
        z.object({
          ...buildBatchItemShape(options.advertiseModel, advertiseIsolated, variant),
          ...(options.advertiseModel ? { model: z.unknown().optional() } : {}),
          isolated: z.unknown().optional(),
        }),
      )
      .max(8)
      .optional(),
    steps: buildTaskStepsShape({
      advertiseModel: options.advertiseModel,
      advertiseIsolated,
      relaxed: true,
    }).optional(),
    autoParallel: buildTaskAutoParallelShape().optional(),
  };
  const validatorSchema = z.object(validatorShape);
  const advertised = zodSchema(advertisedSchema).jsonSchema;
  return jsonSchema<TaskCreateToolInput>(advertised, {
    validate: (value) => {
      const parsed = validatorSchema.safeParse(value);
      if (!parsed.success) {
        return { success: false, error: parsed.error };
      }
      if (options.advertiseModel || !isRecord(value)) {
        return { success: true, value: parsed.data as TaskCreateToolInput };
      }
      // info 能力关闭：保留顶层与批量子任务项的 model 键，其余未知键仍按严格 schema 剔除
      const output = parsed.data as Record<string, unknown>;
      if (Object.hasOwn(value, 'model')) {
        output.model = value.model;
      }
      const rawTasks = value.tasks;
      const parsedTasks = output.tasks;
      if (Array.isArray(rawTasks) && Array.isArray(parsedTasks)) {
        for (let index = 0; index < rawTasks.length; index += 1) {
          const rawItem = rawTasks[index];
          const parsedItem = parsedTasks[index];
          if (isRecord(rawItem) && isRecord(parsedItem) && Object.hasOwn(rawItem, 'model')) {
            parsedItem.model = rawItem.model;
          }
        }
      }
      return { success: true, value: output as TaskCreateToolInput };
    },
  });
}
