/** metricsAuditChecks — 指标核对的逐项检查（纯函数，供 metricsAuditCore 使用）。 */
import type {
  BrowserMetricsAudit,
  LatencyAuditTurn,
  MetricsAuditCheck,
  MetricsAuditCounters,
  UsageAuditEvent,
  UsageAuditFacts,
} from './metricsAuditCore';
import { isUsageEventFailed } from './usageEventClassCore';

/** 读取有限数字（非法值归零） */
export function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** 用量事件 token 求和 */
export function sumTokens(
  events: readonly UsageAuditEvent[],
  key: 'input' | 'output' | 'cacheRead' | 'cacheWrite',
): number {
  return events.reduce((sum, event) => sum + num(event[key]), 0);
}

/** 构造单项结论 */
export function check(
  name: string,
  expected: number | string,
  actual: number | string,
  detail?: string,
): MetricsAuditCheck {
  return {
    name,
    ok: expected === actual,
    expected,
    actual,
    ...(detail ? { detail } : {}),
  };
}

/** 核对账本与范围事实一致 */
export function auditUsageFacts(
  events: readonly UsageAuditEvent[],
  facts: UsageAuditFacts,
): MetricsAuditCheck[] {
  /** 失败事件数 */
  const failed = events.filter((event) => isUsageEventFailed(event)).length;
  return [
    check('usage.requests', events.length, facts.requests),
    check('usage.failed', failed, facts.failed),
    check('usage.inputTokens', sumTokens(events, 'input'), facts.inputTokens),
    check('usage.outputTokens', sumTokens(events, 'output'), facts.outputTokens),
    check('usage.cacheReadTokens', sumTokens(events, 'cacheRead'), facts.cacheReadTokens),
    check('usage.cacheWriteTokens', sumTokens(events, 'cacheWrite'), facts.cacheWriteTokens),
    check('usage.totalTokens', facts.totalTokens, facts.inputTokens + facts.outputTokens),
  ];
}

/** 核对主轮/子代理/团队/后台/预热/失败/副调用拆分无重复 */
export function auditTurnSplit(
  main: readonly UsageAuditEvent[],
  subagent: readonly UsageAuditEvent[],
  team: readonly UsageAuditEvent[],
  background: readonly UsageAuditEvent[],
  warm: readonly UsageAuditEvent[],
  errors: readonly UsageAuditEvent[],
  title: readonly UsageAuditEvent[],
  step: readonly UsageAuditEvent[],
  total: number,
): MetricsAuditCheck[] {
  return [
    check(
      'split.total',
      total,
      main.length +
        subagent.length +
        team.length +
        background.length +
        warm.length +
        errors.length +
        title.length +
        step.length,
    ),
  ];
}

/** 核对延迟轮次与账本 token 口径一致 */
export function auditLatencyReconcile(
  events: readonly UsageAuditEvent[],
  single: readonly UsageAuditEvent[],
  latencyTurns: readonly LatencyAuditTurn[],
): MetricsAuditCheck[] {
  /** 轮次 id 去重 */
  const uniqueTurnIds = new Set(latencyTurns.map((turn) => turn.turnId)).size;
  return [
    check('latency.uniqueTurnIds', latencyTurns.length, uniqueTurnIds),
    check(
      'latency.cacheRead',
      sumTokens(events, 'cacheRead'),
      latencyTurns.reduce((sum, turn) => sum + num(turn.cacheReadTokens), 0) +
        sumTokens(single, 'cacheRead'),
    ),
    check(
      'latency.input',
      sumTokens(events, 'input'),
      latencyTurns.reduce((sum, turn) => sum + num(turn.inputTokens), 0) + sumTokens(single, 'input'),
    ),
    check(
      'latency.output',
      sumTokens(events, 'output'),
      latencyTurns.reduce((sum, turn) => sum + num(turn.outputTokens), 0) +
        sumTokens(single, 'output'),
    ),
  ];
}

/** 核对压缩与等待计数器自洽 */
export function auditCounters(counters: MetricsAuditCounters | undefined): MetricsAuditCheck[] {
  if (!counters) {
    return [];
  }
  return [
    check('counters.compactionTriggered', counters.compactionTriggered <= counters.compactionEvaluations ? 1 : 0, 1),
    check('counters.waitTimeouts', counters.waitTimeouts <= counters.waitWakes ? 1 : 0, 1),
    check('counters.waitElapsed', counters.waitElapsedMsSum >= 0 ? 1 : 0, 1),
  ];
}

/** 核对浏览器指标自洽 */
export function auditBrowser(browser: BrowserMetricsAudit | undefined): MetricsAuditCheck[] {
  if (!browser) {
    return [];
  }
  return [
    check('browser.total', browser.total, browser.ok + browser.failed),
    check('browser.fastFailWithinFailed', browser.fastFail <= browser.failed ? 1 : 0, 1),
  ];
}
