/**
 * subagentUsageCore — 子代理用量分列口径（纯函数，无 IO）。
 *
 * 口径：
 * - 占用上下文（contextTokens）：provider 上报值优先；否则用计费总量减去供应商编排 token，
 *   与主会话上下文估算同口径，供父线程按占用做预算。
 * - 计费 token（billableTokens）：本轮累计计费总量，用于成本展示与归集。
 * - 预算只消费 contextTokens，billable 不参与占用预算。
 */

/** 用量分列结果 */
export interface SubagentUsageColumns {
  /** 占用上下文 token（预算消费值） */
  contextTokens: number;
  /** 计费 token 总量（成本展示值） */
  billableTokens: number;
}

/** 子代理用量记录（宽松结构；字段名兼容多套命名） */
export interface SubagentUsageRecord {
  /** 输入 token */
  inputTokens?: number;
  /** 输出 token */
  outputTokens?: number;
  /** 总 token */
  totalTokens?: number;
  /** 缓存读取 token */
  cacheReadTokens?: number;
  /** 缓存写入 token */
  cacheWriteTokens?: number;
  /** 占用上下文 token（provider 上报） */
  contextTokens?: number;
  /** 计费 token 总量 */
  billableTokens?: number;
}

/** 占用预算结果（预算只消费 contextTokens） */
export interface SubagentUsageBudget {
  /** 已占用上下文 token */
  usedTokens: number;
  /** 剩余占用预算（未提供预算时为 undefined） */
  remainingTokens?: number;
  /** 计费 token（仅供展示，不参与预算） */
  billableTokens: number;
}

/** 读取第一条有限数值字段 */
function readNumber(record: Record<string, unknown>, keys: readonly string[]): number {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return 0;
}

/** 读取编排 token 记录（缺失或非对象时 undefined） */
function readOrchestration(raw: Record<string, unknown>): Record<string, unknown> | undefined {
  const orchestration = raw.orchestration;
  return orchestration && typeof orchestration === 'object'
    ? (orchestration as Record<string, unknown>)
    : undefined;
}

/**
 * 归一用量分列为占用/计费两列
 * @param raw 原始用量记录（provider 或本地任务用量）
 * @returns 占用上下文与计费总量
 */
export function resolveSubagentUsageColumns(raw: unknown): SubagentUsageColumns {
  if (!raw || typeof raw !== 'object') {
    return { contextTokens: 0, billableTokens: 0 };
  }
  /** 宽松用量记录 */
  const record = raw as Record<string, unknown>;
  /** 输入 token（兼容多套字段名） */
  const input = readNumber(record, ['inputTokens', 'input', 'promptTokens', 'prompt_tokens']);
  /** 输出 token（兼容多套字段名） */
  const output = readNumber(record, ['outputTokens', 'output', 'completionTokens', 'completion_tokens']);
  /** 缓存读取 token（兼容多套字段名） */
  const cacheRead = readNumber(record, [
    'cacheReadTokens',
    'cacheRead',
    'cache_read',
    'cacheReadInputTokens',
    'cachedTokens',
  ]);
  /** 缓存写入 token（兼容多套字段名） */
  const cacheWrite = readNumber(record, [
    'cacheWriteTokens',
    'cacheWrite',
    'cache_write',
    'cacheWriteInputTokens',
  ]);
  /** 计费总量（缺失时用分桶求和） */
  const total = readNumber(record, ['totalTokens', 'total', 'total_tokens']);
  /** 已标注的计费总量（分列结果二次解析时复用） */
  const annotatedBillable = readNumber(record, ['billableTokens']);
  /** 计费 token 总量 */
  const bucketBillable = total > 0 ? total : input + output + cacheRead + cacheWrite;
  const billableTokens = Math.max(
    0,
    Math.trunc(bucketBillable > 0 ? bucketBillable : annotatedBillable),
  );
  /** provider 上报的占用上下文（缺失时 undefined） */
  const reportedContext =
    typeof record.contextTokens === 'number' && Number.isFinite(record.contextTokens)
      ? record.contextTokens
      : typeof record.context_tokens === 'number' && Number.isFinite(record.context_tokens)
        ? record.context_tokens
        : undefined;
  /** 供应商编排 token（计费但不会回放进上下文） */
  const orchestration = readOrchestration(record);
  /** 编排 token 总量 */
  const orchestrationTotal = orchestration
    ? readNumber(orchestration, ['input']) +
      readNumber(orchestration, ['output']) +
      readNumber(orchestration, ['cacheRead', 'cache_read'])
    : 0;
  /** 占用上下文：上报优先，否则计费总量减编排 token */
  const contextTokens = Math.max(
    0,
    Math.trunc(reportedContext !== undefined ? reportedContext : billableTokens - orchestrationTotal),
  );
  return { contextTokens, billableTokens };
}

/**
 * 给任务用量补充占用/计费分列（保留既有字段，向后兼容）
 * @param usage 既有任务用量
 * @returns 追加 contextTokens/billableTokens 的用量对象
 */
export function annotateSubagentUsageColumns(
  usage: SubagentUsageRecord,
): SubagentUsageRecord & SubagentUsageColumns {
  /** 分列结果 */
  const columns = resolveSubagentUsageColumns(usage);
  return { ...usage, ...columns };
}

/**
 * 从步级用量聚合分列
 * - 计费：各步计费总量累加；
 * - 占用：取最后一个有用量步的占用值（最近一次请求的上下文规模）。
 * @param steps 步级结果（含 usage）
 * @returns 聚合后的分列
 */
export function resolveSubagentUsageColumnsFromSteps(
  steps: ReadonlyArray<{ usage?: unknown }>,
): SubagentUsageColumns {
  /** 计费累计 */
  let billableTokens = 0;
  /** 最近一次占用上下文 */
  let contextTokens = 0;
  for (const step of steps) {
    if (!step || typeof step !== 'object' || !step.usage) {
      continue;
    }
    /** 单步分列 */
    const columns = resolveSubagentUsageColumns(step.usage);
    if (columns.billableTokens <= 0 && columns.contextTokens <= 0) {
      continue;
    }
    billableTokens += columns.billableTokens;
    contextTokens = columns.contextTokens;
  }
  return { contextTokens, billableTokens };
}

/**
 * 按占用上下文计算预算（billable 不参与消费）
 * @param input 用量与可选预算上限
 * @returns 已占用/剩余占用/计费分列
 */
export function resolveSubagentUsageBudget(input: {
  /** 用量记录 */
  usage?: unknown;
  /** 占用预算上限（缺省不限） */
  budgetTokens?: number;
}): SubagentUsageBudget {
  /** 用量分列 */
  const columns = resolveSubagentUsageColumns(input.usage);
  /** 预算上限 */
  const budget = input.budgetTokens;
  return {
    usedTokens: columns.contextTokens,
    ...(typeof budget === 'number' && Number.isFinite(budget)
      ? { remainingTokens: Math.max(0, Math.trunc(budget) - columns.contextTokens) }
      : {}),
    billableTokens: columns.billableTokens,
  };
}

/**
 * 构造模型可见的用量摘要行（TaskOutput 等文本结果使用）
 * @param usage 用量记录
 * @returns 摘要行；无用量信号时 undefined
 */
export function formatSubagentUsageLine(usage: unknown): string | undefined {
  /** 用量分列 */
  const columns = resolveSubagentUsageColumns(usage);
  if (columns.contextTokens <= 0 && columns.billableTokens <= 0) {
    return undefined;
  }
  return `[subagent usage: contextTokens=${columns.contextTokens}, billableTokens=${columns.billableTokens}]`;
}
