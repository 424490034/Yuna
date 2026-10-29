/**
 * @jest-environment node
 */
// info 子代理成本闸接线测试：ideChatService 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式，同 costGateWiring.test.ts）；
// info 提取/文案/归集语义由 subAgentCostGateCore.test.ts 真实单测覆盖
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('子代理成本闸接线（轮前判定共享父线程门）', () => {
  it('轮前闸位于子代理轮模型解析成功后、工作区装配前，拒付走任务失败收口形态', () => {
    const gateStart = indexOfOrThrow('probeCtx.config = resolution.config;');
    const gateEnd = indexOfOrThrow('let subWorkspaceRoot = workspaceRoot;');
    expect(gateEnd).toBeGreaterThan(gateStart);
    const block = chatServiceSource.slice(gateStart, gateEnd);
    // info 预算读取与启用门（两档均 0=不限时零开销直通，缺省 bit-identical）
    expect(block).toContain('const subGateBudgets = resolveCostGateBudgets();');
    expect(block).toContain('subGateBudgets.sessionBudgetUsd > 0 || subGateBudgets.dailyBudgetUsd > 0');
    // info 复用父线程既有门判定（同累计器，预算耗尽子代理轮拒付）
    expect(block).toContain('costGateStore.judge(threadId, subGateBudgets');
    // info 拒付收口与任务失败同形态：落终态 + 宿主窗口通知
    expect(block).toContain("finish(task.id, 'failed', subGateText)");
    expect(block).toContain('onBackgroundTaskDone?.(');
    // info 观测：子代理轮拦截发生（error_classified 复用 + action 区分 subagent）
    expect(block).toContain('STRATEGY_OBSERVE_ERROR_CLASSIFIED');
    expect(block).toContain("phase: 'cost-gate'");
    expect(block).toContain("action: 'subagent-abort'");
    expect(block).toContain('buildSubagentGateRefusalText(subGateRefusal)');
  });
});

describe('子代理成本闸接线（轮末收口按父线程归集）', () => {
  it('收口点位于 totalUsage 回填之后，父线程 id 归集并入累计器', () => {
    const usageStart = indexOfOrThrow('const u = (await subResult.totalUsage) as');
    const usageEnd = indexOfOrThrow('const keepAlive = task.keepAlive === true;');
    expect(usageEnd).toBeGreaterThan(usageStart);
    const block = chatServiceSource.slice(usageStart, usageEnd);
    // info 启用门（缺省两档 0 时零开销直通）
    expect(block).toContain('if (subGateArmed)');
    // info 缓存腿按步级汇总（与主轮收口同口径），总量取 totalUsage
    expect(block).toContain('sumStepCacheTokens(');
    expect(block).toContain('extractSubagentGateUsage(');
    // info 归集父线程：recordTurn 直接使用闭包父 threadId（不新增线程键）
    expect(block).toContain('costGateStore.recordTurn({');
    expect(block).toContain('threadId,');
    expect(block).toContain('prices: resolveModelPrices()');
    // info 观测：子代理入账发射（error_classified 复用 + action 区分 subagent）
    expect(block).toContain("action: 'subagent-record'");
    expect(block).toContain('subGateRecord.turnCostUsd');
    expect(block).toContain('subGateRecord.sessionSpentUsd');
    expect(block).toContain('subGateRecord.dailySpentUsd');
  });
});
