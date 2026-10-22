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
import {
  MIN_PRUNE_TOKENS,
  canRewriteWarmPrefix,
  isPruneWorthwhile,
  resolvePruneConfig,
  rewriteablePositions,
  shouldFlushIdle,
} from '../contextEntries/pruneConfigCore';
import {
  PRUNED_TOOL_RESULT_PLACEHOLDER,
  renderBranchSummaryContext,
  renderCompactionSummaryContext,
  renderHandoffSummaryContext,
  rewritePrunedToolContent,
} from '../contextEntries/summaryContextCore';
import { fromOmpEntry, toOmpEntry } from '../contextEntries/ompEntries';
import { migrateContextEntries } from '../contextEntries/migration';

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

describe('裁剪配置 · omp 常数', () => {
  it('最小收益阈值与通知常量一致', () => {
    expect(MIN_PRUNE_TOKENS).toBe(50);
    expect(isPruneWorthwhile(49)).toBe(false);
    expect(isPruneWorthwhile(50)).toBe(true);
  });

  it('热前缀只在硬超窗或缓存已冷时允许改写', () => {
    expect(canRewriteWarmPrefix({ hardOverflow: false, cacheCold: false })).toBe(false);
    expect(canRewriteWarmPrefix({ hardOverflow: true, cacheCold: false })).toBe(true);
    expect(canRewriteWarmPrefix({ hardOverflow: false, cacheCold: true })).toBe(true);
  });

  it('回看预留与空闲刷新阈值', () => {
    expect(rewriteablePositions(20, 20)).toBe(0);
    expect(rewriteablePositions(20, 0)).toBe(14);
    expect(shouldFlushIdle({ now: 2_000_000, lastActiveAt: 0 })).toBe(true);
    expect(resolvePruneConfig().suffixTokenLimit).toBe(8000);
  });
});

describe('摘要模板 · omp 口径', () => {
  it('三类摘要使用不同包装', () => {
    const compaction = renderCompactionSummaryContext('摘要');
    const branch = renderBranchSummaryContext('摘要');
    const handoff = renderHandoffSummaryContext('摘要');
    expect(compaction).toContain('compaction-summary');
    expect(branch).toContain('branch-summary');
    expect(handoff).toContain('handoff-summary');
    expect(new Set([compaction, branch, handoff]).size).toBe(3);
  });

  it('裁剪后的工具结果合并文本块并保留非文本块', () => {
    const blocks = [
      { type: 'text', text: 'a' },
      { type: 'image' },
      { type: 'text', text: 'b' },
    ];
    const rewritten = rewritePrunedToolContent(blocks, true);
    expect(rewritten).toHaveLength(2);
    expect(rewritten[0]).toEqual({ type: 'text', text: 'ab' });
    expect(rewritten[1]).toEqual({ type: 'image' });
  });

  it('空文本裁剪后使用占位', () => {
    const rewritten = rewritePrunedToolContent([{ type: 'image' }], true);
    expect(rewritten[0]).toEqual({ type: 'text', text: PRUNED_TOOL_RESULT_PLACEHOLDER });
  });

  it('未裁剪时原样返回副本', () => {
    const blocks = [{ type: 'text', text: 'a' }];
    const rewritten = rewritePrunedToolContent(blocks, false);
    expect(rewritten).toEqual(blocks);
    expect(rewritten).not.toBe(blocks);
  });
});

describe('条目映射 · omp 形状', () => {
  it('本仓条目转 omp 形状（type + ISO 时间戳 + 结构化消息）', () => {
    const [entry] = migrateContextEntries([
      { id: 'e1', timestamp: 1700000000000, kind: 'message', role: 'user', content: '你好' },
    ]);
    const omp = toOmpEntry(entry);
    expect(omp.type).toBe('message');
    expect(typeof omp.timestamp).toBe('string');
    if (omp.type === 'message') {
      expect(omp.message).toEqual({ role: 'user', content: '你好' });
    }
  });

  it('omp 形状回转本仓条目', () => {
    const entry = fromOmpEntry({
      type: 'message',
      id: 'e2',
      parentId: null,
      timestamp: '2025-01-01T00:00:00.000Z',
      message: { role: 'assistant', content: '回答' },
    });
    expect(entry).toMatchObject({ id: 'e2', kind: 'message', role: 'assistant', content: '回答' });
  });

  it('参考实现独有条目转为自定义条目（保留载荷）', () => {
    const entry = fromOmpEntry({
      type: 'session_init',
      id: 'e3',
      parentId: null,
      timestamp: '2025-01-01T00:00:00.000Z',
      task: '初始任务',
    });
    expect(entry?.kind).toBe('custom');
  });

  it('缺少 id 的条目被拒绝', () => {
    expect(fromOmpEntry({ type: 'message', timestamp: 'x' })).toBeNull();
  });
});
