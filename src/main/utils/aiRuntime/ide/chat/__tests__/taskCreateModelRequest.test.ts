/**
 * TaskCreate 按调用模型接线测试。
 *
 * 覆盖：能力关闭时 schema 不声明 model 且擅自传入在派发前拒绝；
 * 能力开启时声明 model 字段，未知模型在派发前拒绝且不产生子代理任务。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同口径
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
// info 平台账户缓存切断：模型解析不触发后台账户读取副作用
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
import { createTempGitRepo } from '../../../testing/tempGitRepo';
import { buildIdeToolSet } from '../ideChatService';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import type { SubAgentRegistry } from '../subAgentCore';

/** 构造放行派发的交互上下文 */
function makeInteraction(threadId: string) {
  return {
    yunaWinId: 'win-model',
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

/** 写入设置根快照（模型条目 + 按调用模型开关） */
function writeSettings(options: { perCallModel: boolean }): void {
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
    agent: { subagentPerCallModel: options.perCallModel },
    models: {
      providers: [{ id: 'provider-1', displayName: 'Provider 1', apiKey: 'test-key', paradigm: 'openai' }],
      entries: [
        {
          id: 'model-1',
          providerId: 'provider-1',
          displayName: 'Model 1',
          requestName: 'model-1',
        },
      ],
    },
  });
}

/** 构建 TaskCreate 工具集 */
async function buildTaskSet(threadId: string, workspaceRoot = '/ws'): Promise<Record<string, unknown>> {
  return (await buildIdeToolSet(
    workspaceRoot,
    threadId,
    makeInteraction(threadId),
  )) as Record<string, unknown>;
}

/** 读取工具广告面属性表 */
function readAdvertisedProperties(tool: unknown): Record<string, unknown> {
  const inputSchema = (tool as { inputSchema?: { jsonSchema?: unknown } }).inputSchema;
  const advertised = inputSchema?.jsonSchema as Record<string, unknown> | undefined;
  const properties = advertised?.properties as Record<string, unknown> | undefined;
  expect(properties).toBeDefined();
  return properties as Record<string, unknown>;
}

/** 执行 TaskCreate */
async function executeTask(tool: unknown, input: Record<string, unknown>): Promise<string> {
  const execute = (tool as { execute: (value: unknown, options: { toolCallId: string }) => Promise<string> })
    .execute;
  return execute(input, { toolCallId: 'call-task-model' });
}

describe('TaskCreate 按调用模型接线', () => {
  beforeEach(() => {
    getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
    delete process.env.YUAN_SUBAGENT_WORKTREE;
  });

  afterEach(() => {
    delete process.env.YUAN_SUBAGENT_WORKTREE;
  });

  it('能力关闭：schema 不声明 model，擅自传入在派发前拒绝且不产生任务', async () => {
    writeSettings({ perCallModel: false });
    const set = await buildTaskSet('thread-model-off');
    const tool = set['TaskCreate'];
    expect(readAdvertisedProperties(tool).model).toBeUndefined();

    const result = await executeTask(tool, { prompt: '子任务', model: 'model-1' });
    expect(result).toContain('error:');
    expect(result).toContain('未启用');
    expect(mockSharedRegistry.list('thread-model-off')).toHaveLength(0);
  }, 30_000);

  it('能力开启：schema 声明 model 字段', async () => {
    writeSettings({ perCallModel: true });
    const set = await buildTaskSet('thread-model-on');
    expect(readAdvertisedProperties(set['TaskCreate']).model).toBeDefined();
  }, 30_000);

  it('能力开启：未知模型在派发前拒绝且不产生任务', async () => {
    writeSettings({ perCallModel: true });
    const set = await buildTaskSet('thread-model-unknown');
    const result = await executeTask(set['TaskCreate'], { prompt: '子任务', model: 'missing-model' });
    expect(result).toContain('error:');
    expect(result).toContain('未在 IDE 模型设置中配置');
    expect(mockSharedRegistry.list('thread-model-unknown')).toHaveLength(0);
  }, 30_000);

  it('隔离能力关闭：schema 不声明 isolated，擅自传入 true 在派发前拒绝且不产生任务', async () => {
    writeSettings({ perCallModel: false });
    const set = await buildTaskSet('thread-isolation-off');
    const tool = set['TaskCreate'];
    expect(readAdvertisedProperties(tool).isolated).toBeUndefined();

    const result = await executeTask(tool, { prompt: '子任务', isolated: true });
    expect(result).toContain('error:');
    expect(result).toContain('未启用子任务隔离能力');
    expect(mockSharedRegistry.list('thread-isolation-off')).toHaveLength(0);
  }, 30_000);

  it('隔离能力开启但工作区非 git：不声明 isolated，显式 true 给出可读错误且不产生任务', async () => {
    writeSettings({ perCallModel: false });
    process.env.YUAN_SUBAGENT_WORKTREE = 'on';
    const set = await buildTaskSet('thread-isolation-non-git');
    const tool = set['TaskCreate'];
    expect(readAdvertisedProperties(tool).isolated).toBeUndefined();

    const result = await executeTask(tool, { prompt: '子任务', isolated: true });
    expect(result).toContain('error:');
    expect(result).toContain('不是 git 仓库');
    expect(mockSharedRegistry.list('thread-isolation-non-git')).toHaveLength(0);
  }, 30_000);

  it('隔离能力开启且仓库可用：schema 声明 isolated 字段', async () => {
    writeSettings({ perCallModel: false });
    const repo = createTempGitRepo({ prefix: 'yuna-iso-' });
    try {
      repo.write('a.txt', 'base\n');
      repo.commit('初始');
      process.env.YUAN_SUBAGENT_WORKTREE = 'on';
      const set = await buildTaskSet('thread-isolation-git', repo.dir);
      expect(readAdvertisedProperties(set['TaskCreate']).isolated).toBeDefined();
    } finally {
      repo.cleanup();
    }
  }, 30_000);
});
