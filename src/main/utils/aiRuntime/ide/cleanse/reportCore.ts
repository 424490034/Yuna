/**
 * reportCore — 进度/汇总报告纯函数
 * 消费循环轮次账目产出最终报告（修了什么/剩什么/失败批次），AG6 UI 批次直接消费
 */
import { inferLanguageFromPath } from './balanceCore';
import { diagnosticKey } from './types';
import type {
  CleanseDiagnostic,
  CleanseDispatchResult,
  CleanseLoopStatus,
  CleanseProgressEvent,
  CleanseRepairBatch,
  CleanseRoundResult,
} from './types';

/** 报告输入（循环轮次账目 + 初始诊断快照） */
export interface CleanseLoopRoundsInput {
  /** 循环开始前的初始诊断 */
  initialDiagnostics: readonly CleanseDiagnostic[];
  /** 各轮结算结果 */
  rounds: readonly CleanseRoundResult[];
  /** 无法定位到行而未参与派发的诊断（计入未修复与跳过） */
  unlocatableDiagnostics?: readonly CleanseDiagnostic[];
  /** 循环是否被中止（中止优先于残留判定） */
  aborted?: boolean;
}

/** 失败上下文（修复批次或验证检查器失败时保留的可诊断信息） */
export interface CleanseFailureContext {
  /** 失败阶段 */
  stage: 'repair' | 'verify';
  /** 失败批次序号（修复阶段） */
  batchIndex?: number;
  /** 验证检查器名（验证阶段） */
  checker?: string;
  /** 失败原因 */
  error: string;
  /** 执行器原始输出（截断后保留） */
  output?: string;
  /** 失败涉及的诊断快照 */
  diagnostics: CleanseDiagnostic[];
}

/** 汇总报告（字段完整，报告卡直接渲染） */
export interface CleanseReport {
  /** 终态：clean 全过 / unresolved 仍有残留 */
  status: CleanseLoopStatus;
  /** 实际执行轮次数 */
  rounds: number;
  /** 初始诊断总数 */
  totalInitial: number;
  /** 累计确认修复数 */
  totalRepaired: number;
  /** 最终残留诊断数 */
  totalRemaining: number;
  /** 按规则统计的已修分布（键为规则名） */
  repairedByRule: Record<string, number>;
  /** 按文件统计的残留分布（键为文件路径） */
  remainingByFile: Record<string, number>;
  /** 最终残留诊断明细列表 */
  remainingDiagnostics: CleanseDiagnostic[];
  /** 无法定位到行而未参与派发的诊断 */
  unlocatableDiagnostics: CleanseDiagnostic[];
  /** 跳过项总数（不可定位诊断 + 缺失检查器由事件侧补充） */
  totalSkipped: number;
  /** 失败上下文（批次失败/验证失败均可定位） */
  failureContexts: CleanseFailureContext[];
  /** 各轮失败批次序号汇总 */
  failedBatches: number[];
}

/** 诊断规则统计键（规则缺失时回退检查器名） */
function ruleKeyOf(diagnostic: CleanseDiagnostic): string {
  return diagnostic.rule ?? diagnostic.checker;
}

/** 轮次记录按规则统计已修分布（规则缺失回退检查器名） */
function countRepairedByRule(rounds: readonly CleanseRoundResult[]): Record<string, number> {
  const repairedByRule: Record<string, number> = {};
  for (const round of rounds) {
    for (const diagnostic of round.repaired) {
      const key = ruleKeyOf(diagnostic);
      repairedByRule[key] = (repairedByRule[key] ?? 0) + 1;
    }
  }
  return repairedByRule;
}

/** 失败输出保留上限（字符；防长日志撑爆报告） */
const FAILURE_OUTPUT_LIMIT = 2_000;

/** 截断失败输出（保留可诊断头部） */
function truncateOutput(output: string | undefined): string | undefined {
  if (!output) return undefined;
  return output.length > FAILURE_OUTPUT_LIMIT ? `${output.slice(0, FAILURE_OUTPUT_LIMIT)}…` : output;
}

/** 从轮次账目提取失败上下文（批次失败 + 验证失败） */
function collectFailureContexts(rounds: readonly CleanseRoundResult[]): CleanseFailureContext[] {
  const contexts: CleanseFailureContext[] = [];
  for (const round of rounds) {
    for (const outcome of round.dispatch.outcomes) {
      if (outcome.success) continue;
      const batch = round.dispatched.find((item) => item.index === outcome.batchIndex);
      const output = truncateOutput(outcome.output);
      contexts.push({
        stage: 'repair',
        batchIndex: outcome.batchIndex,
        error: outcome.error ?? '修复批次失败',
        ...(output ? { output } : {}),
        diagnostics: batch ? [...batch.diagnostics] : [],
      });
    }
    for (const failure of round.verificationFailures ?? []) {
      contexts.push({
        stage: 'verify',
        checker: failure.checker,
        error: failure.error,
        diagnostics: [...failure.diagnostics],
      });
    }
  }
  return contexts;
}

