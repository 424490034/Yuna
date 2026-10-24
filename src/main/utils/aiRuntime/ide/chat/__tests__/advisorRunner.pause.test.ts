/**
 * advisorRunner 暂停门控测试：全局暂停期间不发起模型调用，恢复后继续。
 */
import { generateText } from 'ai';

import { runAdvisorReview } from '../advisorRunner';
import { getAgentPauseGate } from '../../../core/pause/pauseBoundary';
import type { AIAssistantRuntimeConfig } from '../../../core/types';

jest.mock('ai', () => ({
  generateText: jest.fn(async () => ({ text: '' })),
  stepCountIs: jest.fn(() => 1),
}));

jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

/** 等待一个宏任务，确认未发生模型调用 */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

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

describe('runAdvisorReview 暂停门控', () => {
  afterEach(() => {
    getAgentPauseGate().resume();
  });

  it('暂停期间驻留，恢复后才调用模型', async () => {
    const gate = getAgentPauseGate();
    gate.pause();
    const pending = runAdvisorReview({
      modelConfig: {} as AIAssistantRuntimeConfig,
      systemPrompt: 'system',
      transcript: 'transcript',
      threadId: 'thread-1',
    });

    await flush();
    expect(generateText).not.toHaveBeenCalled();

    gate.resume();
    await expect(pending).resolves.toEqual([]);
    expect(generateText).toHaveBeenCalledTimes(1);
  });
});
