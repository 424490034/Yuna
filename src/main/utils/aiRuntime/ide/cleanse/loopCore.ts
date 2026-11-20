/**
 * loopCore — 验证闭环（流式诊断 + 文件所有权）
 * 诊断可分批到达并立即派发；同文件同时只归属一个代理；修复后按语言分流验证，
 * 未过带新诊断再入队，轮次上限防死循环。
 */
import { collectLanguages, inferLanguageFromPath } from './balanceCore';
import { buildBatchContext, type CleanseBatchContext } from './dispatchCore';
import { partitionLocatableDiagnostics } from './repairClosureCore';
import { DIFF_SCOPE_VIOLATION_PREFIX } from './repairDiffGuard';
import { createCleanseStreamDispatcher } from './streamDispatchCore';
import type { CleanseDispatchControl, CleanseOwnershipConflict } from './streamDispatchTypes';
import {
  diagnosticKey,
  type CleanseDiagnostic,
  type CleanseDispatchOptions,
  type CleanseLoopSummary,
  type CleanseProgressEvent,
  type CleanseRepairExecutor,
  type CleanseRoundResult,
  type CleanseVerificationFailure,
  type CleanseVerifyChecker,
  type CleanseVerifyRunner,
} from './types';

/** 轮次缺省上限（防止修复-验证互相引入导致的死循环） */
export const DEFAULT_MAX_ROUNDS = 2;

/** 语言 → 验证检查器映射表（验证命令按语言分流的分流规则） */
const LANGUAGE_VERIFY_CHECKERS: Readonly<Record<string, string>> = {
  typescript: 'tsc',
  javascript: 'eslint',
  rust: 'cargo-clippy',
  python: 'ruff',
  go: 'golangci-lint',
  java: 'gradle',
  kotlin: 'gradle',
  scala: 'gradle',
  csharp: 'dotnet',
  cpp: 'clang-tidy',
  c: 'clang-tidy',
  css: 'stylelint',
};

/** 项目级/未知语言回退验证检查器（跑项目自有测试门禁） */
const FALLBACK_VERIFY_CHECKER = 'jest';

/** 按诊断语言解析需重跑的验证检查器列表（去重保序，语言为空回退通用检查器） */
export function resolveVerifyCheckers(diagnostics: readonly CleanseDiagnostic[]): CleanseVerifyChecker[] {
  const checkers: CleanseVerifyChecker[] = [];
  for (const diagnostic of diagnostics) {
    const language = diagnostic.language ?? inferLanguageFromPath(diagnostic.file);
    const checker = language ? LANGUAGE_VERIFY_CHECKERS[language] ?? FALLBACK_VERIFY_CHECKER : FALLBACK_VERIFY_CHECKER;
    const entry: CleanseVerifyChecker = { checker, language };
    if (!checkers.some((existing) => existing.checker === entry.checker && existing.language === entry.language)) {
      checkers.push(entry);
    }
  }
  return checkers;
}

/** 循环依赖注入集（全部接口注入式：执行器/验证器/进度回调均由调用方提供） */
export interface CleanseLoopDependencies {
  /** 修复执行器（真实接线对接子代理基建；测试注入 fake） */
  executor: CleanseRepairExecutor;
  /** 验证执行器（真实接线对接检查器基建；测试注入 fake） */
  verify: CleanseVerifyRunner;
  /** 进度事件回调（轮次与批次事件透传） */
  onProgress?: (event: CleanseProgressEvent) => void;
  /** 中止信号（触发后停止派发与后续轮次） */
  signal?: AbortSignal;
  /** 分发可选项透传（并发上限等） */
  dispatchOptions?: Omit<CleanseDispatchOptions, 'onProgress' | 'signal'>;
  /**
   * 流式诊断来源：检查器仍在运行时即可分批回调，首轮边收边修；
   * 缺省时用 initialDiagnostics 一次性派发。
   */
  collectDiagnostics?: (
    onBatch: (diagnostics: readonly CleanseDiagnostic[]) => void,
    signal?: AbortSignal,
  ) => Promise<readonly CleanseDiagnostic[]>;
  /** 分发控制器外露（暂停/恢复/取消由调用方触发） */
  onDispatchControl?: (control: CleanseDispatchControl) => void;
  /** 文件所有权冲突回调（迟到诊断转交或重派） */
  onOwnershipConflict?: (conflict: CleanseOwnershipConflict) => void;
  /** 迟到诊断转交原代理的投递函数（缺省不可用则释放后重派） */
  followUp?: (worker: number, diagnostics: readonly CleanseDiagnostic[]) => Promise<boolean>;
}

