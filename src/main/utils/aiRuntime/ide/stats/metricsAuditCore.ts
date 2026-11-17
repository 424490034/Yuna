/**
 * metricsAuditCore — 六期指标核对入口（纯函数，无 IO）。
 *
 * 口径：
 * - 用量事件是唯一账本；范围事实、轮次延迟、子代理/预热/失败分类都必须能由事件还原；
 * - 轮次延迟只覆盖主会话轮，子代理、预热与失败轮单列，不得重复计入主轮；
 * - 压缩与等待计数只按每次评估/每次工具调用登记一次，异常字段由核对拦截。
 */
import { auditBrowser, auditCounters, auditLatencyReconcile, auditTurnSplit, auditUsageFacts } from './metricsAuditChecks';

/** 用量账本事件（只读取核对所需字段） */
export interface UsageAuditEvent {
  /** 事件时刻（毫秒） */
  at: number;
  /** 会话线程 id */
  threadId?: string;
  /** 输入 token */
  input?: number;
  /** 输出 token */
  output?: number;
  /** 缓存读取 token */
  cacheRead?: number;
  /** 缓存写入 token */
  cacheWrite?: number;
  /** 事件用途 */
  purpose?: string;
  /** 失败信息（存在即失败事件） */
  errorMessage?: string;
}

/** 范围用量事实 */
export interface UsageAuditFacts {
  /** 请求数 */
  requests: number;
  /** 失败数 */
  failed: number;
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 总 token */
  totalTokens: number;
}

/** 轮次延迟摘要（只读取核对所需字段） */
export interface LatencyAuditTurn {
  /** 轮次 id */
  turnId: string;
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 轮次结局 */
  outcome?: string;
}

/** 进程内指标计数器（每次评估/每次等待只登记一次） */
export interface MetricsAuditCounters {
  /** 压缩评估次数 */
  compactionEvaluations: number;
  /** 压缩判定触发次数 */
  compactionTriggered: number;
  /** 等待唤醒次数 */
  waitWakes: number;
  /** 等待超时次数 */
  waitTimeouts: number;
  /** 等待累计耗时（毫秒） */
  waitElapsedMsSum: number;
}

/** 浏览器指标快照 */
export interface BrowserMetricsAudit {
  /** 命令总数 */
  total: number;
  /** 成功数 */
  ok: number;
  /** 失败数 */
  failed: number;
  /** 快速失败数 */
  fastFail: number;
}

/** 核对输入 */
export interface MetricsAuditInput {
  /** 会话线程 id */
  threadId: string;
  /** 用量账本事件（调用方按时间范围与线程裁剪） */
  usageEvents: readonly UsageAuditEvent[];
  /** 范围事实（缺失时跳过事实一致性检查） */
  facts?: UsageAuditFacts;
  /** 主会话轮次延迟（可缺失） */
  latencyTurns?: readonly LatencyAuditTurn[];
  /** 进程内指标计数器（可缺失） */
  counters?: MetricsAuditCounters;
  /** 浏览器指标快照（可缺失） */
  browser?: BrowserMetricsAudit;
}

/** 单项核对结论 */
export interface MetricsAuditCheck {
  /** 检查名 */
  name: string;
  /** 是否通过 */
  ok: boolean;
  /** 期望值 */
  expected: number | string;
  /** 实际值 */
  actual: number | string;
  /** 补充说明 */
  detail?: string;
}

/** 核对汇总计数 */
export interface MetricsAuditSummary {
  /** 账本事件总数 */
  usageEvents: number;
  /** 主轮事件数 */
  mainTurns: number;
  /** 子代理轮数 */
  subagentTurns: number;
  /** 预热请求数 */
  warmRequests: number;
  /** 失败轮数 */
  errorTurns: number;
  /** 主轮延迟条数 */
  latencyTurns: number;
  /** 压缩评估次数 */
  compactionEvaluations: number;
  /** 等待唤醒次数 */
  waitWakes: number;
  /** 浏览器命令数 */
  browserCommands: number;
}

/** 核对报告 */
export interface MetricsAuditReport {
  /** 是否全部通过 */
  ok: boolean;
  /** 逐项结论 */
  checks: MetricsAuditCheck[];
  /** 汇总计数 */
  summary: MetricsAuditSummary;
}

/** 判定事件是否属于当前核对线程 */
function belongsToThread(event: UsageAuditEvent, threadId: string): boolean {
  return event.threadId === undefined || event.threadId === threadId;
}

/**
 * 生成指标核对报告。
 * @param input 核对输入
 * @returns 逐项结论与汇总
 */
export function buildMetricsAudit(input: MetricsAuditInput): MetricsAuditReport {
  /** 当前线程账本事件 */
  const scoped = input.usageEvents.filter((event) => belongsToThread(event, input.threadId));
  /** 主轮事件 */
  const main = scoped.filter((event) => !event.purpose || event.purpose === 'turn');
  /** 子代理轮事件 */
  const subagent = scoped.filter((event) => event.purpose === 'subagent');
  /** 预热事件 */
  const warm = scoped.filter((event) => event.purpose === 'cache-warm');
  /** 失败轮事件 */
  const errors = scoped.filter((event) => event.purpose === 'turn-error');
  /** 标题副调用事件（独立单列，不计入延迟轮次） */
  const title = scoped.filter((event) => event.purpose === 'title');
  /** 延迟轮次 */
  const latencyTurns = input.latencyTurns ?? [];
  /** 逐项结论 */
  const checks: MetricsAuditCheck[] = [
    ...(input.facts ? auditUsageFacts(scoped, input.facts) : []),
    ...auditTurnSplit(main, subagent, warm, errors, title, scoped.length),
    ...auditLatencyReconcile(scoped, subagent, warm, errors, title, latencyTurns),
    ...auditCounters(input.counters),
    ...auditBrowser(input.browser),
  ];
  return {
    ok: checks.every((entry) => entry.ok),
    checks,
    summary: {
      usageEvents: scoped.length,
      mainTurns: main.length,
      subagentTurns: subagent.length,
      warmRequests: warm.length,
      errorTurns: errors.length,
      latencyTurns: latencyTurns.length,
      compactionEvaluations: input.counters?.compactionEvaluations ?? 0,
      waitWakes: input.counters?.waitWakes ?? 0,
      browserCommands: input.browser?.total ?? 0,
    },
  };
}
