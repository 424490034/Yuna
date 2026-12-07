/**
 * speechRewriteRunner 单测：配置解析器注入、失败回退、输出清理。
 */
import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../../core/types';
import {
  registerSpeechRewriteConfigResolver,
  rewriteSpeechForReadAloud,
} from '../speechRewriteRunner';

jest.mock('ai', () => ({
  generateText: jest.fn(async () => ({ text: '' })),
}));

jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

jest.mock('../../../core/oneshotCacheRetentionCore', () => ({
  buildOneshotModelConfig: jest.fn((config: unknown) => config),
}));

/** 测试用模型配置替身 */
const fakeConfig = { modelId: 'fake-model', providerKey: 'fake' } as unknown as AIAssistantRuntimeConfig;

describe('rewriteSpeechForReadAloud', () => {
  afterEach(() => {
    registerSpeechRewriteConfigResolver(null);
    (generateText as jest.Mock).mockReset();
    (generateText as jest.Mock).mockResolvedValue({ text: '' });
  });

  it('未注册解析器时返回 null 且不调用模型', async () => {
    const result = await rewriteSpeechForReadAloud({ text: '你好' });
    expect(result).toBeNull();
    expect(generateText).not.toHaveBeenCalled();
  });

  it('解析器返回 null 时返回 null', async () => {
    registerSpeechRewriteConfigResolver(() => null);
    const result = await rewriteSpeechForReadAloud({ text: '你好' });
    expect(result).toBeNull();
    expect(generateText).not.toHaveBeenCalled();
  });

  it('空文本直接返回 null', async () => {
    registerSpeechRewriteConfigResolver(() => fakeConfig);
    const result = await rewriteSpeechForReadAloud({ text: '   ' });
    expect(result).toBeNull();
    expect(generateText).not.toHaveBeenCalled();
  });

  it('模型输出经清理后返回口语正文', async () => {
    registerSpeechRewriteConfigResolver(() => fakeConfig);
    (generateText as jest.Mock).mockResolvedValueOnce({ text: '```\n口头版：我们先把重试补上\n```' });
    const result = await rewriteSpeechForReadAloud({ text: '我们先补一个重试' });
    expect(result).toBe('我们先把重试补上');
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it('模型调用抛错时静默返回 null', async () => {
    registerSpeechRewriteConfigResolver(() => fakeConfig);
    (generateText as jest.Mock).mockRejectedValueOnce(new Error('network'));
    const result = await rewriteSpeechForReadAloud({ text: '你好' });
    expect(result).toBeNull();
  });
});
