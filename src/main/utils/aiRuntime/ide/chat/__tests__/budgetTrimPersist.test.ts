/**
 * 预算裁剪落库接线回归（方案 C：budget 达标也落库 + 抬高 budget 短路门限）
 *
 * 复现的真实故障：原始估算远超阈值，预算裁剪后达标 → 命中 budget 早退分支
 * → retainedFrom 为空 → onCompactedHistory 永不触发 → 落库历史不重写
 * → 计量条永久虚高、每轮重复裁剪、记忆抽取基线停滞。
 */
// info 重依赖链切断（沿用 ideToolSetListDirSendInput.test.ts 的 mock 约定）：
// info ideChatService 顶层引入 LSP/MCP/技能/快照等模块，含 ESM 的 p-queue，jest 无法直接加载
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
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
  McpClientRuntime: { getAllRuntimeInfos: () => ({}) },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../../lsp/LspService', () => ({
  lspService: { getRunningServers: () => ({}) },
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
  getYunaWindowById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...jest.requireActual('../subAgentCore'),
  createSubAgentRegistry: () => jest.requireActual('../subAgentCore').createSubAgentRegistry(),
}));
// info 摘要 LLM 调用必须被拦截：轻度超限用例会走到 L2 分支，测试不得发起真实网络请求
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(async () => ({ text: '测试摘要内容' })),
}));

import {
  BUDGET_PERSIST_MIN_EXCESS_RATIO,
  compactHistoryForSend,
  computeCompactTokenLimit,
  computeHistoryToolResultBudgetTokens,
  estimateHistoryTokens,
} from '../chatContextCore';
import { compactHistoryForModelSend } from '../ideChatService';
import type { AIAssistantRuntimeConfig } from '../../../core/types';

/** 构造结构化 assistant 工具结果消息（_asyncAssistant v1 包络，可被跨轮预算裁剪路径解析） */
function toolMsg(body: string, seq: number): { role: 'assistant'; content: string } {
  return {
    role: 'assistant',
    content: JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '读取文件' },
        {
          type: 'tool',
          toolUseId: `call-${seq}`,
          name: 'read_file',
          args: { file_path: `d:/f${seq}.ts` },
          success: true,
          result: body,
        },
      ],
    }),
  };
}

/** 摘要调用用的最小 runtime config（测试路径不应真正发起 LLM 请求） */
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

/** 单条工具结果字符数（超单条硬上限 30000，发送期必被截断，故每条折算约 7.5k token） */
const TOOL_BODY_CHARS = 40_000;

/**
 * 构造超限历史：n 条大工具结果 + 3 条尾部短消息。
 * 规模设计需同时满足三条：
 * 1. 原始估算 > 阈值 × 1.5（重度超限，走 budget 落库）或落在 (阈值, 阈值×1.5)（轻度，走 L2）
 * 2. 压缩区间内工具结果总量 > 跨轮预算（否则 applyHistoryToolResultBudget 不触发，level 退化为 none）
 * 3. 预算裁剪后估算 ≤ 阈值（budget 早退分支可达标）
 */
function historyWithBigToolResults(n: number): Array<{ role: 'user' | 'assistant'; content: string }> {
  return [
    { role: 'user', content: '任务开始' },
    ...Array.from({ length: n }, (_, i) => toolMsg('r'.repeat(TOOL_BODY_CHARS), i + 1)),
    { role: 'user', content: '继续' },
    { role: 'assistant', content: '好的' },
    { role: 'assistant', content: '已完成' },
  ];
}

describe('预算裁剪落库接线（compactHistoryForModelSend）', () => {
  it('重度超限（≥1.5 倍阈值）命中 budget 落库：回传 retainedFrom 与占位文本', async () => {
    const tokenLimit = computeCompactTokenLimit(CONTEXT_WINDOW, MAX_OUTPUT);
    const toolResultBudgetTokens = computeHistoryToolResultBudgetTokens(
      CONTEXT_WINDOW,
      MAX_OUTPUT,
    );
    // info 30 条大工具结果 ≈ 225k token，为阈值（约 115k）的 2 倍，落入重度超限区
    const history = historyWithBigToolResults(30);
    const estimateBefore = estimateHistoryTokens(history);
    // 前置断言：本用例必须真的重度超限，否则门限分支未被覆盖
    expect(estimateBefore).toBeGreaterThanOrEqual(
      Math.floor(tokenLimit * BUDGET_PERSIST_MIN_EXCESS_RATIO),
    );

    // info 预算裁剪后应达标（budget 早退），不会走到 LLM 摘要
    const probe = compactHistoryForSend(history, {
      tokenLimit,
      recentKeep: 8,
      toolResultBudgetTokens,
      summaryText: null,
      force: false,
    });
    expect(probe.level).toBe('budget');
    expect(probe.budgetTrimStart).toBeGreaterThan(0);

    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );

    expect(compacted.level).toBe('budget');
    // info 落库三要素齐备：否则 onCompactedHistory 不触发，计量条永不收缩
    expect(compacted.retainedFrom).toBeDefined();
    expect(compacted.retainedFrom!).toBeGreaterThan(0);
    expect(compacted.retainedFrom!).toBeLessThan(history.length);
    expect(compacted.droppedMarker).toBeDefined();
    expect(compacted.droppedMarker).toContain('不再保留');
    // info 落库后计量必须真实收缩到阈值以下（否则 UI 仍虚高）
    expect(estimateHistoryTokens(compacted.items)).toBeLessThanOrEqual(tokenLimit);
  });

  it('轻度超限（<1.5 倍阈值）不落库 budget：不回传 retainedFrom（保原文，走 LLM 摘要）', async () => {
    const tokenLimit = computeCompactTokenLimit(CONTEXT_WINDOW, MAX_OUTPUT);
    // info 16 条大工具结果 ≈ 150k token，落在 (阈值, 阈值×1.5) 的轻度超限区
    const history = historyWithBigToolResults(16);
    const estimateBefore = estimateHistoryTokens(history);
    // 前置断言：确实落在轻度超限区间且预算裁剪后可达标，否则本用例覆盖不到门限分支
    expect(estimateBefore).toBeGreaterThan(tokenLimit);
    expect(estimateBefore).toBeLessThan(Math.floor(tokenLimit * BUDGET_PERSIST_MIN_EXCESS_RATIO));
    const probe = compactHistoryForSend(history, {
      tokenLimit,
      recentKeep: 8,
      toolResultBudgetTokens: computeHistoryToolResultBudgetTokens(CONTEXT_WINDOW, MAX_OUTPUT),
      summaryText: null,
      force: false,
    });
    expect(probe.level).toBe('budget');

    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );

    // info 未达门限：retainedFrom / droppedMarker 必须缺省 → onCompactedHistory 不触发，原文保留
    expect(compacted.retainedFrom).toBeUndefined();
    expect(compacted.droppedMarker).toBeUndefined();
    // info level 仍为 budget：本轮确实发生了预算裁剪（发送期生效、日志可观测），仅落库被门限阻断
    expect(compacted.level).toBe('budget');
    // info 发送副本仍达标（模型请求不受影响）
    expect(estimateHistoryTokens(compacted.items)).toBeLessThanOrEqual(tokenLimit);
  });

  it('未超限时完全不压缩（level none，无落库数据）', async () => {
    const compacted = await compactHistoryForModelSend(
      [
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '你好！' },
      ],
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );
    expect(compacted.level).toBe('none');
    expect(compacted.retainedFrom).toBeUndefined();
  });
});

