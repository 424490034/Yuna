/**
 * @jest-environment node
 */
// info 网关系统轮次上下文压缩单测：裁剪、摘要压缩、降级与窗口回退
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 核心运行时 mock 句柄（仅窗口解析）
const mockResolveRuntimeConfig = jest.fn();

jest.mock('../../core/AiRuntimeCore', () => ({
  getAiRuntimeCore: () => ({ resolveRuntimeConfig: mockResolveRuntimeConfig }),
}));

// info 压缩工具 mock 句柄
const mockDecideCompression = jest.fn();
const mockTrimMessagesByTokens = jest.fn();
const mockCompactMessages = jest.fn();
const mockApplyCompaction = jest.fn();

jest.mock('../../core/contextCompressor', () => ({
  decideCompression: (...args: unknown[]) => mockDecideCompression(...args),
  trimMessagesByTokens: (...args: unknown[]) => mockTrimMessagesByTokens(...args),
  compactMessages: (...args: unknown[]) => mockCompactMessages(...args),
  applyCompaction: (...args: unknown[]) => mockApplyCompaction(...args),
  estimateTokenCounter: {
    countTokens: () => 0,
    countMessages: () => 0,
    countMessage: () => 0,
  },
  alignTrimStartToUserBoundary: (messages: unknown[]) => messages,
}));

// info 摘要模型创建 mock 句柄
const mockCreateLanguageModel = jest.fn();

jest.mock('../../core/modelFactory', () => ({
  createLanguageModel: (...args: unknown[]) => mockCreateLanguageModel(...args),
}));

import type { ModelMessage } from 'ai';
import type { AiRuntimeCore } from '../../core/AiRuntimeCore';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { compressSystemContext } from '../systemContextCompression';

// info 测试用运行时配置
const runtimeConfig: AIAssistantRuntimeConfig = {
  providerKey: 'provider-a',
  accountId: 'acc-1',
  modelId: 'm1',
  modelRef: 'provider-a/m1',
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key',
  apiProtocol: 'openai-completions',
  vendorId: 'openai',
  capabilities: { contextWindow: 128_000, supportsTools: true, supportsReasoning: false, supportsVision: false },
};

// info 无需裁剪的压缩决策
const noTrimDecision = {
  shouldCompact: false,
  shouldTrim: false,
  trimTargetTokens: 1000,
  currentTokens: 10,
  adaptiveRatio: 0.75,
  contextWindow: 128_000,
};

// info 测试用历史消息
const contextMessages: ModelMessage[] = [
  { role: 'user', content: 'first' },
  { role: 'assistant', content: 'second' },
  { role: 'user', content: 'third' },
  { role: 'assistant', content: 'fourth' },
];

// info 构造仅含窗口解析的核心桩
function createCoreStub(): AiRuntimeCore {
  return {
    resolveRuntimeConfig: mockResolveRuntimeConfig,
  } as unknown as AiRuntimeCore;
}

// info 执行压缩的简写
function compress(
  messages: ModelMessage[] | undefined,
  config: AIAssistantRuntimeConfig | undefined = runtimeConfig,
) {
  return compressSystemContext({
    core: createCoreStub(),
    contextMessages: messages,
    systemPrompt: 'base',
    userMessageText: 'hi',
    runtimeConfig: config,
  });
}

