/**
 * @jest-environment node
 */
/**
 * ideChatService 官方工具装配回归测试：官方工具列举、执行转发、附加上下文入队、
 * concluded 回调、错误抛出与旧式插件工具分流。
 */

// info 共享可替换的运行时状态替身（前缀 mock 以满足 jest 工厂闭包规则）
const mockGetPluginRuntimeState = jest.fn();

// info 官方工具桥替身
const mockListOfficialAgentTools = jest.fn();
const mockRunOfficialToolCall = jest.fn();
const mockToOfficialToolModelOutput = jest.fn();
const mockIsOfficialRegisteredToolName = jest.fn();

// info 会话兼容层替身：固定门面与公告结果，保留作用域执行原实现
const mockFacade = { id: 'thread-official', ctx: {} };
const mockAwaitDshAgentAnnounced = jest.fn(async () => true);
const mockGetDshAgentFacade = jest.fn(() => mockFacade);

// info 交互门替身：直接执行任务并记录调用
const mockRunWithCordisInteraction = jest.fn(
  async (_input: unknown, task: () => Promise<unknown>) => await task(),
);

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  })),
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
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('../../plugins/pluginRuntimeService', () => ({
  ...jest.requireActual('../../plugins/pluginRuntimeService'),
  getPluginRuntimeState: (...args: unknown[]) => mockGetPluginRuntimeState(...args),
}));
jest.mock('../../plugins/cordis/services/cordisOfficialToolBridge', () => ({
  listOfficialAgentTools: (...args: unknown[]) => mockListOfficialAgentTools(...args),
  runOfficialToolCall: (...args: unknown[]) => mockRunOfficialToolCall(...args),
  toOfficialToolModelOutput: (...args: unknown[]) => mockToOfficialToolModelOutput(...args),
}));
jest.mock('../../plugins/cordis/services/cordisToolsHostBridge', () => ({
  isOfficialRegisteredToolName: (...args: unknown[]) => mockIsOfficialRegisteredToolName(...args),
}));
jest.mock('../../plugins/cordis/services/dshSessionCompat', () => ({
  ...jest.requireActual('../../plugins/cordis/services/dshSessionCompat'),
  awaitDshAgentAnnounced: (...args: unknown[]) =>
    (mockAwaitDshAgentAnnounced as (...a: unknown[]) => unknown)(...args),
  getDshAgentFacade: (...args: unknown[]) =>
    (mockGetDshAgentFacade as (...a: unknown[]) => unknown)(...args),
}));
jest.mock('../../plugins/cordis/services/cordisInteractionBridge', () => ({
  ...jest.requireActual('../../plugins/cordis/services/cordisInteractionBridge'),
  runWithCordisInteraction: (...args: unknown[]) => mockRunWithCordisInteraction(...(args as [unknown, () => Promise<unknown>])),
}));

import { buildIdeToolSet, type IdeInteractionContext } from '../ideChatService';
import { writeIdeXdevEnabled } from '../ideXdevSettingsCore';
import {
  buildHookContextScopeKey,
  clearHookAdditionalContext,
  takeHookAdditionalContext,
} from '../../hooks/hookContextCore';

/** 构造最小交互上下文 */
function makeInteraction(threadId: string): IdeInteractionContext {
  return {
    yunaWinId: 'win-1',
    threadId,
    signal: new AbortController().signal,
    confirmWrites: false,
    mistakeLimitEnabled: false,
    mistakeThreshold: 5,
    safety: {
      confirmWrites: false,
      mistakeLimitEnabled: false,
      mistakeThreshold: 5,
      shellPermissionMode: 'always',
      skipSafeShellCommandsConfirm: true,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [],
    },
  } as unknown as IdeInteractionContext;
}

/** 取出工具对象 */
function getTool(set: Record<string, unknown>, name: string): {
  execute: (args: unknown, options?: unknown) => Promise<unknown>;
  toModelOutput?: (input: { output: unknown }) => unknown;
} {
  const tool = set[name] as
    | {
        execute: (args: unknown, options?: unknown) => Promise<unknown>;
        toModelOutput?: (input: { output: unknown }) => unknown;
      }
    | undefined;
  expect(tool).toBeDefined();
  return tool!;
}

