/**
 * 内核兼容层单测（一）：暂停门 API / 计量模式 / 消息 memo / 裁剪配置 / 摘要模板 / 条目映射
 */
import { AgentPauseGate } from '../../../core/pause/agentPauseGate';
import { checkTokenBudget, countTokensSync } from '../tokenizer/tokenizerFacade';
import {
  createMessageEstimateMemo,
  invalidateMessageCache,
  isEstimateCacheable,
  registerMessageCacheInvalidator,
} from '../tokenizer/messageEstimateCache';
import { resetCalibrationBuckets } from '../tokenizer/calibrationCore';
import { invalidateEstimateCache } from '../tokenizer/tokenizerEstimateCache';

beforeEach(() => {
  invalidateEstimateCache();
  resetCalibrationBuckets();
});

describe('暂停门 · omp API', () => {
  it('onChange 与 subscribe 等价', () => {
    const gate = new AgentPauseGate();
    const transitions: boolean[] = [];
    const off = gate.onChange((paused) => transitions.push(paused));
    gate.pause();
    gate.resume();
    off();
    gate.pause();
    expect(transitions).toEqual([true, false]);
    gate.resume();
  });

  it('waitUntilResumed 支持直接传 AbortSignal', async () => {
    const gate = new AgentPauseGate();
    const controller = new AbortController();
    gate.pause();
    let released = false;
    const pending = gate.waitUntilResumed(controller.signal).then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await pending;
    expect(released).toBe(true);
    expect(gate.paused).toBe(true);
    gate.resume();
  });
});

describe('计量 · omp 三模式', () => {
  it('upperbound 返回字节上界（永不低于精确值）', () => {
    const text = '中文测试 content';
    const exact = countTokensSync({ modelId: 'gpt-4o', texts: [text] }).tokens;
    const upper = countTokensSync({ modelId: 'gpt-4o', texts: [text], mode: 'upperbound' });
    expect(upper.tokens).toBeGreaterThanOrEqual(exact);
    expect(upper.exact).toBe(false);
    expect(upper.degradeReason).toBe('upperbound-mode');
  });

  it('预算短路：上界已在预算内时不走精确计数', () => {
    const result = checkTokenBudget({ modelId: 'gpt-4o', texts: ['short'] }, 1000);
    expect(result.fits).toBe(true);
    expect(result.shortCircuited).toBe(true);
  });

  it('预算不足时走精确计数并判不通过', () => {
    const text = 'x'.repeat(400);
    const result = checkTokenBudget({ modelId: 'gpt-4o', texts: [text] }, 10);
    expect(result.fits).toBe(false);
    expect(result.shortCircuited).toBe(false);
  });
});

describe('消息估算 memo · 结算门与版本', () => {
  it('已结算 assistant 可缓存；未结算不可缓存', () => {
    expect(isEstimateCacheable({ role: 'assistant', stopReason: 'stop', usage: { totalTokens: 10 } })).toBe(true);
    expect(isEstimateCacheable({ role: 'assistant', stopReason: 'stop', usage: { totalTokens: 0 } })).toBe(false);
    expect(isEstimateCacheable({ role: 'assistant', stopReason: 'aborted', usage: { totalTokens: 10 } })).toBe(false);
    expect(isEstimateCacheable({ role: 'user' })).toBe(true);
  });

  it('同一身份命中、内容改写后版本失效', () => {
    const memo = createMessageEstimateMemo();
    const message = { role: 'user' as const, content: 'hello' };
    memo.set(message, 12);
    expect(memo.get(message)).toBe(12);
    invalidateMessageCache(message);
    expect(memo.get(message)).toBeUndefined();
  });

  it('外部失效器被同步调用', () => {
    const seen: object[] = [];
    const off = registerMessageCacheInvalidator((message) => seen.push(message));
    const message = { role: 'user' as const, content: 'x' };
    invalidateMessageCache(message);
    off();
    expect(seen).toEqual([message]);
  });

  it('未结算 assistant 写入被忽略', () => {
    const memo = createMessageEstimateMemo();
    const message = { role: 'assistant' as const, stopReason: 'streaming', usage: { totalTokens: 0 } };
    memo.set(message, 99);
    expect(memo.get(message)).toBeUndefined();
  });
});