/** 循环入口参数（初始诊断 + 轮次上限 + 依赖注入集） */
export interface CleanseLoopOptions extends CleanseLoopDependencies {
  /** 初始诊断列表（首轮修复的输入；流式模式下可空） */
  initialDiagnostics: readonly CleanseDiagnostic[];
  /** 轮次上限（缺省 2） */
  maxRounds?: number;
}

/** 按键集合求差：initial 中不在 latest 的视为已修复（返回 initial 中被修掉的原诊断） */
function diffRepaired(initial: readonly CleanseDiagnostic[], latest: readonly CleanseDiagnostic[]): CleanseDiagnostic[] {
  const latestKeys = new Set(latest.map(diagnosticKey));
  return initial.filter((diagnostic) => !latestKeys.has(diagnosticKey(diagnostic)));
}

/** 合并诊断去重（流式回调与最终快照可能重叠） */
function mergeDiagnostics(...groups: readonly (readonly CleanseDiagnostic[])[]): CleanseDiagnostic[] {
  const seen = new Set<string>();
  const merged: CleanseDiagnostic[] = [];
  for (const group of groups) {
    for (const diagnostic of group) {
      const key = diagnosticKey(diagnostic);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(diagnostic);
    }
  }
  return merged;
}

/**
 * 修复循环主入口：轮次上限内反复「分发修复 → 验证」，全过收敛或到轮停机。
 * CL4 约束：只有可定位到行的诊断进入派发；验证检查器失败立即停止重试并保留上下文。
 */