beforeEach(() => {
  // info 关闭 xdev 挂载，官方与插件工具保持在顶层工具面（与实现验证口径一致）
  writeIdeXdevEnabled(false);
  mockGetPluginRuntimeState.mockReset();
  mockListOfficialAgentTools.mockReset();
  mockRunOfficialToolCall.mockReset();
  mockToOfficialToolModelOutput.mockReset();
  mockIsOfficialRegisteredToolName.mockReset();
  mockAwaitDshAgentAnnounced.mockClear();
  mockGetDshAgentFacade.mockClear();
  mockRunWithCordisInteraction.mockClear();
  clearHookAdditionalContext();

  mockGetPluginRuntimeState.mockResolvedValue({ tools: [] });
  mockListOfficialAgentTools.mockResolvedValue([]);
  mockIsOfficialRegisteredToolName.mockReturnValue(false);
});

afterEach(() => {
  clearHookAdditionalContext();
});

describe('buildIdeToolSet 官方工具装配', () => {
  it('装配官方工具并转发执行参数、附加上下文与 concluded', async () => {
    mockListOfficialAgentTools.mockResolvedValue([
      {
        name: 'cua_run_code',
        description: '运行桌面程序',
        parameters: { type: 'object', properties: { code: { type: 'string' } } },
      },
    ]);
    const content = [{ type: 'text', text: '完成' }];
    mockRunOfficialToolCall.mockResolvedValue({
      isError: false,
      content,
      additionalContextTexts: ['补充上下文一', '补充上下文二'],
      concluded: true,
    });
    mockToOfficialToolModelOutput.mockReturnValue({ type: 'text', value: 'mock-output' });

    const onConcluded = jest.fn();
    const signal = new AbortController().signal;
    const set = (await buildIdeToolSet(
      '/w',
      'thread-official',
      makeInteraction('thread-official'),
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
      onConcluded,
    )) as unknown as Record<string, unknown>;

    const tool = getTool(set, 'cua_run_code');
    const output = await tool.execute(
      { code: 'inspect(1);' },
      { abortSignal: signal, toolCallId: 'call-1' },
    );

    expect(mockAwaitDshAgentAnnounced).toHaveBeenCalledWith('thread-official', '/w');
    expect(mockListOfficialAgentTools).toHaveBeenCalledWith(mockFacade);
    expect(mockRunWithCordisInteraction).toHaveBeenCalledTimes(1);
    // info threadId 现为恒传（官方执行线程归属显式化，GUI 任务门面同形）
    expect(mockRunOfficialToolCall).toHaveBeenCalledWith({
      name: 'cua_run_code',
      args: { code: 'inspect(1);' },
      signal,
      callId: 'call-1',
      agent: mockFacade,
      imageTextOnly: false,
      threadId: 'thread-official',
    });
    expect(output).toEqual({ type: 'content', value: content });
    expect(onConcluded).toHaveBeenCalledTimes(1);
    expect(tool.toModelOutput?.({ output })).toEqual({ type: 'text', value: 'mock-output' });
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-official' }))).toEqual([
      '补充上下文一',
      '补充上下文二',
    ]);
  });

  it('官方并发分类器接线为调度 effect，非 true 返回独占', async () => {
    mockListOfficialAgentTools.mockResolvedValue([{
      name: 'official_read',
      description: '读取',
      parameters: { type: 'object', properties: {} },
      isConcurrencySafe: (args: unknown) => (args as { safe?: boolean }).safe === true,
    }]);
    const set = await buildIdeToolSet(
      '/w',
      'thread-classifier',
      makeInteraction('thread-classifier'),
    ) as unknown as Record<string, unknown>;
    const effect = (set.official_read as { effect?: (input: unknown) => unknown }).effect;
    expect(typeof effect).toBe('function');
    expect(effect?.({ safe: true })).toBe('read');
    expect(effect?.({ safe: false })).toBe('exec');
  });

  it('只读工具与条件只读工具带有调度安全声明', async () => {
    const set = await buildIdeToolSet(
      '/w',
      'thread-safety-metadata',
      makeInteraction('thread-safety-metadata'),
    ) as unknown as Record<string, unknown>;
    expect((set.doctor as { effect?: unknown }).effect).toBe('read');
    expect((set.knowledge as { effect?: unknown }).effect).toBe('read');
    const contextNotes = set.context_notes as {
      effect?: (input: unknown) => unknown;
    } | undefined;
    expect(contextNotes?.effect?.({})).toBe('read');
    expect(contextNotes?.effect?.({ text: 'note' })).toBe('exec');
  });

  it('图片桥接选项透传 provider 图片预算身份与纯文本模式', async () => {
    mockListOfficialAgentTools.mockResolvedValue([
      { name: 'cua_run_code', description: '', parameters: { type: 'object', properties: {} } },
    ]);
    mockRunOfficialToolCall.mockResolvedValue({
      isError: false,
      content: [],
      additionalContextTexts: [],
      concluded: false,
    });
    mockToOfficialToolModelOutput.mockReturnValue({ type: 'text', value: 'ok' });
    const providerIdentity = {
      vendorId: 'custom',
      apiProtocol: 'openai-completions',
      modelId: 'test-model',
      baseUrl: 'https://api.example.com/v1',
    };
    const set = (await buildIdeToolSet(
      '/w',
      'thread-official',
      makeInteraction('thread-official'),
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
      { imageTextOnly: true, providerIdentity },
    )) as unknown as Record<string, unknown>;

    await getTool(set, 'cua_run_code').execute({}, { toolCallId: 'call-pi' });

    expect(mockRunOfficialToolCall).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'cua_run_code',
        callId: 'call-pi',
        imageTextOnly: true,
        providerIdentity,
      }),
    );
  });

  it('官方工具失败结果抛出错误且不触发 concluded', async () => {
    mockListOfficialAgentTools.mockResolvedValue([
      {
        name: 'cua_run_code',
        description: '',
        parameters: { type: 'object', properties: {} },
      },
    ]);
    mockRunOfficialToolCall.mockResolvedValue({
      isError: true,
      errorMessage: '程序执行失败',
      content: [],
      additionalContextTexts: [],
      concluded: true,
    });
    const onConcluded = jest.fn();
    const set = (await buildIdeToolSet(
      '/w',
      'thread-official',
      makeInteraction('thread-official'),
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
      onConcluded,
    )) as unknown as Record<string, unknown>;

    await expect(getTool(set, 'cua_run_code').execute({}, { toolCallId: 'call-2' })).rejects.toThrow(
      '程序执行失败',
    );
    expect(onConcluded).not.toHaveBeenCalled();
  });

  it('官方工具缺少错误消息时使用兜底错误文本', async () => {
    mockListOfficialAgentTools.mockResolvedValue([
      { name: 'cua_run_code', description: '', parameters: { type: 'object', properties: {} } },
    ]);
    mockRunOfficialToolCall.mockResolvedValue({
      isError: true,
      content: [],
      additionalContextTexts: [],
      concluded: false,
    });
    const set = (await buildIdeToolSet(
      '/w',
      'thread-official',
      makeInteraction('thread-official'),
    )) as unknown as Record<string, unknown>;

    await expect(getTool(set, 'cua_run_code').execute({}, {})).rejects.toThrow(
      '工具 "cua_run_code" 执行失败',
    );
  });

  it('已被官方注册的工具跳过旧式插件分支，未注册工具保留旧式分支', async () => {
    mockListOfficialAgentTools.mockResolvedValue([]);
    mockGetPluginRuntimeState.mockResolvedValue({
      tools: [
        {
          pluginId: 'p1',
          name: 'official_registered_tool',
          description: '官方注册工具',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          pluginId: 'p2',
          name: 'legacy_only_tool',
          description: '旧式插件工具',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    });
    mockIsOfficialRegisteredToolName.mockImplementation(
      (name: unknown) => name === 'official_registered_tool',
    );
    const set = (await buildIdeToolSet(
      '/w',
      'thread-official',
      makeInteraction('thread-official'),
    )) as unknown as Record<string, unknown>;

    expect(set.official_registered_tool).toBeUndefined();
    expect(set.legacy_only_tool).toBeDefined();
  });

  it('官方工具与同名已有工具冲突时不覆盖已有工具', async () => {
    mockListOfficialAgentTools.mockResolvedValue([
      {
        name: 'read',
        description: '冲突的官方工具',
        parameters: { type: 'object', properties: {} },
      },
    ]);
    const set = (await buildIdeToolSet(
      '/w',
      'thread-official',
      makeInteraction('thread-official'),
    )) as unknown as Record<string, unknown>;

    // info 内置 read 保留原样，不因为同名官方工具被覆盖
    expect(mockRunOfficialToolCall).not.toHaveBeenCalled();
    expect(set.read).toBeDefined();
    expect((set.read as { description?: string }).description).not.toBe('冲突的官方工具');
  });
});
