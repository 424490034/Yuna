/**
 * loopCore — 验证闭环
 * 修复 → 重跑对应语言验证器 → 未过带新诊断再入队 → 轮次上限防死循环
 */
import { collectLanguages, inferLanguageFromPath } from './balanceCore';
import { buildBatchContext, dispatchBatches, type CleanseBatchContext } from './dispatchCore';
import { planBatches } from './balanceCore';
import {
  diagnosticKey,
  type CleanseDiagnostic,
  type CleanseDispatchOptions,
  type CleanseLoopSummary,
  type CleanseProgressEvent,
  type CleanseRepairExecutor,
  type CleanseRoundResult,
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
}

/** 循环入口参数（初始诊断 + 轮次上限 + 依赖注入集） */
export interface CleanseLoopOptions extends CleanseLoopDependencies {
  /** 初始诊断列表（首轮修复的输入） */
  initialDiagnostics: readonly CleanseDiagnostic[];
  /** 轮次上限（缺省 2） */
  maxRounds?: number;
}

/** 按键集合求差：initial 中不在 latest 的视为已修复（返回 initial 中被修掉的原诊断） */
function diffRepaired(initial: readonly CleanseDiagnostic[], latest: readonly CleanseDiagnostic[]): CleanseDiagnostic[] {
  const latestKeys = new Set(latest.map(diagnosticKey));
  return initial.filter((diagnostic) => !latestKeys.has(diagnosticKey(diagnostic)));
}

/** 修复循环主入口：轮次上限内反复「分发修复 → 验证」，全过收敛或到轮停机 */
export async function runRepairLoop(options: CleanseLoopOptions): Promise<CleanseLoopSummary> {
  const { initialDiagnostics, executor, verify, onProgress, signal, dispatchOptions } = options;
  // 零诊断直接收敛，不进入任何轮次
  if (initialDiagnostics.length === 0) {
    return { status: 'clean', rounds: [], remainingDiagnostics: [], totalBatchesDispatched: 0, languages: [] };
  }
  const maxRounds = Math.max(1, Math.floor(options.maxRounds ?? DEFAULT_MAX_ROUNDS));
  const rounds: CleanseRoundResult[] = [];
  const languages = collectLanguages(initialDiagnostics);
  let totalBatchesDispatched = 0;
  let aborted = false;
  let current = [...initialDiagnostics];

  for (let round = 1; round <= maxRounds; round += 1) {
    if (signal?.aborted) {
      aborted = true;
      break;
    }
    onProgress?.({ type: 'round-start', round, totalDiagnostics: current.length });
    const batches = planBatches(current, dispatchOptions);
    const dispatch = await dispatchBatches(batches, executor, {
      ...dispatchOptions,
      round,
      onProgress: (event) => onProgress?.(event),
      signal,
    });
    totalBatchesDispatched += batches.length;
    if (signal?.aborted) {
      aborted = true;
      onProgress?.({ type: 'round-finish', round, remaining: current.length, repaired: 0 });
      break;
    }
    // 验证按语言分流：只重跑残留诊断涉及的检查器
    const checkers = resolveVerifyCheckers(current);
    const latest: CleanseDiagnostic[] = [];
    for (const checker of checkers) {
      const diagnostics = await verify.run(checker);
      latest.push(...diagnostics);
    }
    const repaired = diffRepaired(current, latest);
    const roundResult: CleanseRoundResult = {
      round,
      dispatched: batches,
      dispatch,
      repaired,
      remaining: latest,
    };
    rounds.push(roundResult);
    onProgress?.({ type: 'round-finish', round, remaining: latest.length, repaired: repaired.length });
    current = latest;
    if (current.length === 0) {
      return {
        status: 'clean',
        rounds,
        remainingDiagnostics: [],
        totalBatchesDispatched,
        languages,
      };
    }
  }
  return {
    status: aborted ? 'aborted' : 'unresolved',
    rounds,
    remainingDiagnostics: current,
    totalBatchesDispatched,
    languages,
  };
}

/** 导出批次上下文构造与去重键，供真实接线批次复用 */
export { buildBatchContext, diagnosticKey };
export type { CleanseBatchContext };