export async function runRepairLoop(options: CleanseLoopOptions): Promise<CleanseLoopSummary> {
  const { initialDiagnostics, executor, verify, onProgress, signal, dispatchOptions, collectDiagnostics } = options;
  const initialSnapshot = [...initialDiagnostics];
  const initialPartition = partitionLocatableDiagnostics(initialDiagnostics);
  const unlocatable = new Map<string, CleanseDiagnostic>();
  /** 不可定位诊断记账（按唯一键去重） */
  const rememberUnlocatable = (diagnostics: readonly CleanseDiagnostic[]): void => {
    for (const diagnostic of diagnostics) {
      unlocatable.set(diagnosticKey(diagnostic), diagnostic);
    }
  };
  rememberUnlocatable(initialPartition.unlocatable);
  let current = [...initialPartition.locatable];
  // 无可修复诊断且无流式来源：剩余仅可能是不可定位诊断，直接结算不进入轮次
  if (current.length === 0 && !collectDiagnostics) {
    const remaining = [...unlocatable.values()];
    return {
      status: remaining.length > 0 ? 'unresolved' : 'clean',
      initialDiagnostics: initialSnapshot,
      rounds: [],
      remainingDiagnostics: remaining,
      unlocatableDiagnostics: remaining,
      totalBatchesDispatched: 0,
      languages: collectLanguages(initialDiagnostics),
    };
  }
  const maxRounds = Math.max(1, Math.floor(options.maxRounds ?? DEFAULT_MAX_ROUNDS));
  const rounds: CleanseRoundResult[] = [];
  let languages = collectLanguages(initialDiagnostics);
  let totalBatchesDispatched = 0;
  let aborted = false;

  for (let round = 1; round <= maxRounds; round += 1) {
    if (signal?.aborted) {
      aborted = true;
      break;
    }
    onProgress?.({ type: 'round-start', round, totalDiagnostics: current.length + unlocatable.size });
    const dispatcher = createCleanseStreamDispatcher({
      executor,
      maxConcurrency: dispatchOptions?.maxConcurrency,
      round,
      signal,
      onProgress,
      onConflict: options.onOwnershipConflict,
      ...(options.followUp ? { followUp: options.followUp } : {}),
    });
    options.onDispatchControl?.(dispatcher.control);
    // 首轮流式来源：诊断分批到达即派发；不可定位诊断只记账不派发
    if (round === 1 && collectDiagnostics) {
      const collected: CleanseDiagnostic[] = [];
      let final: readonly CleanseDiagnostic[] = [];
      /** 分批诊断过滤：可定位进入派发，不可定位留档 */
      const acceptBatch = (batch: readonly CleanseDiagnostic[]): void => {
        const partition = partitionLocatableDiagnostics(batch);
        rememberUnlocatable(partition.unlocatable);
        collected.push(...partition.locatable);
        dispatcher.push(partition.locatable);
      };
      try {
        final = await collectDiagnostics(acceptBatch, signal);
      } catch (error) {
        // info 收集失败也先等在跑批次收尾，再上抛由服务转 failed
        await dispatcher.done();
        throw error;
      }
      const finalPartition = partitionLocatableDiagnostics(final);
      rememberUnlocatable(finalPartition.unlocatable);
      dispatcher.push(finalPartition.locatable);
      current = mergeDiagnostics(collected, finalPartition.locatable);
      initialSnapshot.length = 0;
      initialSnapshot.push(...mergeDiagnostics(current, [...unlocatable.values()]));
      languages = collectLanguages(current);
    } else {
      dispatcher.push(current);
    }
    const dispatch = await dispatcher.done();
    totalBatchesDispatched += dispatch.batches.length;
    if (signal?.aborted || dispatch.aborted) {
      aborted = true;
      onProgress?.({ type: 'round-finish', round, remaining: current.length + unlocatable.size, repaired: 0 });
      break;
    }
    // info 修复范围越界：立即停止后续轮次（不自动提交、不再尝试掩盖越界改动）
    const scopeViolations = dispatch.outcomes
      .map((outcome) => outcome.error ?? '')
      .filter((error) => error.startsWith(DIFF_SCOPE_VIOLATION_PREFIX));
    if (scopeViolations.length > 0) {
      rounds.push({
        round,
        dispatched: dispatch.batches,
        dispatch,
        repaired: [],
        remaining: current,
        scopeViolations,
      });
      onProgress?.({ type: 'round-finish', round, remaining: current.length + unlocatable.size, repaired: 0 });
      break;
    }
    // 验证按语言分流：只重跑残留诊断涉及的检查器
    const checkers = resolveVerifyCheckers(current);
    const latest: CleanseDiagnostic[] = [];
    const verificationFailures: CleanseVerificationFailure[] = [];
    for (const checker of checkers) {
      try {
        latest.push(...(await verify.run(checker)));
      } catch (error) {
        // info 验证不可用不能伪装成「已清零」：记录失败上下文并停止后续轮次
        verificationFailures.push({
          checker: checker.checker,
          language: checker.language,
          error: error instanceof Error ? error.message : String(error),
          diagnostics: [...current],
        });
        break;
      }
    }
    if (verificationFailures.length > 0) {
      rounds.push({
        round,
        dispatched: dispatch.batches,
        dispatch,
        repaired: [],
        remaining: current,
        verificationFailures,
      });
      onProgress?.({ type: 'round-finish', round, remaining: current.length + unlocatable.size, repaired: 0 });
      break;
    }
    const verifiedPartition = partitionLocatableDiagnostics(latest);
    rememberUnlocatable(verifiedPartition.unlocatable);
    const repaired = diffRepaired(current, verifiedPartition.locatable);
    rounds.push({ round, dispatched: dispatch.batches, dispatch, repaired, remaining: verifiedPartition.locatable });
    onProgress?.({
      type: 'round-finish',
      round,
      remaining: verifiedPartition.locatable.length + unlocatable.size,
      repaired: repaired.length,
    });
    current = verifiedPartition.locatable;
    if (current.length === 0) {
      break;
    }
  }
  const remainingDiagnostics = mergeDiagnostics(current, [...unlocatable.values()]);
  return {
    status: aborted ? 'aborted' : remainingDiagnostics.length > 0 ? 'unresolved' : 'clean',
    initialDiagnostics: initialSnapshot,
    rounds,
    remainingDiagnostics,
    unlocatableDiagnostics: [...unlocatable.values()],
    totalBatchesDispatched,
    languages,
  };
}

/** 导出批次上下文构造与去重键，供真实接线批次复用 */
export { buildBatchContext, diagnosticKey };
export type { CleanseBatchContext };
export type { CleanseDispatchControl, CleanseOwnershipConflict } from './streamDispatchTypes';
