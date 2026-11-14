/**
 * @jest-environment node
 */
// info 失败/中止轮 usage 落账（R3）与轮内压缩独占看门狗（R4）接线测试：
// info ideChatService 顶层依赖无法在 jest 直接加载，接线断言走源码契约（既有范式）；
// info usage 落账的纯语义（purpose 类型、缓存指标排除）走真实单测
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { aggregateThreadCacheMetrics, type IdeUsageEvent } from '../usageStatsService';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(
  join(__dirname, '..', 'ideChatService.ts'),
  'utf8',
);

// info usageStatsService 源码（purpose 类型契约断言数据源）
const usageStatsSource = readFileSync(
  join(__dirname, '..', 'usageStatsService.ts'),
  'utf8',
);

describe('失败/中止轮 usage 落账接线（purpose=turn-error）', () => {
  it('usage 事件 purpose 联合类型含 turn-error', () => {
    expect(usageStatsSource).toContain("'turn-error'");
  });

  it('usage 事件 purpose 联合类型含 subagent（子代理轮流量按父线程归集）', () => {
    expect(usageStatsSource).toContain("'subagent'");
  });

  it('onStepFinish 实时累计步级用量到轮级落账源（失败路径可用）', () => {
    // info 累计器声明（无步级用量时以全 0 结构兜底落账）
    expect(chatServiceSource).toMatch(/let turnErrorUsage: AccumulatedUsage = \{/);
    // info onStepFinish 中以 mergeUsage 增量累计（extractStepUsage 结果非空才累计）
    expect(chatServiceSource).toMatch(
      /turnErrorUsage = mergeUsage\(turnErrorUsage, stepUsage\)/,
    );
  });

  it('recordTurnErrorUsage 单次落账收口：purpose=turn-error + recorded 防双计', () => {
    // info 收口 helper 定义（purpose 区分失败轮）
    expect(chatServiceSource).toMatch(/const recordTurnErrorUsage = \(\): void => \{/);
    expect(chatServiceSource).toMatch(/purpose: 'turn-error'/);
    // info recorded 标志防多收尾路径双计
    expect(chatServiceSource).toMatch(/if \(turnErrorUsageRecorded\) \{/);
  });

  it('成功轮入账后置防双计标志（收尾段异常不二次入账）', () => {
    // info 成功轮 purpose=turn 落账即置标志（先于计价/成本闸/观测），外层 catch 幂等跳过
    const successIdx = chatServiceSource.indexOf('const attribution = recordTurnUsage({');
    expect(successIdx).toBeGreaterThanOrEqual(0);
    const before = chatServiceSource.slice(Math.max(0, successIdx - 900), successIdx);
    expect(before).toContain('turnErrorUsageRecorded = true;');
  });

  it('recordTurnErrorUsage 同点补成本闸入账（有实效用量并入累计器，全零/非法不入账）', () => {
    const idx = chatServiceSource.indexOf('const recordTurnErrorUsage = (): void => {');
    expect(idx).toBeGreaterThanOrEqual(0);
    const block = chatServiceSource.slice(idx, idx + 1600);
    // info 成本闸启用门 + 有效用量提取（复用 extractSubagentGateUsage 同类判定）
    expect(block).toContain('if (costGateArmed)');
    expect(block).toContain('extractSubagentGateUsage(');
    // info 按同链计价并入累计器 + 观测发射（action 区分 record-error）
    expect(block).toContain('costGateStore.recordTurn({');
    expect(block).toContain("action: 'record-error'");
  });

  it('全部失败/中止收尾路径接线落账（≥10 处，覆盖错误轮/中止轮/重试前/回退前）', () => {
    // info 五条流错误路径 + 中止分支 + catch 中止 + 媒体死路 + 自动重试两处 + 回退 + 最终失败
    const matches = chatServiceSource.match(/recordTurnErrorUsage\(\);/g) ?? [];
    // info 定义行之外的调用数（helper 体内无自调用；声明匹配不计，调用数应 ≥ 10）
    expect(matches.length).toBeGreaterThanOrEqual(10);
  });

  it('关键收尾块落账接线（中止分支/自动重试/模型回退/最终失败）', () => {
    // info 中止分支：onSettled(abortStatus) 前落账
    const abortIdx = chatServiceSource.indexOf("onSettled?.(abortStatus, turnBuilder.flattenText());");
    expect(abortIdx).toBeGreaterThanOrEqual(0);
    expect(chatServiceSource.slice(Math.max(0, abortIdx - 600), abortIdx)).toContain(
      'recordTurnErrorUsage();',
    );
    // info 自动重试递归前落账（失败 attempt 照常入账）
    const retryIdx = chatServiceSource.indexOf(
      'return runIdeChatTurn({ ...options, autoRetryAttempt: autoRetryAttempt + 1 });',
    );
    expect(retryIdx).toBeGreaterThanOrEqual(0);
    expect(chatServiceSource.slice(Math.max(0, retryIdx - 600), retryIdx)).toContain(
      'recordTurnErrorUsage();',
    );
    // info 模型回退递归前落账
    const fallbackIdx = chatServiceSource.indexOf(
      'fallbackTriedModelIds: [...fallbackTriedModelIds, nextModelId],',
    );
    expect(fallbackIdx).toBeGreaterThanOrEqual(0);
    expect(chatServiceSource.slice(Math.max(0, fallbackIdx - 900), fallbackIdx)).toContain(
      'recordTurnErrorUsage();',
    );
  });

  it('缓存效果聚合排除 turn-error 事件（失败轮遥测非完整轮次样本）', () => {
    const events: IdeUsageEvent[] = [
      { at: 1, modelId: 'm', threadId: 'a', input: 1000, cacheRead: 800 },
      { at: 2, modelId: 'm', threadId: 'a', purpose: 'turn-error', input: 500, cacheRead: 400 },
    ];
    const metrics = aggregateThreadCacheMetrics(events, 'a');
    expect(metrics.turns).toBe(1);
    expect(metrics.inputTokens).toBe(1000);
  });

  it('缓存效果聚合将 subagent 事件单列统计（不混入主会话命中率）', () => {
    // info 依据 usageStatsService 口径：子代理 system/历史与主轮不同，单列统计避免系统性拉低主会话命中率
    const events: IdeUsageEvent[] = [
      { at: 1, modelId: 'm', threadId: 'a', input: 1000, cacheRead: 800 },
      { at: 2, modelId: 'm', threadId: 'a', purpose: 'subagent', input: 500, cacheRead: 400 },
    ];
    const metrics = aggregateThreadCacheMetrics(events, 'a');
    // info 主会话仅计主轮事件，子代理事件进入独立计数
    expect(metrics.turns).toBe(1);
    expect(metrics.inputTokens).toBe(1000);
    expect(metrics.cacheReadTokens).toBe(800);
    expect(metrics.subagentTurns).toBe(1);
    expect(metrics.subagentInputTokens).toBe(500);
    expect(metrics.subagentCacheReadTokens).toBe(400);
    expect(metrics.subagentHitRate).toBe(80);
  });
});

describe('轮内压缩独占看门狗接线（pause/resume 包裹压缩请求）', () => {
  it('轮内压缩 LLM 调用期间主流 idle 看门狗挂起，完成/异常即恢复', () => {
    // info 定位轮内压缩包裹注释（唯一标识）与真实调用块（包裹注释后首个 toAnthropicCompactionTools）
    const wrapIdx = chatServiceSource.indexOf('// info 轮内压缩是独立 LLM 请求');
    expect(wrapIdx).toBeGreaterThanOrEqual(0);
    const anchorIdx = chatServiceSource.indexOf(
      'tools: toAnthropicCompactionTools(sendTools),',
      wrapIdx,
    );
    expect(anchorIdx).toBeGreaterThanOrEqual(0);
    // info 包裹注释与调用之间：pause 挂起 + await 调用真实在包裹内
    const between = chatServiceSource.slice(wrapIdx, anchorIdx);
    expect(between).toContain('timeoutManager.pause();');
    expect(between).toContain('await compactHistoryForModelSend(');
    // info 调用后 finally 恢复（异常路径同样恢复，防看门狗永久挂起）
    const after = chatServiceSource.slice(anchorIdx, anchorIdx + 600);
    expect(after).toContain('} finally {');
    expect(after).toContain('timeoutManager.resume();');
  });
});