describe('compressSystemContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDecideCompression.mockReturnValue(noTrimDecision);
  });

  // info 空历史原样返回（含 undefined）
  it('无历史消息时原样返回', async () => {
    // info 空数组
    expect(await compress([])).toEqual([]);
    // info 未提供历史
    expect(await compress(undefined)).toBeUndefined();
    expect(mockDecideCompression).not.toHaveBeenCalled();
  });

  // info 未达阈值时保持原消息
  it('无需裁剪时原样返回历史', async () => {
    // info 执行压缩
    const result = await compress(contextMessages);

    expect(result).toBe(contextMessages);
    expect(mockTrimMessagesByTokens).not.toHaveBeenCalled();
    expect(mockDecideCompression).toHaveBeenCalledWith(
      contextMessages,
      'base',
      'hi',
      { contextWindow: 128_000, minKeepPairs: 3 },
    );
  });

  // info 裁剪路径：返回 token 裁剪后的消息
  it('裁剪路径返回裁剪后的消息', async () => {
    // info 裁剪决策与结果
    mockDecideCompression.mockReturnValue({
      ...noTrimDecision,
      shouldTrim: true,
      trimTargetTokens: 50,
    });
    // info 裁剪后的消息
    const trimmed: ModelMessage[] = [{ role: 'user', content: 'kept' }];
    mockTrimMessagesByTokens.mockReturnValue({
      messages: trimmed,
      trimmedCount: 3,
      estimatedTokens: 20,
    });

    // info 执行压缩
    const result = await compress(contextMessages);

    expect(result).toBe(trimmed);
    expect(mockTrimMessagesByTokens).toHaveBeenCalledWith(contextMessages, 50, 3);
  });

  // info 摘要压缩路径：替换旧消息并在压缩后重新评估
  it('摘要压缩路径替换旧消息', async () => {
    // info 摘要消息
    const summaryMessage: ModelMessage = { role: 'system', content: '[对话摘要]' };
    // info 首次决策触发压缩，二次决策无需裁剪
    mockDecideCompression
      .mockReturnValueOnce({
        ...noTrimDecision,
        shouldCompact: true,
        compactRange: { startIndex: 0, endIndex: 1 },
      })
      .mockReturnValueOnce(noTrimDecision);
    mockCreateLanguageModel.mockReturnValue('summary-model');
    mockCompactMessages.mockResolvedValue(summaryMessage);
    // info 压缩替换结果
    const compacted: ModelMessage[] = [summaryMessage, contextMessages[2], contextMessages[3]];
    mockApplyCompaction.mockReturnValue(compacted);

    // info 执行压缩
    const result = await compress(contextMessages);

    expect(mockCreateLanguageModel).toHaveBeenCalledWith(runtimeConfig);
    expect(mockCompactMessages).toHaveBeenCalledWith(
      contextMessages,
      { startIndex: 0, endIndex: 1 },
      'summary-model',
    );
    expect(mockApplyCompaction).toHaveBeenCalledWith(
      contextMessages,
      { startIndex: 0, endIndex: 1 },
      summaryMessage,
    );
    expect(result).toBe(compacted);
  });

  // info 摘要失败时降级为裁剪，保证请求继续
  it('摘要失败时降级为裁剪', async () => {
    // info 首次决策触发压缩且要求裁剪
    mockDecideCompression.mockReturnValue({
      ...noTrimDecision,
      shouldCompact: true,
      compactRange: { startIndex: 0, endIndex: 0 },
      shouldTrim: true,
      trimTargetTokens: 50,
    });
    mockCreateLanguageModel.mockImplementation(() => {
      throw new Error('model unavailable');
    });
    // info 裁剪结果
    const trimmed: ModelMessage[] = [{ role: 'user', content: 'trimmed' }];
    mockTrimMessagesByTokens.mockReturnValue({
      messages: trimmed,
      trimmedCount: 3,
      estimatedTokens: 20,
    });

    // info 执行压缩
    const result = await compress(contextMessages);

    expect(mockApplyCompaction).not.toHaveBeenCalled();
    expect(result).toBe(trimmed);
  });

  // info 请求级配置缺少窗口时回退核心运行时配置
  it('缺少请求级窗口时回退核心配置', async () => {
    // info 核心配置
    mockResolveRuntimeConfig.mockResolvedValue({
      ...runtimeConfig,
      capabilities: { ...runtimeConfig.capabilities, contextWindow: 64_000 },
    });
    // info 无窗口的请求级配置
    const configWithoutWindow = { ...runtimeConfig, capabilities: undefined };

    // info 执行压缩
    await compress(contextMessages, configWithoutWindow);

    expect(mockResolveRuntimeConfig).toHaveBeenCalled();
    expect(mockDecideCompression).toHaveBeenCalledWith(
      contextMessages,
      'base',
      'hi',
      { contextWindow: 64_000, minKeepPairs: 3 },
    );
  });
});
