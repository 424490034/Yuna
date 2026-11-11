/**
 * 压缩复用快照接线回归（A2.2）
 *
 * 覆盖真实链路：preserve 落库写入（压缩成功）、重启恢复复用（快照消费）、
 * 中止快照落库（CompactionAbortError 抛出前）、门禁漂移失效清理。
 * 重依赖链切断沿用 budgetTrimPersist.test.ts 的 mock 约定。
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

import { compactHistoryForModelSend, type IdeChatHistoryItem } from '../../ideChatService';
import { CompactionAbortError } from '../../compactionAbortCore';
import type { AIAssistantRuntimeConfig } from '../../../../core/types';
import type { CompactionReusePatch, ThreadCompactionReuseState } from '../compactionReusePersistCore';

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

/** 收集快照回写补丁的 emit 通道 */
function collectEmit(): { patches: CompactionReusePatch[]; emit: (patch: CompactionReusePatch) => void } {
  const patches: CompactionReusePatch[] = [];
  return { patches, emit: (patch) => patches.push(patch) };
}

describe('压缩复用快照接线（compactHistoryForModelSend）', () => {
  beforeEach(() => {
    process.env.YUAN_NATIVE_COMPACTION = '1';
  });

  afterEach(() => {
    delete process.env.YUAN_NATIVE_COMPACTION;
    jest.restoreAllMocks();
  });

  it('压缩成功回写 preserve（落库写入出现在真实压缩成功链路）', async () => {
    const fetchMock = mockFetchSuccess('成功摘要', 'sig-abc');
    const { patches, emit } = collectEmit();
    const result = await compactHistoryForModelSend(
      plainHistory('t1'),
      compactionConfig,
      200_000,
      undefined,
      undefined,
      8_000,
      true,
      true,
      { tools: [], reuse: { emit } },
    );
    expect(result.line).toBe('native');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(patches).toHaveLength(1);
    const preserve = patches[0].preserve;
    expect(preserve).toBeDefined();
    expect(preserve?.summary).toBe('成功摘要');
    expect(preserve?.signature).toBe('sig-abc');
    expect(preserve?.modelId).toBe('claude-opus-4-6');
    expect(preserve?.cacheKey).toHaveLength(64);
    expect(preserve?.toolsRevision).toHaveLength(16);
    // info preserve 与中止快照消费同补丁：有中止快照残留时随成功一并清理
    expect(patches[0].clearAbort).toBeUndefined();
  });

  it('focus 透传原生压缩完整 instructions（不替换基础摘要指令）', async () => {
    const fetchMock = mockFetchSuccess('聚焦摘要', 'sig-focus');
    const result = await compactHistoryForModelSend(
      plainHistory('t-focus'),
      compactionConfig,
      200_000,
      undefined,
      undefined,
      8_000,
      true,
      true,
      { tools: [] },
      undefined,
      undefined,
      undefined,
      ['remote'],
      '保留接口设计',
    );
    expect(result.line).toBe('native');
    const init = fetchMock.mock.calls[0]?.[1] as { body?: string };
    const body = JSON.parse(init.body ?? '{}') as {
      compaction?: { instructions?: string };
    };
    expect(body.compaction?.instructions).toContain('你是对话历史摘要器');
    expect(body.compaction?.instructions).toContain('Additional focus: 保留接口设计');
  });

  it('重启恢复：持久化 preserve 命中后零网络复用（快照消费链路）', async () => {
    mockFetchSuccess('成功摘要', 'sig-abc');
    const { patches, emit } = collectEmit();
    await compactHistoryForModelSend(
      plainHistory('t2'),
      compactionConfig,
      200_000,
      undefined,
      undefined,
      8_000,
      true,
      true,
      { tools: [], reuse: { emit } },
    );
    const persisted = patches[0]?.preserve;
    expect(persisted).toBeDefined();
    // info 模拟重启后：进程内 LRU 已空，仅凭线程快照 restore 复用
    const fetchMock = mockFetchSuccess('不应被请求', 'sig-x');
    const restore: ThreadCompactionReuseState = { preserve: persisted };
    const result = await compactHistoryForModelSend(
      plainHistory('t2'),
      compactionConfig,
      200_000,
      undefined,
      undefined,
      8_000,
      true,
      true,
      { tools: [], reuse: { restore, emit } },
    );
    expect(result.line).toBe('native');
    expect(result.lastSummary).toBe('成功摘要');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('中止前落库中止快照并抛 CompactionAbortError（用户取消链路）', async () => {
    const fetchMock = mockFetchSuccess('不应被请求', 'sig-x');
    const { patches, emit } = collectEmit();
    await expect(
      compactHistoryForModelSend(
        plainHistory('t3'),
        compactionConfig,
        200_000,
        undefined,
        AbortSignal.abort(),
        8_000,
        true,
        true,
        { tools: [], reuse: { emit } },
      ),
    ).rejects.toThrow(CompactionAbortError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(patches).toHaveLength(1);
    const abort = patches[0].abort;
    expect(abort?.cacheKey).toHaveLength(64);
    expect(abort?.modelId).toBe('claude-opus-4-6');
    expect(abort?.toolsRevision).toHaveLength(16);
  });

  it('门禁漂移触发失效清理（模型切换 preserve / 工具修订变化中止快照）', async () => {
    const { patches, emit } = collectEmit();
    mockFetchSuccess('漂移后摘要', 'sig-y');
    await compactHistoryForModelSend(
      plainHistory('t4'),
      compactionConfig,
      200_000,
      undefined,
      undefined,
      8_000,
      true,
      true,
      {
        tools: [],
        reuse: {
          restore: {
            // info 模型漂移的 preserve + 工具修订漂移的中止快照
            preserve: {
              cacheKey: 'stale-fp',
              summary: '旧摘要',
              modelId: 'claude-opus-old',
              toolsRevision: 'rev-old',
              at: 1,
            },
            abort: {
              cacheKey: 'stale-fp',
              modelId: 'claude-opus-4-6',
              toolsRevision: 'rev-stale',
              at: 1,
            },
          },
          emit,
        },
      },
    );
    expect(patches).toContainEqual({ clearPreserve: true });
    expect(patches).toContainEqual({ clearAbort: true });
  });
});
