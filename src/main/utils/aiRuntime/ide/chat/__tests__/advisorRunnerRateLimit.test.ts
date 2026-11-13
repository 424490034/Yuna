/**
 * advisorRunner 限流等待测试（Z7）：带 Retry-After 的 429 等待后重试成功；
 * 超等待上限的真实长配额窗口降级进隔离舱；预算耗尽/无权威时间直接丢弃不隔离。
 */
import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../../core/types';
import {
  isAdvisorQuarantined,
  isAdvisorRateLimitError,
  parseAdvisorRetryAfterMs,
  planAdvisorRateLimitWait,
} from '../advisorQuarantineCore';
import { resetAdvisorRuntimeGuards, runAdvisorReview } from '../advisorRunner';

jest.mock('ai', () => ({
  generateText: jest.fn(),
  stepCountIs: jest.fn(() => 1),
}));

jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

// info 测试运行时缺少超时/组合信号，用真实定时器回退补全
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}
if (typeof AbortSignal.any !== 'function') {
  AbortSignal.any = (signals: AbortSignal[]): AbortSignal => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort();
        break;
      }
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    return controller.signal;
  };
}

/** 构造携带限流信息的错误对象 */
const rateLimitError = (retryAfterMs?: number): Error => {
  const error = new Error('rate limited');
  return Object.assign(error, { statusCode: 429, ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) });
};

/** 基础审阅选项（限流参数调小加速测试；关闭普通失败退避以隔离限流语义） */
const baseOptions = {
  modelConfig: {} as AIAssistantRuntimeConfig,
  systemPrompt: 'system',
  transcript: 'user: 任务',
  rateLimitBaseDelayMs: 1,
  rateLimitMaxDelayMs: 50,
  rateLimitMaxRetries: 2,
  failureMaxRetries: 0,
};

describe('planAdvisorRateLimitWait（纯决策）', () => {
  it('带时间且窗口内 → 等待', () => {
    const plan = planAdvisorRateLimitWait({ retryAfterMs: 200, attempt: 0, maxRetries: 2, maxDelayMs: 1000, baseDelayMs: 100 });
    expect(plan).toEqual({ action: 'wait', waitMs: 200 });
  });

  it('退避高于 Retry-After 时取退避', () => {
    const plan = planAdvisorRateLimitWait({ retryAfterMs: 10, attempt: 1, maxRetries: 2, maxDelayMs: 1000, baseDelayMs: 100 });
    expect(plan).toEqual({ action: 'wait', waitMs: 200 });
  });

  it('无权威时间 → 降级', () => {
    const plan = planAdvisorRateLimitWait({ attempt: 0, maxRetries: 2, maxDelayMs: 1000, baseDelayMs: 100 });
    expect(plan).toEqual({ action: 'degrade', reason: 'no-hint' });
  });

  it('重试预算耗尽 → 降级', () => {
    const plan = planAdvisorRateLimitWait({ retryAfterMs: 100, attempt: 2, maxRetries: 2, maxDelayMs: 1000, baseDelayMs: 100 });
    expect(plan).toEqual({ action: 'degrade', reason: 'exhausted' });
  });

  it('超等待上限 → 真实长配额窗口降级', () => {
    const plan = planAdvisorRateLimitWait({ retryAfterMs: 5000, attempt: 0, maxRetries: 2, maxDelayMs: 1000, baseDelayMs: 100 });
    expect(plan).toEqual({ action: 'degrade', reason: 'long-window' });
  });
});

describe('parseAdvisorRetryAfterMs', () => {
  it('读取 retryAfterMs 字段', () => {
    expect(parseAdvisorRetryAfterMs({ retryAfterMs: 1500 })).toBe(1500);
  });

  it('读取 retry-after 响应头（秒 → 毫秒）', () => {
    expect(parseAdvisorRetryAfterMs({ responseHeaders: { 'retry-after': '2' } })).toBe(2000);
  });

  it('无权威时间返回 undefined', () => {
    expect(parseAdvisorRetryAfterMs(new Error('boom'))).toBeUndefined();
  });
});

describe('isAdvisorRateLimitError', () => {
  it('429 状态码命中', () => {
    expect(isAdvisorRateLimitError({ statusCode: 429 })).toBe(true);
  });

  it('限流特征消息命中', () => {
    expect(isAdvisorRateLimitError(new Error('Rate limit exceeded'))).toBe(true);
  });

  it('普通错误不命中', () => {
    expect(isAdvisorRateLimitError(new Error('network down'))).toBe(false);
  });
});

describe('runAdvisorReview 限流等待行为', () => {
  beforeEach(() => {
    (generateText as jest.Mock).mockReset();
    resetAdvisorRuntimeGuards('rl-1');
  });

  it('带时间 429 等待后重试成功', async () => {
    (generateText as jest.Mock)
      .mockRejectedValueOnce(rateLimitError(5))
      .mockResolvedValueOnce({ text: 'nit: 通过' });
    const notes = await runAdvisorReview({ ...baseOptions, threadId: 'rl-1' });
    expect(generateText).toHaveBeenCalledTimes(2);
    expect(notes).toEqual([{ severity: 'nit', text: '通过' }]);
    expect(isAdvisorQuarantined('rl-1')).toBe(false);
  });

  it('超 maxDelay 的真实长配额窗口降级进隔离舱', async () => {
    (generateText as jest.Mock).mockRejectedValue(rateLimitError(60_000));
    const notes = await runAdvisorReview({ ...baseOptions, threadId: 'rl-1' });
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(notes).toEqual([]);
    expect(isAdvisorQuarantined('rl-1')).toBe(true);
  });

  it('重试预算耗尽直接丢弃且不进隔离舱', async () => {
    (generateText as jest.Mock).mockRejectedValue(rateLimitError());
    const notes = await runAdvisorReview({ ...baseOptions, threadId: 'rl-1', rateLimitMaxRetries: 0 });
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(notes).toEqual([]);
    expect(isAdvisorQuarantined('rl-1')).toBe(false);
  });

  it('普通失败退避预算为 0 时单次调用即返回', async () => {
    (generateText as jest.Mock).mockRejectedValue(new Error('network down'));
    const notes = await runAdvisorReview({ ...baseOptions, threadId: 'rl-1' });
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(notes).toEqual([]);
    expect(isAdvisorQuarantined('rl-1')).toBe(false);
  });
});
