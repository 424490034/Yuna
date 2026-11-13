/**
 * autoThinkingCore 测试 — 候选超时换候选与超时冷却接线
 */
import { classifyAutoThinkingViaJudge } from '../autoThinkingCore';
import type { AutoThinkingDifficulty, AutoThinkingJudgeDeps } from '../autoThinkingCore';
import { JudgmentCache } from '../../../core/judgment/judgmentCache';
import {
  JudgmentCooldown,
  JudgmentTimeoutCooldown,
} from '../../../core/judgment/judgmentRunner';
import type { JudgmentTimeoutEvent } from '../../../core/judgment/judgmentRunner';
import { JudgmentCircuit } from '../../../core/judgment/judgmentCircuit';

describe('统一判官分类超时接线', () => {
  /** 构造隔离判官依赖（含超时冷却与极短硬截止） */
  const freshDeps = (onTimeout: jest.Mock<void, [JudgmentTimeoutEvent]>): AutoThinkingJudgeDeps => ({
    cache: new JudgmentCache<AutoThinkingDifficulty>(),
    cooldown: new JudgmentCooldown(),
    circuit: new JudgmentCircuit(),
    timeout: new JudgmentTimeoutCooldown(),
    attemptTimeoutMs: 20,
    onTimeout,
  });

  it('候选超时换下一候选；冷却期内不再重撞卡死候选', async () => {
    const onTimeout = jest.fn<void, [JudgmentTimeoutEvent]>();
    const deps = freshDeps(onTimeout);
    // info 永不落定的首个候选模拟 native judge 卡死
    const hanging = jest.fn(() => new Promise<string>(() => {}));
    const fallback = jest.fn().mockResolvedValue('medium');
    const candidates = [
      { id: 'model-a', run: hanging },
      { id: 'model-b', run: fallback },
    ];

    const first = await classifyAutoThinkingViaJudge({
      lastUserText: '设计跨模块重构方案',
      candidates,
      deps,
    });
    expect(first).toMatchObject({ level: 'medium', candidateId: 'model-b', calls: 2 });
    expect(onTimeout).toHaveBeenCalledTimes(1);

    // info 第二次换输入避免结果缓存命中：卡死候选仍在冷却，直接走下一候选
    const second = await classifyAutoThinkingViaJudge({
      lastUserText: '再设计一个跨模块重构方案',
      candidates,
      deps,
    });
    expect(second).toMatchObject({ level: 'medium', candidateId: 'model-b', calls: 1 });
    expect(hanging).toHaveBeenCalledTimes(1);
  });
});
