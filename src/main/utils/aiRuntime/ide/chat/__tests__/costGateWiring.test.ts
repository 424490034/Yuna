/**
 * @jest-environment node
 */
// info 成本闸接线测试（X3/X4）：ideChatService 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式，同 strategyObserveWiring.test.ts）；
// info 判定/计价/累计语义由 costGateCore.test.ts 真实单测覆盖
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

describe('成本闸接线（X3 轮前判定闸）', () => {
  it('核心模块接入：有态宿主创建与预算读取链就位', () => {
    expect(chatServiceSource).toContain("from './costGateCore'");
    expect(chatServiceSource).toContain('createCostGateStore()');
    expect(chatServiceSource).toContain('function resolveCostGateBudgets()');
    // info 预算来源为 agent 域设置快照 costGate 分区（X5 设置域接入点）
    expect(chatServiceSource).toContain('readAgentSettingsSnapshot().costGate');
    // info 0=不限归一：非法/负值按 0 处理，配置异常不误杀
    expect(chatServiceSource).toContain('function normalizeBudgetUsd(');
  });

  it('轮前闸位于网关冷却门之后、同线程重复发送拒绝之前（拒付走既有失败收口形态）', () => {
    const gateStart = indexOfOrThrow(
      'const healthBan = readGatewayCooldownMessage(resolution.config.baseUrl);',
    );
    // info 锚取 runIdeChatTurn 内的同线程重复发送拒绝（文件内多处 runningTurns 访问，取唯一 if 形态）
    const registerIdx = indexOfOrThrow('if (runningTurns.has(threadId)) {');
    expect(registerIdx).toBeGreaterThan(gateStart);
    const block = chatServiceSource.slice(gateStart, registerIdx);
    // info 预算读取与启用门（两档均 0=不限时零开销直通，缺省 bit-identical）
    expect(block).toContain('const costGateBudgets = resolveCostGateBudgets();');
    expect(block).toContain('costGateBudgets.sessionBudgetUsd > 0 || costGateBudgets.dailyBudgetUsd > 0');
    expect(block).toContain('costGateStore.judge(threadId, costGateBudgets');
    // info 拒付收口与网关冷却门同形态：error 事件 + 失败落库 + settled(failed)
    expect(block).toContain("type: 'error'");
    expect(block).toContain('buildFailedTurnStructuredContent(gateText)');
    expect(block).toContain("onSettled?.('failed', '')");
    // info 观测：拦截发生发射（error_classified 复用 + phase/action 区分）
    expect(block).toContain('STRATEGY_OBSERVE_ERROR_CLASSIFIED');
    expect(block).toContain("phase: 'cost-gate'");
    expect(block).toContain("action: 'abort'");
  });
});

describe('成本闸接线（X3 轮末收口累计）', () => {
  it('累计点位于轮末成本归因之后，预算启用时并入累计器', () => {
    const costIdx = indexOfOrThrow('turnCost = attribution.total.cost;');
    const after = chatServiceSource.slice(costIdx, costIdx + 1800);
    // info 启用门与轮前闸同源（costGateArmed），缺省两档 0 时零开销直通
    expect(after).toContain('if (costGateArmed)');
    expect(after).toContain('costGateStore.recordTurn({');
    expect(after).toContain('prices: resolveModelPrices()');
  });
});

describe('成本闸接线（X4 逐轮观测）', () => {
  it('逐轮成本累计观测与轮末收口同点发射（error_classified 复用 + phase/action 区分）', () => {
    const costIdx = indexOfOrThrow('turnCost = attribution.total.cost;');
    const after = chatServiceSource.slice(costIdx, costIdx + 2200);
    expect(after).toContain('STRATEGY_OBSERVE_ERROR_CLASSIFIED');
    expect(after).toContain("phase: 'cost-gate'");
    expect(after).toContain("action: 'record'");
    // info 快照透出：轮次成本 + 会话/单日累计
    expect(after).toContain('gateRecord.turnCostUsd');
    expect(after).toContain('gateRecord.sessionSpentUsd');
    expect(after).toContain('gateRecord.dailySpentUsd');
  });
});
