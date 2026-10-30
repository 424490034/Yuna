/**
 * @jest-environment node
 */
// info 意外停判定一次性重试接线测试：瞬态失败重试一次，非瞬态失败直抛
import { generateText } from 'ai';

import { runUnexpectedStopJudge } from '../continuationJudgeRunner';
import type { AIAssistantRuntimeConfig } from '../../../core/types';

jest.mock('ai', () => ({
  generateText: jest.fn(),
}));

jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

const generateTextMock = generateText as jest.MockedFunction<typeof generateText>;

describe('runUnexpectedStopJudge 一次性重试', () => {
  beforeEach(() => {
    generateTextMock.mockReset();
  });

  it('瞬态失败重试一次并返回判定结果', async () => {
    generateTextMock
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce({ text: 'YES' } as Awaited<ReturnType<typeof generateText>>);

    const verdict = await runUnexpectedStopJudge({
      modelConfig: {} as AIAssistantRuntimeConfig,
      message: '我需要继续执行',
      useCache: false,
    });

    expect(verdict).toBe(true);
    expect(generateTextMock).toHaveBeenCalledTimes(2);
  });

  it('非瞬态失败不重试并 fail-open', async () => {
    generateTextMock.mockRejectedValueOnce(new Error('invalid api key'));

    const verdict = await runUnexpectedStopJudge({
      modelConfig: {} as AIAssistantRuntimeConfig,
      message: '另一段文本',
      useCache: false,
    });

    expect(verdict).toBeUndefined();
    expect(generateTextMock).toHaveBeenCalledTimes(1);
  });
});

describe('runUnexpectedStopJudge 统一缓存', () => {
  beforeEach(() => {
    generateTextMock.mockReset();
  });

  it('同文本第二次判定命中统一缓存不再调模型', async () => {
    generateTextMock.mockResolvedValue({ text: 'NO' } as Awaited<ReturnType<typeof generateText>>);

    const message = '统一缓存命中验证文本';
    const first = await runUnexpectedStopJudge({ modelConfig: {} as AIAssistantRuntimeConfig, message });
    const second = await runUnexpectedStopJudge({ modelConfig: {} as AIAssistantRuntimeConfig, message });

    expect(first).toBe(false);
    expect(second).toBe(false);
    expect(generateTextMock).toHaveBeenCalledTimes(1);
  });
});
