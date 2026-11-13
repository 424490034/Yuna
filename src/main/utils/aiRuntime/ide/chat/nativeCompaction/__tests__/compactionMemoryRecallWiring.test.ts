/**
 * 压缩前记忆召回接线回归：缓存未命中才召回、命中直接复用摘要。
 * 重依赖链切断沿用 compactionReuseWiring.test.ts 的 mock 约定。
 */
jest.mock('../../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}) },
}));
jest.mock('../../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
// info 摘要 LLM 调用必须被拦截：接线测试不得发起真实网络请求
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(async () => ({ text: '测试摘要内容' })),
}));
// info 记忆召回加载器可注入：观察缓存命中前后是否触发召回
jest.mock('../../../memory/memoryTurnCore', () => ({
  ...jest.requireActual('../../../memory/memoryTurnCore'),
  createPreCompactionMemoryLoader: jest.fn(),
}));

import { compactHistoryForModelSend, type IdeChatHistoryItem } from '../../ideChatService';
import { createPreCompactionMemoryLoader } from '../../../memory/memoryTurnCore';
import type { AIAssistantRuntimeConfig } from '../../../../core/types';

/** 压缩模型配置（官方端点 + 名录内模型，走 Anthropic Messages 原生压缩线路） */
const compactionConfig = {
  providerKey: 'test',
  accountId: 'test',
  vendorId: 'anthropic',
  modelId: 'claude-opus-4-6',
  modelRef: 'anthropic/claude-opus-4-6',
  apiProtocol: 'anthropic-messages',
  baseUrl: 'https://api.anthropic.com',
  apiKey: 'test-key',
} as unknown as AIAssistantRuntimeConfig;

/** 注入的召回加载器工厂 */
const mockCreateMemoryLoader = jest.mocked(createPreCompactionMemoryLoader);

/** 构造纯文本历史（超过保留窗口，force 触发压缩直达原生线路） */
function plainHistory(marker: string): IdeChatHistoryItem[] {
  return Array.from({ length: 12 }, (_, index) => ({
    role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
    content: `${index % 2 === 0 ? '问题' : '回答'} ${marker}-${index}`,
  }));
}

/** 构造压缩成功响应（compaction 块 + 签名 + 用量） */
function compactionResponseText(summary: string, signature: string): string {
  return JSON.stringify({
    content: [{ type: 'compaction', content: summary, signature }],
    usage: { input_tokens: 100, output_tokens: 20 },
  });
}

/** 模拟全局 fetch 返回压缩成功响应 */
function mockFetchSuccess(summary: string, signature: string): jest.Mock {
  const fetchMock = jest.fn(async () => ({
    status: 200,
    ok: true,
    text: async () => compactionResponseText(summary, signature),
  }));
  global.fetch = fetchMock as unknown as typeof globalThis.fetch;
  return fetchMock;
}

/** 执行一次强制原生压缩 */
function runCompaction(marker: string) {
  return compactHistoryForModelSend(
    plainHistory(marker),
    compactionConfig,
    200_000,
    undefined,
    undefined,
    8_000,
    true,
    true,
    { tools: [] },
  );
}

describe('压缩前记忆召回接线（compactHistoryForModelSend）', () => {
  beforeEach(() => {
    process.env.YUAN_NATIVE_COMPACTION = '1';
    mockCreateMemoryLoader.mockReset();
    mockCreateMemoryLoader.mockImplementation(() => async () => undefined);
  });

  afterEach(() => {
    delete process.env.YUAN_NATIVE_COMPACTION;
    jest.restoreAllMocks();
  });

  it('缓存未命中时召回一次并注入原生压缩指令', async () => {
    const fetchMock = mockFetchSuccess('记忆摘要', 'sig-memory');
    const load = jest.fn(async () => '记忆上下文-甲');
    mockCreateMemoryLoader.mockReturnValue(load);

    const result = await runCompaction('t-mem-miss');

    expect(result.line).toBe('native');
    expect(load).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as { body?: string };
    const body = JSON.parse(init.body ?? '{}') as {
      compaction?: { instructions?: string };
    };
    expect(body.compaction?.instructions).toContain('[记忆上下文]');
    expect(body.compaction?.instructions).toContain('记忆上下文-甲');
  });

  it('缓存命中直接复用摘要，不再发起记忆召回', async () => {
    const loaders: jest.Mock[] = [];
    mockCreateMemoryLoader.mockImplementation(() => {
      const load = jest.fn(async () => '记忆上下文-乙');
      loaders.push(load);
      return load;
    });

    mockFetchSuccess('缓存摘要', 'sig-cache');
    const first = await runCompaction('t-mem-cache');
    expect(first.line).toBe('native');
    expect(loaders).toHaveLength(1);
    expect(loaders[0]).toHaveBeenCalledTimes(1);

    const fetchMock = mockFetchSuccess('不应被请求', 'sig-x');
    const second = await runCompaction('t-mem-cache');

    expect(second.line).toBe('native');
    expect(second.lastSummary).toBe('缓存摘要');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loaders).toHaveLength(2);
    expect(loaders[1]).not.toHaveBeenCalled();
  });
});
