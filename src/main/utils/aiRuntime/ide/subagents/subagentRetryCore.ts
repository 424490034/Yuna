/**
 * subagentRetryCore — 子代理五段闭环判定与失败重试退避纯核心
 *
 * 五段闭环：派生（spawn）→ 执行（execute）→ 回传（report）→ 重试（retry）→ 复活（revive）。
 * 闭环成立要求五段全部出现，且存在一次成功的结果回传（report 阶段无失败原因）。
 * 失败重试按尝试次数上限判定：未达上限给出指数退避（base * 2^(attempts-1)），
 * 达上限则停止重试并在说明中写明原因。
 */

/** 子代理任务阶段 */
export type SubagentStage = 'spawn' | 'execute' | 'report' | 'retry' | 'revive';

/** 任务记录 */
export interface SubagentTaskRecord {
  /** 任务 id */
  id: string;
  /** 阶段 */
  stage: SubagentStage;
  /** 尝试次数 */
  attempts: number;
  /** 最近一次失败原因 */
  lastError?: string;
  /** 最近更新时间 */
  updatedAt: number;
}

/** 闭环结论 */
export interface SubagentClosure {
  /** 是否形成完整五段闭环 */
  complete: boolean;
  /** 各阶段是否到位 */
  stages: Record<SubagentStage, boolean>;
  /** 是否应继续重试 */
  shouldRetry: boolean;
  /** 建议的下一次退避毫秒 */
  backoffMs: number;
  /** 说明 */
  explanation: string;
}

/** 闭环判定可选参数 */
export interface SubagentClosureOptions {
  /** 最大尝试次数（缺省 3） */
  maxAttempts?: number;
  /** 基础退避毫秒（缺省 1000） */
  baseBackoffMs?: number;
}

/** 阶段推进可选参数 */
export interface AdvanceStageOptions {
  /** 当前时间（缺省取系统时间） */
  now?: number;
}

/** 五段闭环的阶段顺序 */
const CLOSURE_STAGES: readonly SubagentStage[] = ['spawn', 'execute', 'report', 'retry', 'revive'];

/** 默认最大尝试次数 */
const DEFAULT_MAX_ATTEMPTS = 3;

/** 默认基础退避（毫秒） */
const DEFAULT_BASE_BACKOFF_MS = 1000;

/** 阶段中文名（用于说明文案） */
const STAGE_LABELS: Record<SubagentStage, string> = {
  spawn: '派生',
  execute: '执行',
  report: '回传',
  retry: '重试',
  revive: '复活',
};

/** 取出指定任务最新的记录（按更新时间倒序取首条） */
function pickLatestRecord(records: readonly SubagentTaskRecord[], taskId: string): SubagentTaskRecord | undefined {
  let latest: SubagentTaskRecord | undefined;
  for (const record of records) {
    if (record.id !== taskId) {
      continue;
    }
    if (!latest || record.updatedAt >= latest.updatedAt) {
      latest = record;
    }
  }
  return latest;
}

/** 取出全局最新的记录所在的任务 id（多任务场景下的焦点任务） */
function pickFocusedTaskId(records: readonly SubagentTaskRecord[]): string | undefined {
  let focused: SubagentTaskRecord | undefined;
  for (const record of records) {
    if (!focused || record.updatedAt >= focused.updatedAt) {
      focused = record;
    }
  }
  return focused?.id;
}

/** 统计焦点任务各阶段是否已出现 */
function buildStageFlags(records: readonly SubagentTaskRecord[], taskId: string): Record<SubagentStage, boolean> {
  const flags: Record<SubagentStage, boolean> = {
    spawn: false,
    execute: false,
    report: false,
    retry: false,
    revive: false,
  };
  for (const record of records) {
    if (record.id === taskId) {
      flags[record.stage] = true;
    }
  }
  return flags;
}

/** 列出缺失的阶段中文名 */
function listMissingStages(stages: Record<SubagentStage, boolean>): string[] {
  return CLOSURE_STAGES.filter((stage) => !stages[stage]).map((stage) => STAGE_LABELS[stage]);
}

/**
 * 判定子代理任务是否形成五段闭环，并给出失败重试与退避结论。
 * @param records 任务阶段记录（可含多个任务，焦点任务取最近更新者）
 * @param options 最大尝试次数与基础退避
 */
