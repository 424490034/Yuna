/**
 * subagentUsageCore 单测。
 *
 * 覆盖：占用/计费分列、编排 token 扣除、字段别名、步级聚合与预算只消费占用值。
 */

import {
  annotateSubagentUsageColumns,
  formatSubagentUsageLine,
  resolveSubagentUsageBudget,
  resolveSubagentUsageColumns,
  resolveSubagentUsageColumnsFromSteps,
} from '../subagentUsageCore';

describe('resolveSubagentUsageColumns', () => {
  it('provider 上报 contextTokens 时优先作为占用值', () => {
    const columns = resolveSubagentUsageColumns({
      input: 100,
      output: 20,
      cacheRead: 400,
      cacheWrite: 30,
      totalTokens: 550,
      contextTokens: 500,
    });
    expect(columns).toEqual({ contextTokens: 500, billableTokens: 550 });
  });

  it('无 contextTokens 时用计费总量扣除编排 token', () => {
    const columns = resolveSubagentUsageColumns({
      input: 5_517,
      output: 29,
      cacheRead: 181_248,
      cacheWrite: 0,
      totalTokens: 186_794 + 5_629,
      orchestration: { input: 5_629 },
    });
    expect(columns.contextTokens).toBe(186_794);
    expect(columns.billableTokens).toBe(192_423);
  });

  it('无 totalTokens 时按分桶求和，并兼容本地字段名', () => {
    const columns = resolveSubagentUsageColumns({
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 100,
      cacheWriteTokens: 3,
    });
    expect(columns).toEqual({ contextTokens: 118, billableTokens: 118 });
  });

  it('无效/空用量归零', () => {
    expect(resolveSubagentUsageColumns(undefined)).toEqual({
      contextTokens: 0,
      billableTokens: 0,
    });
    expect(resolveSubagentUsageColumns('bad')).toEqual({
      contextTokens: 0,
      billableTokens: 0,
    });
  });
});

describe('resolveSubagentUsageColumnsFromSteps', () => {
  it('计费累加各步，占用取最近一步', () => {
    const columns = resolveSubagentUsageColumnsFromSteps([
      { usage: { inputTokens: 100, outputTokens: 10 } },
      { usage: { inputTokens: 300, outputTokens: 20 } },
    ]);
    expect(columns.billableTokens).toBe(430);
    expect(columns.contextTokens).toBe(320);
  });

  it('跳过无用量步并容忍空列表', () => {
    expect(resolveSubagentUsageColumnsFromSteps([])).toEqual({
      contextTokens: 0,
      billableTokens: 0,
    });
    expect(
      resolveSubagentUsageColumnsFromSteps([{}, { usage: undefined }]),
    ).toEqual({ contextTokens: 0, billableTokens: 0 });
  });
});

describe('resolveSubagentUsageBudget', () => {
  it('预算只消费 contextTokens，billable 仅展示', () => {
    const budget = resolveSubagentUsageBudget({
      usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120, contextTokens: 90 },
      budgetTokens: 100,
    });
    expect(budget.usedTokens).toBe(90);
    expect(budget.remainingTokens).toBe(10);
    expect(budget.billableTokens).toBe(120);
  });

  it('未提供预算时不给剩余值，且剩余不为负', () => {
    expect(
      resolveSubagentUsageBudget({ usage: { contextTokens: 90 } }).remainingTokens,
    ).toBeUndefined();
    expect(
      resolveSubagentUsageBudget({
        usage: { contextTokens: 150 },
        budgetTokens: 100,
      }).remainingTokens,
    ).toBe(0);
  });
});

describe('用量附加与文本摘要', () => {
  it('annotate 保留既有字段并补充分列', () => {
    const usage = annotateSubagentUsageColumns({
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
    });
    expect(usage.inputTokens).toBe(10);
    expect(usage.billableTokens).toBe(15);
    expect(usage.contextTokens).toBe(15);
  });

  it('文本摘要包含占用与计费两列；无信号返回 undefined', () => {
    const line = formatSubagentUsageLine({ contextTokens: 12, billableTokens: 30 });
    expect(line).toContain('contextTokens=12');
    expect(line).toContain('billableTokens=30');
    expect(formatSubagentUsageLine({})).toBeUndefined();
  });
});
