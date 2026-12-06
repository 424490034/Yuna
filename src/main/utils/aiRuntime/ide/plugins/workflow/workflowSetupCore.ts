/**
 * workflowSetupCore — 工作流安装后 setup 步骤的编排（纯核心，无 IO）。
 *
 * 语义（承接设计 D8）：
 *   1. probe 步骤幂等：命中已安装时跳过后续全部安装步骤
 *   2. 非 probe 步骤按声明顺序执行；任一步失败即停止后续
 *   3. `required: false` 时失败不阻断工作流激活（降级激活，技能与规则照常可用）
 *   4. 步骤结果可落状态文件，重复初始化时 probe 命中即跳过
 *
 * 约束：本模块只做判定与编排，命令执行与文件写入由调用方注入。
 */
import type { WorkflowSetupSpec, WorkflowSetupStep } from './workflowContributionCore';

/** 单步执行结论 */
export interface WorkflowSetupStepResult {
  /** 步骤 id */
  id: string;
  /** 命令 */
  command: string;
  /** 执行模式 */
  mode: 'probe' | 'command';
  /** 是否成功 */
  ok: boolean;
  /** 是否因 probe 命中被跳过 */
  skipped: boolean;
  /** 失败原因（成功时缺省） */
  error?: string;
  /** 输出摘要（截断，便于诊断且不泄露完整日志） */
  output?: string;
}

/** 整体执行结论 */
export interface WorkflowSetupResult {
  /** 是否全部成功（或 probe 命中跳过） */
  ok: boolean;
  /** 是否因 probe 命中而整体跳过 */
  probeHit: boolean;
  /** 失败步骤 id（全成功为 null） */
  failedStepId: string | null;
  /** 失败原因 */
  error?: string;
  /** 逐步骤结果 */
  steps: WorkflowSetupStepResult[];
  /** 是否阻断工作流激活（required 且失败） */
  blocksActivation: boolean;
}

/** 步骤执行器（调用方注入真实实现） */
export interface WorkflowSetupExecutors {
  /**
   * 执行一条命令
   *
   * @param params 命令与超时
   * @returns 是否成功与输出摘要
   */
  runCommand(params: {
    /** 待执行命令 */
    command: string;
    /** 超时（毫秒） */
    timeoutMs: number;
  }): Promise<{ ok: boolean; output?: string; error?: string }>;
}

/** 输出摘要截断长度 */
const OUTPUT_SUMMARY_MAX = 400;

/**
 * 截断输出摘要（保留尾部，错误信息通常在末尾）
 *
 * @param raw 原始输出
 * @returns 截断后的摘要
 */
function truncateOutput(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const text = raw.trim();
  if (text.length <= OUTPUT_SUMMARY_MAX) {
    return text;
  }
  return `…${text.slice(-OUTPUT_SUMMARY_MAX)}`;
}

/**
 * 执行工作流 setup 步骤
 *
 * @param params 声明与执行器
 * @returns 执行结论
 */
export async function runWorkflowSetup(params: {
  /** setup 声明（null 表示无需初始化） */
  setup: WorkflowSetupSpec | null;
  /** 步骤执行器 */
  executors: WorkflowSetupExecutors;
  /** 已持久化的成功步骤 id（重复初始化时用于跳过） */
  completedStepIds?: readonly string[];
}): Promise<WorkflowSetupResult> {
  const setup = params.setup;
  if (!setup || setup.steps.length === 0) {
    return { ok: true, probeHit: false, failedStepId: null, steps: [], blocksActivation: false };
  }
  const completed = new Set(params.completedStepIds ?? []);
  const steps: WorkflowSetupStepResult[] = [];

  /** 记录一条结果 */
  const record = (step: WorkflowSetupStep, ok: boolean, skipped: boolean, extra?: { error?: string; output?: string }): void => {
    steps.push({
      id: step.id,
      command: step.command,
      mode: step.mode,
      ok,
      skipped,
      ...(extra?.error ? { error: extra.error } : {}),
      ...(extra?.output ? { output: truncateOutput(extra.output) } : {}),
    });
  };

  for (let index = 0; index < setup.steps.length; index += 1) {
    const step = setup.steps[index];
    // info 已完成步骤直接跳过（幂等重入）
    if (completed.has(step.id)) {
      record(step, true, true);
      continue;
    }
    let outcome: { ok: boolean; output?: string; error?: string };
    try {
      outcome = await params.executors.runCommand({ command: step.command, timeoutMs: step.timeoutMs });
    } catch {
      // info 执行器异常按失败处理，异常详情不外泄（可能含内部路径）
      outcome = { ok: false, error: 'setup-step-execution-failed' };
    }
    record(step, outcome.ok, false, { ...(outcome.error ? { error: outcome.error } : {}), ...(outcome.output ? { output: outcome.output } : {}) });

    if (step.mode === 'probe') {
      // info probe 命中 = 已安装 → 跳过后续安装步骤
      if (outcome.ok) {
        for (const rest of setup.steps.slice(index + 1)) {
          record(rest, true, true);
        }
        return {
          ok: true,
          probeHit: true,
          failedStepId: null,
          steps,
          blocksActivation: false,
        };
      }
      // info probe 未命中 = 尚未安装 → 继续执行后续安装步骤
      continue;
    }
    if (!outcome.ok) {
      return {
        ok: false,
        probeHit: false,
        failedStepId: step.id,
        ...(outcome.error ? { error: outcome.error } : {}),
        steps,
        // info required 才阻断；非必需步骤失败保留降级激活
        blocksActivation: setup.required,
      };
    }
  }

  return { ok: true, probeHit: false, failedStepId: null, steps, blocksActivation: false };
}

/**
 * 汇总已成功完成的步骤 id（用于下次初始化时跳过）
 *
 * @param result 执行结论
 * @returns 成功步骤 id
 */
export function collectCompletedStepIds(result: WorkflowSetupResult): string[] {
  return result.steps.filter((step) => step.ok).map((step) => step.id);
}
