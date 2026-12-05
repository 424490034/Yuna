// info 记忆精选一次性调用缓存策略单测：支持 provider 关闭写缓存、不支持 provider 原样透传
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { generateText } from 'ai';

import { createLanguageModel } from '../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { appendMemoryNotes } from './memdir';
import {
  findRelevantMemoriesInDir,
  relevantMemoryFailureGate,
  relevantMemoryNoticeGate,
} from './findRelevantMemories';

jest.mock('ai', () => ({ generateText: jest.fn() }));
jest.mock('../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({ mockModel: true })),
}));

/** 构造测试用运行时配置 */
function buildConfig(
  overrides: Partial<AIAssistantRuntimeConfig> = {},
): AIAssistantRuntimeConfig {
  return {
    providerKey: 'test-provider',
    accountId: 'test-account',
    modelId: 'test-model',
    modelRef: 'test-provider/test-model',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'test-key',
    apiProtocol: 'openai-completions',
    vendorId: 'custom',
    ...overrides,
  };
}

describe('findRelevantMemories 一次性调用缓存策略', () => {
  let root: string;
  const createMock = createLanguageModel as jest.MockedFunction<typeof createLanguageModel>;
  const generateMock = generateText as unknown as jest.Mock;

  beforeEach(async () => {
    root = path.join(process.cwd(), '.tmp-recall-cache-test', randomUUID());
    await fs.mkdir(root, { recursive: true });
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '项目使用 pnpm 构建',
        type: 'project',
        content: '使用 pnpm run build 构建。',
      },
    ]);
    createMock.mockClear();
    generateMock.mockReset();
    generateMock.mockResolvedValue({ text: '{"files":["构建命令.md"]}' });
    relevantMemoryFailureGate.reset();
    relevantMemoryNoticeGate.reset();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    relevantMemoryFailureGate.reset();
    relevantMemoryNoticeGate.reset();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('支持的 provider 记忆精选调用带 none，且结果解析不变', async () => {
    const config = buildConfig({
      vendorId: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      apiProtocol: 'anthropic-messages',
    });

    const entries = await findRelevantMemoriesInDir({
      workspaceRoot: root,
      query: 'pnpm 构建命令是什么',
      config,
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock.mock.calls[0]?.[0].cacheRetention).toBe('none');
    // info 结果解析与召回组装不变：仍能读到精选条目正文
    expect(entries.some((entry) => entry.content.includes('pnpm run build'))).toBe(true);
  });

  it('不支持的 provider 安全回退：不带 none，且结果解析不变', async () => {
    const config = buildConfig({
      vendorId: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiProtocol: 'openai-completions',
    });

    const entries = await findRelevantMemoriesInDir({
      workspaceRoot: root,
      query: 'pnpm 构建命令是什么',
      config,
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock.mock.calls[0]?.[0].cacheRetention).toBeUndefined();
    expect(entries.some((entry) => entry.content.includes('pnpm run build'))).toBe(true);
  });
});
