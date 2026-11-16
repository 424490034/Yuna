/**
 * 固定上下文死路告警去重测试 — 同一线程连续死路只提示一次，恢复后重新武装。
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

import {
  claimFixedContextDeadEndNotice,
  clearFixedContextDeadEndNotice,
} from '../ideChatService';

describe('固定上下文死路告警去重', () => {
  it('同一线程首次提示后连续判定不再提示', () => {
    const threadId = 'dead-end-thread-a';
    clearFixedContextDeadEndNotice(threadId);
    expect(claimFixedContextDeadEndNotice(threadId)).toBe(true);
    expect(claimFixedContextDeadEndNotice(threadId)).toBe(false);
    expect(claimFixedContextDeadEndNotice(threadId)).toBe(false);
    clearFixedContextDeadEndNotice(threadId);
  });

  it('固定上下文回到恢复带清除登记后重新提示一次', () => {
    const threadId = 'dead-end-thread-b';
    clearFixedContextDeadEndNotice(threadId);
    expect(claimFixedContextDeadEndNotice(threadId)).toBe(true);
    clearFixedContextDeadEndNotice(threadId);
    expect(claimFixedContextDeadEndNotice(threadId)).toBe(true);
    clearFixedContextDeadEndNotice(threadId);
  });

  it('不同线程的去重登记互不影响', () => {
    const first = 'dead-end-thread-c';
    const second = 'dead-end-thread-d';
    clearFixedContextDeadEndNotice(first);
    clearFixedContextDeadEndNotice(second);
    expect(claimFixedContextDeadEndNotice(first)).toBe(true);
    expect(claimFixedContextDeadEndNotice(second)).toBe(true);
    expect(claimFixedContextDeadEndNotice(first)).toBe(false);
    clearFixedContextDeadEndNotice(first);
    clearFixedContextDeadEndNotice(second);
  });
});
