/**
 * @jest-environment node
 */
// info 团队编排器成本闸接线测试：ideTeamOrchestrator 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式，同 subAgentCostGateWiring.test.ts）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideTeamOrchestrator 源码（接线契约断言数据源）
const teamSource = readFileSync(
  join(__dirname, '..', '..', 'team', 'ideTeamOrchestrator.ts'),
  'utf8',
);

/** 取源码中 anchor 首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = teamSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('团队编排器成本闸接线（轮前判定拒付不进入状态机）', () => {
  it('轮前闸位于 startTeamTurn 入口校验之后、会话 ctx 构造之前，拒付走返回通道收口', () => {
    const gateStart = indexOfOrThrow("return { ok: false, error: 'team-lead-missing：团队设置中无可用专家' };");
    const gateEnd = indexOfOrThrow('const controller = new AbortController();');
    expect(gateEnd).toBeGreaterThan(gateStart);
    const block = teamSource.slice(gateStart, gateEnd);
    // info 预算读取与启用门（两档均 0=不限时零开销直通）
    expect(block).toContain('const teamGateBudgets = resolveCostGateBudgets();');
    expect(block).toContain(
      'teamGateBudgets.sessionBudgetUsd > 0 || teamGateBudgets.dailyBudgetUsd > 0',
    );
    // info 复用会话线程门判定（同累计器，预算耗尽团队轮拒付）
    expect(block).toContain('costGateStore.judge(input.threadId, teamGateBudgets');
    // info 观测：团队轮拦截发生（error_classified 复用 + action 区分 team-abort）
    expect(block).toContain('STRATEGY_OBSERVE_ERROR_CLASSIFIED');
    expect(block).toContain("phase: 'cost-gate'");
    expect(block).toContain("action: 'team-abort'");
    // info 拒付收口：经返回通道透出（不静默吞掉）
    expect(block).toContain("return { ok: false, error: teamGateRefusal.message };");
  });
});

describe('团队编排器成本闸接线（轮末收口按会话线程归集）', () => {
  it('recordTeamCostGateTurn 收口 helper：预算未配置零开销直通，有 usage 并入累计器 + 观测', () => {
    const idx = indexOfOrThrow('function recordTeamCostGateTurn(input: {');
    const block = teamSource.slice(idx, idx + 1200);
    // info 启用门（缺省两档 0 时零开销直通）
    expect(block).toContain(
      'if (!(budgets.sessionBudgetUsd > 0 || budgets.dailyBudgetUsd > 0))',
    );
    // info 用量有效性判定 + 按会话线程 id 归集并入累计器
    expect(block).toContain('extractSubagentGateUsage(');
    expect(block).toContain('costGateStore.recordTurn({');
    expect(block).toContain('threadId: input.threadId');
    expect(block).toContain('prices: resolveModelPrices()');
    // info 观测：团队轮入账发射（action 区分 team-record）
    expect(block).toContain("action: 'team-record'");
  });

  it('非流式调用与专家流式轮末均接线收口（recordTeamGenerateUsage + stream 块）', () => {
    // info 非流式 helper 内部在 recordUsageEvent 后补成本闸收口
    const genIdx = indexOfOrThrow('function recordTeamGenerateUsage(input: {');
    const genBlock = teamSource.slice(genIdx, genIdx + 1400);
    expect(genBlock).toContain('recordTeamCostGateTurn({');
    // info 专家流式轮末在 recordUsageEvent 后补成本闸收口
    const streamIdx = indexOfOrThrow('// info 按 step 累加 token 用量并落盘');
    const streamBlock = teamSource.slice(streamIdx, streamIdx + 1600);
    expect(streamBlock).toContain('recordTeamCostGateTurn({');
  });
});
