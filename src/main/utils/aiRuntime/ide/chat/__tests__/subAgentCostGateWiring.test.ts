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

/** 取源码中 anchor 从 from 起首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(anchor: string, from = 0): number {
  const index = chatServiceSource.indexOf(anchor, from);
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
    expect(block).toContain('subGateBudgets.sessionBudget > 0 || subGateBudgets.dailyBudget > 0');
    // info 复用父线程既有门判定（同累计器，预算耗尽子代理轮拒付）
    expect(block).toContain('costGateStore.judge(');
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
    const usageStart = indexOfOrThrow('subTotalUsage = (await subResult.totalUsage) as');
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
    expect(block).toContain('...resolveCostGatePricing(),');
    // info 观测：子代理入账发射（error_classified 复用 + action 区分 subagent）
    expect(block).toContain("action: 'subagent-record'");
    expect(block).toContain('subGateRecord.turnCost');
    expect(block).toContain('subGateRecord.sessionSpent');
    expect(block).toContain('subGateRecord.dailySpent');
  });

  it('totalUsage 不可用时回退步级累计用量（sumStepGateUsage 兜底，防已消耗 token 被吞）', () => {
    const usageStart = indexOfOrThrow('subTotalUsage = (await subResult.totalUsage) as');
    const usageEnd = indexOfOrThrow('const keepAlive = task.keepAlive === true;');
    const block = chatServiceSource.slice(usageStart, usageEnd);
    // info totalUsage 独立 try/catch：reject 不再整体跳过收口
    expect(block).toContain('/* totalUsage 不可用时静默（回退步级累计兜底入账） */');
    // info 回退：totalUsage 缺失时以步级累计聚合（总量 + 缓存腿）
    expect(block).toContain('sumStepGateUsage(subRoundStepUsageSources)');
  });

  it('子代理轮末补遥测 purpose=subagent 与成本归因台账 recordTurnUsage（按父线程归集）', () => {
    const usageStart = indexOfOrThrow('subTotalUsage = (await subResult.totalUsage) as');
    const usageEnd = indexOfOrThrow('const keepAlive = task.keepAlive === true;');
    const block = chatServiceSource.slice(usageStart, usageEnd);
    // info 遥测：子代理轮用量入账（purpose=subagent，threadId=父线程）
    expect(block).toContain('purpose: subUsagePurpose');
    expect(block).toContain('recordUsageEvent({');
    // info 成本归因后台账：后面 recordTurnUsage 同口径（purpose=subagent/step）
    expect(block).toContain('recordTurnUsage({');
    expect(block).toContain('purpose: subUsagePurpose');
  });
});

describe('子代理成本闸接线（失败/中止轮补账防漏计）', () => {
  it('onStepFinish 实时累计步级用量源（stream 中途失败时 catch 可用）', () => {
    // info 子代理轮步级用量累计源声明（每轮重置，防跨轮串账）
    expect(chatServiceSource).toMatch(
      /const subRoundStepUsageSources: SubagentStepUsageSource\[\] = \[\];/,
    );
    // info onStepFinish 中把每步 usage 入数组（roundSteps 不可用时的兜底数据源）
    expect(chatServiceSource).toMatch(
      /subRoundStepUsageSources\.push\(\{ usage: step\.usage \}\)/,
    );
  });

  it('catch 路径以步级累计补账（未入账且门启用时补 costGate recordTurn + 遥测 + 归因 + 观测）', () => {
    const catchIdx = indexOfOrThrow('} catch (err) {\n              // info 异常路径清理：停止超时计时器');
    // info 以 catch 块内下一个唯一锚点收边界，避免字符窗口随补账字段增长而截断
    const catchEnd = indexOfOrThrow('// info 中断语义映射：AbortError/中止信号', catchIdx);
    expect(catchEnd).toBeGreaterThan(catchIdx);
    const block = chatServiceSource.slice(catchIdx, catchEnd);
    // info 防双计门：try 成功收口（subRoundAccounted）或无门上下文时跳过
    expect(block).toContain('if (subGateArmedRound && !subRoundAccounted && subGateModelIdRound)');
    // info 以步级累计用量聚合补账
    expect(block).toContain('sumStepGateUsage(subRoundStepUsageSources)');
    expect(block).toContain('costGateStore.recordTurn({');
    // info 补账同时补遥测（purpose=subagent/step）与成本归因（recordTurnUsage）
    expect(block).toContain('purpose: subUsagePurpose');
    expect(block).toContain('recordTurnUsage({');
    // info 观测：失败/中止轮入账发射（action 区分 subagent-record-error）
    expect(block).toContain("action: 'subagent-record-error'");
  });

  it('门状态/计价维度提升到 try 外（catch 可读取本轮 armed/modelId/vendorId）', () => {
    expect(chatServiceSource).toMatch(/let subGateArmedRound = false;/);
    expect(chatServiceSource).toMatch(/let subGateModelIdRound: string \| undefined;/);
    expect(chatServiceSource).toMatch(/let subGateVendorIdRound: string \| undefined;/);
    expect(chatServiceSource).toMatch(/let subRoundAccounted = false;/);
    // info 门判定后回写收口上下文
    expect(chatServiceSource).toMatch(/subGateArmedRound = subGateArmed;/);
  });
});