/**
 * 汇总报告主入口
 * 账目一致性：totalInitial = totalRepaired + totalRemaining（残留 = 最后一轮验证快照 + 不可定位诊断）
 * @param input 循环轮次账目
 */
export function summarizeReport(input: CleanseLoopRoundsInput): CleanseReport {
  const { initialDiagnostics, rounds, unlocatableDiagnostics = [], aborted = false } = input;
  const lastRound = rounds.length > 0 ? rounds[rounds.length - 1] : undefined;
  const merged = new Map<string, CleanseDiagnostic>();
  for (const diagnostic of lastRound?.remaining ?? []) {
    merged.set(diagnosticKey(diagnostic), diagnostic);
  }
  for (const diagnostic of unlocatableDiagnostics) {
    merged.set(diagnosticKey(diagnostic), diagnostic);
  }
  const remainingDiagnostics = [...merged.values()];
  const failedBatches = rounds.flatMap((round) => round.dispatch.failedBatches);
  const failureContexts = collectFailureContexts(rounds);
  const repairedByRule = countRepairedByRule(rounds);
  const remainingByFile: Record<string, number> = {};
  for (const diagnostic of remainingDiagnostics) {
    const file = diagnostic.file ?? '<project>';
    remainingByFile[file] = (remainingByFile[file] ?? 0) + 1;
  }
  const status: CleanseLoopStatus = aborted
    ? 'aborted'
    : remainingDiagnostics.length === 0 && failureContexts.length === 0
      ? 'clean'
      : 'unresolved';
  const totalRepaired = rounds.reduce((sum, round) => sum + round.repaired.length, 0);
  return {
    status,
    rounds: rounds.length,
    totalInitial: initialDiagnostics.length,
    totalRepaired,
    totalRemaining: remainingDiagnostics.length,
    repairedByRule,
    remainingByFile,
    remainingDiagnostics,
    unlocatableDiagnostics: [...unlocatableDiagnostics],
    totalSkipped: unlocatableDiagnostics.length,
    failureContexts,
    failedBatches,
  };
}

/** 批次进度快照（UI 状态行直接渲染的当前批/轮次信息） */
export interface CleanseProgressSnapshot {
  /** 当前轮次（从 1 起；未开始为 0） */
  currentRound: number;
  /** 已完成轮次数 */
  totalRounds: number;
  /** 当前批序号（从 1 起；未派发为 0） */
  currentBatch: 0 | number;
  /** 本轮总批次数 */
  totalBatches: number;
  /** 在跑批次数 */
  activeBatches: number;
  /** 本轮已完成批次数 */
  finishedBatches: number;
}

/** 空进度快照（未开始状态） */
export function emptyProgressSnapshot(): CleanseProgressSnapshot {
  return { currentRound: 0, totalRounds: 0, currentBatch: 0, totalBatches: 0, activeBatches: 0, finishedBatches: 0 };
}

/** 进度事件归约：从事件序列还原最新快照（纯函数，可重放） */
export function reduceProgressSnapshot(snapshot: CleanseProgressSnapshot, event: CleanseProgressEvent): CleanseProgressSnapshot {
  switch (event.type) {
    case 'round-start':
      return { currentRound: event.round, totalRounds: snapshot.totalRounds, currentBatch: 0, totalBatches: 0, activeBatches: 0, finishedBatches: 0 };
    case 'round-finish':
      return { ...snapshot, totalRounds: Math.max(snapshot.totalRounds, event.round) };
    case 'batch-start':
      return {
        ...snapshot,
        currentBatch: (event.batchIndex ?? 0) + 1,
        totalBatches: event.totalBatches ?? 0,
        activeBatches: snapshot.activeBatches + 1,
      };
    case 'batch-finish':
      return {
        ...snapshot,
        activeBatches: Math.max(0, snapshot.activeBatches - 1),
        finishedBatches: snapshot.finishedBatches + 1,
      };
    default:
      return snapshot;
  }
}

/** 批次摘要文本（进度行渲染素材：批号/文件数/诊断数） */
export function formatBatchSummary(batch: CleanseRepairBatch): string {
  const files = batch.groups.map((group) => group.file ?? '<project>').join(', ');
  return `批次 ${batch.index + 1}/${batch.groups.length} 个文件（${files}），共 ${batch.diagnosticCount} 条诊断`;
}

/** 诊断涉及语言（转发负载划分推断，供报告卡展示语言标签） */
export { inferLanguageFromPath };
export type { CleanseDispatchResult, CleanseRepairBatch, CleanseRoundResult };
