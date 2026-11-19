/**
 * Research 执行核心：有界循环、命令/预算门禁、运行记录、暂停/停止/取消、超时与失败停止。
 * 仅调用注入的运行器与现有策略/状态/存储，不联网、不自动发布。
 */

import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_BYTES,
  HARD_COMMAND_TIMEOUT_MS,
  HARD_MAX_OUTPUT_BYTES,
  type ResearchCommandOutcome,
  type ResearchExecutionOptions,
  type ResearchExecutionResult,
  type ResearchRunOutcome,
} from './researchExecutionTypes';
import {
  formatCommand,
  persistState,
  positiveInt,
  resolveControlStop,
  waitForResume,
} from './researchExecutionSupportCore';
import { checkResearchCommand, evaluateResearchBudget } from './researchPolicyCore';
import {
  applyResearchTransition,
  beginResearchRun,
  createResearchState,
  finishResearchRun,
} from './researchStateCore';
import type { ResearchState, ResearchStopReason } from './researchTypes';

export {
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_BYTES,
  HARD_COMMAND_TIMEOUT_MS,
  HARD_MAX_OUTPUT_BYTES,
} from './researchExecutionTypes';
export type {
  ResearchCommandOutcome,
  ResearchCommandRequest,
  ResearchCommandRunner,
  ResearchExecutionControl,
  ResearchExecutionOptions,
  ResearchExecutionResult,
  ResearchExecutionStep,
  ResearchRunOutcome,
} from './researchExecutionTypes';
export { createResearchCommandRunner } from './researchCommandRunnerCore';

/**
 * 运行一次有界研究执行。
 * @param options 执行选项
 * @returns 执行结果
 */
export async function runResearchExecution(options: ResearchExecutionOptions): Promise<ResearchExecutionResult> {
  /** 可注入时钟 */
  const now = options.now ?? Date.now;
  /** 起始时间 */
  const startedAt = now();
  /** 各次运行结果 */
  const outcomes: ResearchRunOutcome[] = [];
  /** 被拒绝的命令行 */
  let deniedCommand: string | null = null;
  /** 当前状态 */
  let state: ResearchState = options.initialState ?? createResearchState(startedAt);
  // info 策略关闭时立即返回，不启动状态机
  if (!options.policy.enabled) {
    return { ok: false, stopReason: 'disabled', state, outcomes, elapsedMs: 0, deniedCommand };
  }
  // info 仅空闲或运行态可以进入执行循环
  if (state.status === 'idle') {
    /** 启动迁移 */
    const started = applyResearchTransition(state, 'start', { nowMs: startedAt });
    if (!started.ok) {
      return { ok: false, stopReason: 'error', state, outcomes, elapsedMs: 0, deniedCommand };
    }
    state = started.state;
  } else if (state.status !== 'running') {
    return { ok: false, stopReason: state.stopReason ?? 'error', state, outcomes, elapsedMs: 0, deniedCommand };
  }
  persistState(options, state);

  /** 单条命令超时 */
  const timeoutMs = positiveInt(options.timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS, HARD_COMMAND_TIMEOUT_MS);
  /** 单流输出上限 */
  const maxOutputBytes = positiveInt(options.maxOutputBytes, DEFAULT_MAX_OUTPUT_BYTES, HARD_MAX_OUTPUT_BYTES);
  /** 运行标识前缀 */
  const runIdPrefix = options.runIdPrefix ?? 'research';
  /** 最终结束原因 */
  let finalReason: ResearchStopReason = 'completed';

  for (let index = 0; index < options.commands.length; index += 1) {
    /** 暂停中断原因 */
    const pauseReason = await waitForResume({
      control: options.control,
      now,
      startedAt,
      maxDurationMs: options.policy.maxDurationMs,
    });
    if (pauseReason) {
      finalReason = pauseReason;
      break;
    }
    /** 控制层停止原因 */
    const controlReason = resolveControlStop(options.control);
    if (controlReason) {
      finalReason = controlReason;
      break;
    }
    /** 预算停止原因 */
    const budgetReason = evaluateResearchBudget({
      policy: options.policy,
      iteration: state.iteration,
      elapsedMs: Math.max(0, now() - startedAt),
    });
    if (budgetReason) {
      finalReason = budgetReason;
      break;
    }
    /** 当前步骤 */
    const step = options.commands[index];
    if (!step) {
      continue;
    }
    /** 展示用命令行 */
    const commandLine = formatCommand(step);
    /** 命令门禁结果 */
    const commandGuard = checkResearchCommand(step.command, options.policy);
    if (!commandGuard.allowed) {
      deniedCommand = commandLine;
      finalReason = commandGuard.reason ?? 'command-denied';
      break;
    }
    /** 运行标识 */
    const runId = `${runIdPrefix}-${state.iteration + 1}`;
    /** 开始记录 */
    const begin = beginResearchRun(state, { runId, command: commandLine, nowMs: now() });
    if (!begin.ok) {
      finalReason = 'error';
      break;
    }
    state = begin.state;
    persistState(options, state);
    /** 单次运行开始时间 */
    const runStartedAt = now();
    /** 命令结果 */
    let outcome: ResearchCommandOutcome;
    try {
      outcome = await options.runner({
        runId,
        command: step.command,
        args: step.args ?? [],
        cwd: options.cwd,
        timeoutMs,
        maxOutputBytes,
        signal: options.control?.signal,
      });
    } catch (error) {
      outcome = {
        exitCode: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        outputTruncated: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    /** 单次运行结束时间 */
    const runFinishedAt = now();
    /** 单次运行结束原因 */
    const runReason: ResearchStopReason =
      outcome.timedOut || outcome.error ? 'error' : outcome.exitCode === 0 ? 'completed' : 'error';
    /** 结束记录 */
    const finish = finishResearchRun(state, {
      runId,
      nowMs: runFinishedAt,
      exitCode: outcome.exitCode,
      stopReason: runReason,
    });
    if (finish.ok) {
      state = finish.state;
      persistState(options, state);
    }
    outcomes.push({
      runId,
      command: commandLine,
      exitCode: outcome.exitCode,
      stopReason: runReason,
      stdout: outcome.stdout,
      stderr: outcome.stderr,
      timedOut: outcome.timedOut,
      outputTruncated: outcome.outputTruncated,
      error: outcome.error,
      durationMs: Math.max(0, runFinishedAt - runStartedAt),
    });
    /** 运行后控制层停止原因 */
    const afterRunReason = resolveControlStop(options.control);
    if (afterRunReason) {
      finalReason = afterRunReason;
      break;
    }
    if (outcome.timedOut || outcome.error) {
      finalReason = 'error';
      break;
    }
    if (options.stopOnFailure === true && outcome.exitCode !== 0) {
      finalReason = 'error';
      break;
    }
  }

  /** 结束时间 */
  const endedAt = now();
  /** 最终迁移结果 */
  const transition =
    finalReason === 'completed'
      ? applyResearchTransition(state, 'complete', { nowMs: endedAt })
      : applyResearchTransition(state, finalReason === 'cancelled' ? 'cancel' : 'stop', {
          nowMs: endedAt,
          reason: finalReason,
        });
  if (transition.ok) {
    state = transition.state;
    persistState(options, state);
  }
  return {
    ok: finalReason === 'completed',
    stopReason: finalReason,
    state,
    outcomes,
    elapsedMs: Math.max(0, endedAt - startedAt),
    deniedCommand,
  };
}
