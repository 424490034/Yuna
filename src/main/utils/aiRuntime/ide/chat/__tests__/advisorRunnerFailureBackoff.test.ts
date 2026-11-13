/**
 * advisorRunner 失败退避测试：非限流可重试错误按连续失败退避后重试；
 * 重试预算耗尽或不可重试错误登记失败后丢弃，均不抛出。
 */
import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../../core/types';
import { isAdvisorQuarantined } from '../advisorQuarantineCore';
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

/** 基础审阅选项（退避参数调小加速测试） */
const baseOptions = {
  modelConfig: {} as AIAssistantRuntimeConfig,
  systemPrompt: 'system',
  transcript: 'user: 任务',
  failureBackoffBaseDelayMs: 1,
  failureBackoffMaxDelayMs: 50,
  failureMaxRetries: 2,
};

describe('runAdvisorReview 失败退避', () => {
  beforeEach(() => {
    (generateText as jest.Mock).mockReset();
    resetAdvisorRuntimeGuards('fb-1');
    resetAdvisorRuntimeGuards('fb-2');
    resetAdvisorRuntimeGuards('fb-3');
  });

  it('非限流可重试错误按退避重试，成功后返回旁注', async () => {
    (generateText as jest.Mock)
      .mockRejectedValueOnce(Object.assign(new Error('socket hang up'), { statusCode: 503 }))
      .mockResolvedValueOnce({ text: 'concern: 需要补充测试' });
    const notes = await runAdvisorReview({ ...baseOptions, threadId: 'fb-1' });
    expect(generateText).toHaveBeenCalledTimes(2);
    expect(notes).toEqual([{ severity: 'concern', text: '需要补充测试' }]);
    expect(isAdvisorQuarantined('fb-1')).toBe(false);
  });

  it('非限流错误重试预算耗尽后丢弃并登记失败', async () => {
    (generateText as jest.Mock).mockRejectedValue(new Error('network down'));
    const notes = await runAdvisorReview({ ...baseOptions, threadId: 'fb-2', failureMaxRetries: 1 });
    expect(generateText).toHaveBeenCalledTimes(2);
    expect(notes).toEqual([]);
    expect(isAdvisorQuarantined('fb-2')).toBe(false);
  });

  it('不可重试错误单次调用即丢弃', async () => {
    (generateText as jest.Mock).mockRejectedValue(
      Object.assign(new Error('unauthorized'), { statusCode: 401 }),
    );
    const notes = await runAdvisorReview({ ...baseOptions, threadId: 'fb-3' });
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(notes).toEqual([]);
    expect(isAdvisorQuarantined('fb-3')).toBe(false);
  });
});
