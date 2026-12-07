/**
 * 摘要截断拒绝入口测试 — 摘要生成、增量合并与轮内产物均不得把 length 截断文本落库。
 */
// info 重依赖链切断（沿用 budgetTrimPersist.test.ts 的 mock 约定）：
// info ideChatService 顶层引入 LSP/MCP/技能/快照等模块，含 ESM 的 p-queue，jest 无法直接加载
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowId: () => 'win-test',
  getYunaWindowById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...jest.requireActual('../subAgentCore'),
  createSubAgentRegistry: () => jest.requireActual('../subAgentCore').createSubAgentRegistry(),
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

import { compactHistoryForModelSend } from '../ideChatService';
import type { AIAssistantRuntimeConfig } from '../../../core/types';

/** 被截断摘要的专属标记：任何落库/注入路径都不应出现 */
const TRUNCATED_MARKER = '半截摘要-不得落库';
/** 既有摘要文本（增量合并失败时必须原样保留） */
const PREVIOUS_SUMMARY = '既有摘要：保留任务目标与关键决策';

/** 摘要调用用的最小 runtime config（测试路径不发起真实 LLM 请求） */
const summaryConfig: AIAssistantRuntimeConfig = {
  providerKey: 'test',
  accountId: 'test',
  modelId: 'test',
  modelRef: 'test/test',
  baseUrl: 'http://127.0.0.1:0',
  apiKey: 'test',
} as unknown as AIAssistantRuntimeConfig;

const CONTEXT_WINDOW = 200_000;
const MAX_OUTPUT = 8_000;

/** 获取 ai.generateText 的 jest mock（每个用例独立设置返回） */
function generateTextMock(): jest.Mock {
  const aiModule = jest.requireMock('ai') as { generateText: jest.Mock };
  return aiModule.generateText;
}

/** 构造超过保留窗口的普通对话历史（不含工具结果，便于摘要路径稳定触发） */
function historyWithTurns(turns: number): Array<{ role: 'user' | 'assistant'; content: string }> {
  const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (let index = 0; index < turns; index += 1) {
    history.push({
      role: 'user',
      content: `第 ${index} 轮用户请求：继续完善压缩链路与摘要完成度守卫。`,
    });
    history.push({
      role: 'assistant',
      content: `第 ${index} 轮助手回复：已完成对应改动并补充回归测试。`,
    });
  }
  return history;
}

describe('摘要截断拒绝入口', () => {
  beforeEach(() => {
    generateTextMock().mockReset();
  });

  it('摘要生成 finishReason=length：不产出可落库摘要（手动/发送摘要入口）', async () => {
    generateTextMock().mockResolvedValue({
      content: [{ type: 'text', text: TRUNCATED_MARKER }],
      finishReason: 'length',
    });
    const history = historyWithTurns(6);
    // info force=true 与手动 /compact 同路径：跳过未超限早退，确保进入摘要生成
    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
    );
    // info 截断摘要不得作为 lastSummary 落库
    expect(compacted.lastSummary).toBeUndefined();
    // info 但应按 fallback 透出回退原文与原因，供手动 /compact 兜底落库而非误报失败
    expect(compacted.level).toBe('summary');
    expect(compacted.fallbackSummaryText).toBeDefined();
    expect(compacted.retainedFrom).toBeGreaterThan(0);
    expect(compacted.summaryFallbackReason ?? '').toMatch(/length|截断/);
    expect(compacted.items.map((item) => item.content).join('\n')).not.toContain(
      TRUNCATED_MARKER,
    );
  });

  it('增量合并 finishReason=length：保留既有摘要与增量原文，不推进摘要基线', async () => {
    generateTextMock().mockResolvedValue({
      content: [{ type: 'text', text: TRUNCATED_MARKER }],
      finishReason: 'length',
    });
    const history = [
      ...historyWithTurns(2),
      { role: 'user' as const, content: '增量'.repeat(3_000) },
      { role: 'assistant' as const, content: '已处理增量'.repeat(1_000) },
      ...historyWithTurns(4),
    ];
    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      { summarizedUpTo: 0, lastSummary: PREVIOUS_SUMMARY, lastSummaryAt: 1 },
      undefined,
      MAX_OUTPUT,
      true,
    );
    // info 合并失败回退为「旧摘要 + 增量原文 + 保留尾部」，不产出新摘要基线
    expect(compacted.lastSummary).toBeUndefined();
    // info 增量合并失败回传 merge-failed 原因（不再裸 level=summary 无载荷），供 /compact 精确回显
    expect(compacted.fallbackSummaryText).toBeUndefined();
    expect(compacted.retainedFrom).toBeUndefined();
    expect(compacted.skipReason).toBe('merge-failed');
    expect(compacted.summaryFallbackReason).toBe('merge-failed');
    expect(compacted.items[0]?.content).toContain(PREVIOUS_SUMMARY);
    expect(compacted.items.map((item) => item.content).join('\n')).not.toContain(
      TRUNCATED_MARKER,
    );
  });

  it('手动 /compact（manualCommand）强制重新生成摘要，跳过 delta 复用', async () => {
    generateTextMock().mockResolvedValue({
      content: [{ type: 'text', text: '新的完整摘要：任务目标与关键决策' }],
      finishReason: 'stop',
    });
    const history = [
      ...historyWithTurns(2),
      { role: 'user' as const, content: '增量内容'.repeat(3_000) },
      { role: 'assistant' as const, content: '已处理增量内容'.repeat(1_000) },
      ...historyWithTurns(4),
    ];
    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      { summarizedUpTo: 0, lastSummary: PREVIOUS_SUMMARY, lastSummaryAt: 1 },
      undefined,
      MAX_OUTPUT,
      true,
      // info manualCommand=true：手动 /compact 不复用旧摘要，强制走新鲜摘要生成
      true,
    );
    expect(generateTextMock()).toHaveBeenCalled();
    expect(compacted.lastSummary).toBe('新的完整摘要：任务目标与关键决策');
    expect(compacted.fallbackSummaryText).toBeUndefined();
  });
});
