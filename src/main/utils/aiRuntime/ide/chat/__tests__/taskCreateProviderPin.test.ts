/**
 * TaskCreate provider 钉住接线测试。
 *
 * 覆盖：按调用模型跨 provider 在派发前拒绝；同 provider 放行并记录钉住；
 * 恢复路径显式回传的钉住优先；上游无钉住时不产生钉住字段。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同源
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry: SubAgentRegistry =
  mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));

// info 重依赖链切断：logger / 模型工厂 / token 刷新 / 技能 / MCP / 快照服务
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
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
  buildPendingPatchesForThread: jest.fn(),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../openclawAccountCache', () => ({
  ensureOpenClawAccountCacheFresh: jest.fn(),
  getCachedOpenClawAccounts: () => [],
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));

import { StoreStorageKey } from '../../../../../consts';
import { buildIdeToolSet } from '../ideChatService';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import type { SubAgentRegistry, SubAgentTask } from '../subAgentCore';
import type { SubagentProviderPin } from '../subagentProviderPinCore';

/** 构造放行派发的交互上下文 */
function makeInteraction(threadId: string) {
  return {
    yunaWinId: 'win-pin',
    threadId,
    signal: new AbortController().signal,
    confirmWrites: false,
    mistakeLimitEnabled: false,
    mistakeThreshold: 5,
    safety: {
      confirmWrites: false,
      mistakeLimitEnabled: false,
      mistakeThreshold: 5,
      shellPermissionMode: 'always' as const,
      skipSafeShellCommandsConfirm: true,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [],
    },
  };
}

/** 写入双 provider 设置快照 */
function writeSettings(): void {
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
    agent: { subagentPerCallModel: true },
    models: {
      providers: [
        { id: 'provider-a', displayName: 'Provider A', apiKey: 'key-a', paradigm: 'openai' },
        { id: 'provider-b', displayName: 'Provider B', apiKey: 'key-b', paradigm: 'openai' },
      ],
      entries: [
        { id: 'model-a', providerId: 'provider-a', displayName: 'Model A', requestName: 'model-a' },
        { id: 'model-b', providerId: 'provider-b', displayName: 'Model B', requestName: 'model-b' },
      ],
    },
  });
}

/** 上游钉住样例 */
const PARENT_PIN: SubagentProviderPin = {
  providerKey: 'provider-a',
  vendorId: 'custom',
  modelId: 'model-a',
};

/** 构建 TaskCreate 工具集（provider 钉住经第 19 参透传） */
async function buildTaskSet(
  threadId: string,
  parentProviderPin?: SubagentProviderPin,
): Promise<Record<string, unknown>> {
  return (await buildIdeToolSet(
    '/ws',
    threadId,
    makeInteraction(threadId),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    parentProviderPin,
  )) as Record<string, unknown>;
}

/** 执行 TaskCreate */
async function executeTask(tool: unknown, input: Record<string, unknown>): Promise<string> {
  const execute = (tool as { execute: (value: unknown, options: { toolCallId: string }) => Promise<string> })
    .execute;
  return execute(input, { toolCallId: 'call-task-pin' });
}

/** 取线程内指定 prompt 的任务 */
function findTask(threadId: string, prompt: string): SubAgentTask | undefined {
  return mockSharedRegistry.list(threadId).find((task) => task.prompt.includes(prompt));
}

describe('TaskCreate provider 钉住接线', () => {
  beforeEach(() => {
    getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
    delete process.env.YUAN_SUBAGENT_WORKTREE;
    writeSettings();
  });

  afterEach(() => {
    delete process.env.YUAN_SUBAGENT_WORKTREE;
  });

  it('按调用模型跨 provider：派发前显式拒绝且不产生任务', async () => {
    const set = await buildTaskSet('thread-pin-cross', PARENT_PIN);
    const result = await executeTask(set['TaskCreate'], { prompt: '跨厂商任务', model: 'model-b' });
    expect(result).toContain('error:');
    expect(result).toContain('静默切换已禁止');
    expect(mockSharedRegistry.list('thread-pin-cross')).toHaveLength(0);
  }, 30_000);

  it('按调用模型同 provider：放行并记录上游钉住', async () => {
    const set = await buildTaskSet('thread-pin-same', PARENT_PIN);
    const result = await executeTask(set['TaskCreate'], { prompt: '同厂商任务', model: 'model-a' });
    expect(result).toContain('taskId=');
    expect(findTask('thread-pin-same', '同厂商任务')?.providerPin).toEqual(PARENT_PIN);
  }, 30_000);

  it('恢复路径显式回传的钉住优先于当前上游', async () => {
    const restorePin: SubagentProviderPin = {
      providerKey: 'provider-b',
      vendorId: 'custom',
      modelId: 'model-b',
    };
    const set = await buildTaskSet('thread-pin-restore', PARENT_PIN);
    const result = await executeTask(set['TaskCreate'], {
      prompt: '恢复任务',
      providerPin: restorePin,
    });
    expect(result).toContain('taskId=');
    expect(findTask('thread-pin-restore', '恢复任务')?.providerPin).toEqual(restorePin);
  }, 30_000);

  it('上游无钉住：任务不产生钉住字段', async () => {
    const set = await buildTaskSet('thread-pin-none');
    const result = await executeTask(set['TaskCreate'], { prompt: '未钉任务' });
    expect(result).toContain('taskId=');
    expect(findTask('thread-pin-none', '未钉任务')?.providerPin).toBeUndefined();
  }, 30_000);
});