export function evaluateSubagentClosure(
  records: readonly SubagentTaskRecord[],
  options?: SubagentClosureOptions,
): SubagentClosure {
  const maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const baseBackoffMs = options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const focusedTaskId = pickFocusedTaskId(records);
  // 无记录：闭环未建立，无失败待处理
  if (!focusedTaskId) {
    return {
      complete: false,
      stages: { spawn: false, execute: false, report: false, retry: false, revive: false },
      shouldRetry: false,
      backoffMs: 0,
      explanation: '无任务记录，五段闭环尚未建立。',
    };
  }
  const stages = buildStageFlags(records, focusedTaskId);
  const missing = listMissingStages(stages);
  // 结果回传：存在一次无失败原因的回传记录
  const reported = records.some(
    (record) => record.id === focusedTaskId && record.stage === 'report' && !record.lastError,
  );
  const complete = missing.length === 0 && reported;
  const latest = pickLatestRecord(records, focusedTaskId);
  const pendingError = latest?.lastError ? latest.lastError : undefined;
  const attempts = pendingError ? latest?.attempts ?? 0 : 0;
  // 未达尝试上限才继续重试，退避按次方递增
  const shouldRetry = pendingError !== undefined && attempts < maxAttempts;
  const backoffMs = shouldRetry ? baseBackoffMs * 2 ** Math.max(0, attempts - 1) : 0;
  const explanation = buildExplanation({
    taskId: focusedTaskId,
    complete,
    missing,
    pendingError,
    attempts,
    maxAttempts,
    shouldRetry,
    backoffMs,
  });
  return { complete, stages, shouldRetry, backoffMs, explanation };
}

/** 闭环结论说明的构造入参 */
interface ExplanationInput {
  /** 焦点任务 id */
  taskId: string;
  /** 是否闭环完整 */
  complete: boolean;
  /** 缺失阶段中文名 */
  missing: string[];
  /** 最近失败原因 */
  pendingError?: string;
  /** 当前尝试次数 */
  attempts: number;
  /** 最大尝试次数 */
  maxAttempts: number;
  /** 是否继续重试 */
  shouldRetry: boolean;
  /** 建议退避毫秒 */
  backoffMs: number;
}

/** 构造闭环结论的中文说明 */
function buildExplanation(input: ExplanationInput): string {
  if (input.complete) {
    return `任务 ${input.taskId}：五段闭环完整（派生→执行→回传→重试→复活），结果已回传，无需重试。`;
  }
  const missingText = input.missing.length > 0 ? input.missing.join('、') : '无';
  const errorText = input.pendingError ? `最近失败：${input.pendingError}；` : '';
  if (input.pendingError === undefined) {
    return `任务 ${input.taskId}：五段闭环未完整（缺失：${missingText}），当前无失败待重试。`;
  }
  if (input.shouldRetry) {
    return (
      `任务 ${input.taskId}：五段闭环未完整（缺失：${missingText}），${errorText}` +
      `将进行第 ${input.attempts + 1} 次尝试，退避 ${input.backoffMs}ms。`
    );
  }
  return (
    `任务 ${input.taskId}：五段闭环未完整（缺失：${missingText}），${errorText}` +
    `已达最大尝试次数 ${input.maxAttempts}，停止重试。`
  );
}

/**
 * 推进子代理任务的阶段：追加一条阶段记录并返回新数组（原数组不变）。
 * - 进入 execute 阶段视为开启一次新尝试，尝试次数累加；
 * - 进入 retry 阶段继承最近失败原因用于留痕；
 * - 其余阶段视为该阶段成功落点，清空历史失败原因。
 * @param records 当前阶段记录
 * @param taskId 任务 id
 * @param nextStage 目标阶段
 * @param options 当前时间
 */
export function advanceSubagentStage(
  records: readonly SubagentTaskRecord[],
  taskId: string,
  nextStage: SubagentStage,
  options?: AdvanceStageOptions,
): SubagentTaskRecord[] {
  const base = pickLatestRecord(records, taskId);
  // 未知任务 id：直接抛错，避免阶段记录挂到不存在的任务上
  if (!base) {
    throw new Error(`未知子代理任务：${taskId}，无法推进到阶段 ${nextStage}`);
  }
  const next: SubagentTaskRecord = {
    id: taskId,
    stage: nextStage,
    attempts: nextStage === 'execute' ? base.attempts + 1 : base.attempts,
    lastError: nextStage === 'retry' ? base.lastError : undefined,
    updatedAt: options?.now ?? Date.now(),
  };
  return [...records, next];
}
