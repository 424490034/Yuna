// info ACP 路由 handler 测试：缺参校验 / text-only 约束 / 错误出口归一化 / T20 binding 持久化与会话锁定

import { AcpServiceError } from '../../../../codeCliAcp/service';
import type { CodeCliAcpService } from '../../../../codeCliAcp/service';
import { CodeCli } from '../../../../../../shared/types/codeCli';

// info mock service 注入（ensureSession：ensure 幂等入口，handler 层 start-session 改走此方法）
const mockService = {
  startSession: jest.fn(),
  ensureSession: jest.fn(),
  prompt: jest.fn(),
  setConfig: jest.fn(),
} as unknown as CodeCliAcpService;

jest.mock('../../../../aiRuntime/ide/chat/ideAsyncJobs', () => ({
  takeDeferredAsyncResults: jest.fn(() => []),
  restoreDeferredAsyncResults: jest.fn(),
  setAutonomousTurnDeferral: jest.fn(),
}));

jest.mock('../../../../codeCliAcp/service', () => ({
  CodeCliAcpService: jest.fn(),
  AcpServiceError: class extends Error {
    errorKind: string;
    constructor(kind: string, message: string) {
      super(message);
      this.errorKind = kind;
    }
  },
}));

// info mock 会话存储层（真实模块依赖 electron；T20 持久化断言基于内存 mock 快照）
const mockBindingByThread = new Map<string, Record<string, unknown>>();
const mockMessagesByThread = new Map<string, unknown[]>();
const mockThreads = [{ id: 't1' }, { id: 't7' }, { id: 't8' }, { id: 't9' }];
jest.mock('../../ideAsync/chatRpc', () => ({
  readIdeAcpBinding: (threadId: string) => mockBindingByThread.get(threadId) ?? null,
  persistIdeAcpBinding: (binding: Record<string, unknown> & { threadId: string }) => {
    if (!mockThreads.some((t) => t.id === binding.threadId)) return;
    mockBindingByThread.set(binding.threadId, binding);
  },
  clearIdeAcpBinding: (threadId: string) => {
    mockBindingByThread.delete(threadId);
  },
  appendIdeAcpUserMessage: (threadId: string, text: string, cliId: string) => {
    const list = mockMessagesByThread.get(threadId) ?? [];
    const id = `u-${list.length + 1}`;
    list.push({ id, role: 'user', content: text, meta: { codecliAcp: { cliId } } });
    mockMessagesByThread.set(threadId, list);
    return id;
  },
  persistDeferredAsyncResultAside: jest.fn(),
  appendIdeAcpAssistantMessage: (threadId: string, text: string, cliId: string) => {
    if (!text.trim()) return null;
    const list = mockMessagesByThread.get(threadId) ?? [];
    const id = `a-${list.length + 1}`;
    list.push({ id, role: 'assistant', content: text, meta: { codecliAcp: { cliId } } });
    mockMessagesByThread.set(threadId, list);
    return id;
  },
  __getMockSnapshotForTest: () => ({ messages: Object.fromEntries(mockMessagesByThread) }),
}));

// info mock 编码 CLI 偏好存储（安装态分支 envMode 产出断言；默认托管安装）
// info 路径以 handler 内 require 的模块身份为准（jest 按解析后模块匹配 mock）
const mockInstallStatus: Record<string, string> = {};
// info per-provider 配置块（对话框模型驱动写盘入参断言用，含能力开关与启动副指令）
const mockCliProviders: Record<
  string,
  Record<
    string,
    {
      modelId?: string;
      config?: Record<string, unknown>;
      supportsImage?: boolean;
      maxContext?: boolean;
      parameters?: string;
    }
  >
> = {};
// info 工具当前供应商（ACP spawn 副指令取数断言用）
const mockCliCurrent: Record<string, string | null | undefined> = {};
jest.mock('../../../store/ai/binaryPreference', () => ({
  BinaryPreferenceStore: {
    getToolStates: async () => ({
      'opencode': {
        installStatus: mockInstallStatus['opencode'] ?? 'installed',
        providers: mockCliProviders['opencode'],
        current: mockCliCurrent['opencode'],
      },
      'claude-code': {
        installStatus: mockInstallStatus['claude-code'] ?? 'installed',
        providers: mockCliProviders['claude-code'],
        current: mockCliCurrent['claude-code'],
      },
    }),
    setAcpEnabled: async () => undefined,
  },
}));

// info mock 对话框模型驱动写盘入口（真实实现依赖完整写盘链路，handler 层仅断言入参契约）
jest.mock('../codeCli/writeConfig', () => ({
  writeForProvider: jest.fn(),
}));

// info mock ACP adapter 托管（避免单测触发真实 mise 安装）
jest.mock('../codeCli/acpAdapter', () => ({
  hasAcpAdapter: (cliId: string) => cliId === 'claude-code',
  getAcpAdapterState: jest.fn(async () => ({ status: 'installed' })),
  ensureAcpAdapter: jest.fn(async () => ({ ok: true, state: { status: 'installed' } })),
}));

// info 部分共享运行时：保留 buildLaunchEnv 等真实实现，仅 mock 提供商解析（对话框模型驱动凭证来源）
jest.mock('../codeCli/runtime', () => ({
  ...jest.requireActual('../codeCli/runtime'),
  resolveProviderConfig: jest.fn(),
  resolveToolProvider: jest.fn(),
}));

// info mock IDE 设置快照（条目驱动解析数据源：模型条目 + 本地 provider 凭证）
const mockIdeSnapshot: { models?: { providers?: unknown[]; entries?: unknown[] } } = {};
jest.mock('../../../../aiRuntime/ide/chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: () => ({
    get: () => mockIdeSnapshot,
  }),
}));

// info mock 平台账户缓存（ocm- 条目反解账户的真实数据源；splitPlatformEntryId 走真实实现）
const mockPlatformAccounts: Array<Record<string, unknown>> = [];
jest.mock('../../../../aiRuntime/ide/chat/openclawAccountCache', () => ({
  ensureOpenClawAccountCacheFresh: () => undefined,
  getCachedOpenClawAccounts: () => mockPlatformAccounts,
}));

// info 被测模块与被 mock 的存储层（jest.mock 提升后 import 拿到 mock 引用）
import * as handlers from '../codeCliAcp';
import * as chatRpcModule from '../../ideAsync/chatRpc';
import * as writeConfigModule from '../codeCli/writeConfig';
import * as runtimeModule from '../codeCli/runtime';

// info mock 引用（对话框模型驱动用例断言）
const writeForProviderMock = writeConfigModule.writeForProvider as jest.Mock;
const resolveProviderConfigMock = runtimeModule.resolveProviderConfig as jest.Mock;

// info mock 存储层形状（宽松于真实模块签名：cliId 字符串直传、测试探针方法）
type ChatRpcMock = {
  readIdeAcpBinding: (threadId: string) => unknown;
  persistIdeAcpBinding: (binding: Record<string, unknown> & { threadId: string }) => void;
  clearIdeAcpBinding: (threadId: string) => void;
  appendIdeAcpUserMessage: (threadId: string, text: string, cliId: string) => string | null;
  appendIdeAcpAssistantMessage: (threadId: string, text: string, cliId: string) => string | null;
  persistDeferredAsyncResultAside: (threadId: string, message: unknown) => void;
  __getMockSnapshotForTest?: () => { messages: Record<string, unknown[]> };
};
const chatRpcMock = chatRpcModule as unknown as ChatRpcMock;

// info 后台开回合链 flush（prompt 即返后让 microtask/macrotask 链跑完再断言）
const flushAsync = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('codeCliAcp handlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    handlers.setAcpServiceForTest(mockService);
    // info 条目/账户数据逐用例重置（防止用例间污染）
    delete mockIdeSnapshot.models;
    mockPlatformAccounts.length = 0;
    // info per-provider 配置块与当前供应商逐用例重置（写盘开关/spawn 副指令用例隔离）
    for (const key of Object.keys(mockCliProviders)) delete mockCliProviders[key];
    for (const key of Object.keys(mockCliCurrent)) delete mockCliCurrent[key];
  });

  // info startSession 缺 threadId → 错误出口
  it('startSession 缺 threadId 返回 errorKind=unknown', async () => {
    const result = await handlers.acpStartSessionHandler({} as never);
    expect(result).toMatchObject({ error: { errorKind: 'unknown' } });
  });

  // info startSession happy path 透传 service（ensure 语义入口）
  it('startSession 透传 service 返回 init', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    const result = await handlers.acpStartSessionHandler({ threadId: 't1', cliId: 'claude-code' } as never);
    expect('acpSessionId' in result ? result.acpSessionId : undefined).toBe('sid-1');
    // info cwd 未传时回落主进程 cwd（第三参始终透传解析后的工作目录）
    expect(mockService.ensureSession).toHaveBeenCalledWith('t1', 'claude-code', process.cwd());
  });

  // info prompt 缺 blocks → 错误出口
  it('prompt 缺 blocks 返回错误', async () => {
    const result = await handlers.acpPromptHandler({ threadId: 't1' } as never);
    expect(result).toMatchObject({ error: { errorKind: 'unknown' } });
  });

  // info prompt 含图片块 → 显式拒绝（首批 text-only）
  it('prompt 非文本块显式拒绝', async () => {
    const result = await handlers.acpPromptHandler({ threadId: 't1', blocks: [{ type: 'image' } as never] });
    expect(result).toMatchObject({ error: { message: '仅支持文本与图片消息' } });
  });

  // info 上一轮结束后到达的后台结果：并入下一条 prompt（不启动隐形轮）并落可见卡片
  it('暂存后台结果并入下一条 prompt 并落可见卡片', async () => {
    const jobs = jest.requireMock('../../../../aiRuntime/ide/chat/ideAsyncJobs') as {
      takeDeferredAsyncResults: jest.Mock;
      restoreDeferredAsyncResults: jest.Mock;
    };
    const buffered = {
      kind: 'async-result',
      text: '后台结果正文',
      jobs: [{ jobId: 'job-1', type: 'bash', status: 'completed', startTime: 1, label: 'sleep 1' }],
    };
    jobs.takeDeferredAsyncResults.mockReturnValueOnce([buffered]);
    (mockService.prompt as jest.Mock).mockResolvedValue(undefined);
    await handlers.acpPromptHandler({ threadId: 't1', blocks: [{ type: 'text', text: 'hi' }] });
    await flushAsync();
    expect(mockService.prompt).toHaveBeenCalledWith('t1', [
      { type: 'text', text: '后台结果正文' },
      { type: 'text', text: 'hi' },
    ]);
    expect(chatRpcMock.persistDeferredAsyncResultAside).toHaveBeenCalledWith('t1', buffered);
  });

  // info T46 换绑解锁：线程已绑定其他 CLI 时允许切换（由 service 关闭旧会话后以新 cliId 重建）
  it('startSession 切换不同 CLI 允许换绑并重建', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    // info 直写持久化绑定（mock 存储层）
    chatRpcMock.persistIdeAcpBinding({ threadId: 't1', cliId: 'claude-code', acpSessionId: 'sid-0', model: null, mode: null, gen: 0, cwd: 'D:\\ws' });
    const result = await handlers.acpStartSessionHandler({ threadId: 't1', cliId: CodeCli.OPEN_CODE } as never);
    expect((result as { error?: unknown }).error).toBeUndefined();
    expect(mockService.ensureSession).toHaveBeenCalled();
    // info 换绑后绑定被新 cliId 覆盖
    expect(chatRpcMock.readIdeAcpBinding('t1')).toMatchObject({ cliId: 'opencode', acpSessionId: 'sid-1' });
  });

  // info T20：startSession 成功后 binding 持久化（sid 固化）
  it('startSession 成功后持久化 binding', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    await handlers.acpStartSessionHandler({ threadId: 't9', cliId: 'claude-code' } as never);
    expect(chatRpcMock.readIdeAcpBinding('t9')).toMatchObject({ threadId: 't9', cliId: 'claude-code', acpSessionId: 'sid-1' });
  });

  // info 对话框模型驱动（写盘型 CLI）：目录 id 解析所选提供商 → 结构化写盘（enable 语义联动 current）
  it('startSession 目录模型驱动写盘型 CLI 执行 writeForProvider', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-m1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    mockCliProviders['opencode'] = { 'prov-1': { modelId: 'prov-1/main-model', config: { detailed: true } } };
    resolveProviderConfigMock.mockResolvedValue({ apiKey: 'sk-1', baseUrl: 'https://api.example.com', model: 'm1', providerName: 'p1' });
    writeForProviderMock.mockResolvedValue({ ok: true });
    const result = await handlers.acpStartSessionHandler({ threadId: 't-m1', cliId: CodeCli.OPEN_CODE, model: 'prov-1/main-model' } as never);
    expect('error' in result ? result.error : undefined).toBeUndefined();
    expect(resolveProviderConfigMock).toHaveBeenCalledWith('prov-1');
    // info 写盘入参契约：所选提供商 + 裸模型 id + 面板 configBlob + enable 语义联动
    expect(writeForProviderMock).toHaveBeenCalledWith(expect.objectContaining({
      toolId: CodeCli.OPEN_CODE,
      providerId: 'prov-1',
      model: 'main-model',
      config: { detailed: true },
      updateCurrent: true,
    }));
    // info 目录 id 不允许裸名下发 setConfigOption（CLI 仅识别自身 config id）
    expect(mockService.setConfig).not.toHaveBeenCalled();
  });

  // info 首批白名单：非 Claude/OpenCode 在模型解析与建连前直接拒绝
  it('startSession 非首批 CLI 返回错误且不启动', async () => {
    const result = await handlers.acpStartSessionHandler({
      threadId: 't-m2',
      cliId: CodeCli.ANTIGRAVITY_CLI,
      model: 'prov-1/main-model',
    } as never);
    expect(result).toMatchObject({ error: { errorKind: 'unknown' } });
    expect(String((result as { error?: { message?: string } }).error?.message)).toContain('暂未开放');
    expect(writeForProviderMock).not.toHaveBeenCalled();
    expect(mockService.ensureSession).not.toHaveBeenCalled();
  });

  // info 对话框模型驱动：目录前缀提供商不可用 → 错误出口且不启动会话（不 spawn）
  it('startSession 提供商不可用返回错误且不 ensureSession', async () => {
    resolveProviderConfigMock.mockResolvedValue(null);
    const result = await handlers.acpStartSessionHandler({ threadId: 't-m3', cliId: CodeCli.OPEN_CODE, model: 'gone/main-model' } as never);
    expect(result).toMatchObject({ error: { errorKind: 'unknown' } });
    expect(String((result as { error?: { message?: string } }).error?.message)).toContain('不可用');
    expect(mockService.ensureSession).not.toHaveBeenCalled();
  });

  // info 默认选中兜底：CLI 上报当前模型与所选不一致时按目录模型 id 匹配会话模型列表后纠正
  it('startSession 默认选中兜底匹配会话模型列表', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-m4', currentModelId: 'other-model',
      models: [{ modelId: 'opencode/main-model', name: 'Main' }, { modelId: 'other', name: 'Other' }],
      modes: [], configOptions: [], authMethods: [],
    });
    resolveProviderConfigMock.mockResolvedValue({ apiKey: 'sk-1', baseUrl: 'https://api.example.com', model: 'm1', providerName: 'p1' });
    writeForProviderMock.mockResolvedValue({ ok: true });
    await handlers.acpStartSessionHandler({ threadId: 't-m4', cliId: CodeCli.OPEN_CODE, model: 'prov-1/main-model' } as never);
    // info 命中以裸模型 id 结尾的 CLI config id，纠正为 CLI 语义模型条目
    expect(mockService.setConfig).toHaveBeenCalledWith('t-m4', { model: 'opencode/main-model' });
  });

  // info 当前模型已包含提供商限定态（providerId:apiModelId）时无需再下发，避免误选到其他带同名前缀的模型
  it('startSession 当前模型已匹配提供商限定模型时跳过 setConfig', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-m6',
      currentModelId: 'yuna-opencode/custom-custom8a:glm-5.3-flash',
      models: [
        { modelId: 'opencode/glm-5.3-flash', name: 'Open' },
        { modelId: 'yuna-opencode/custom-custom8a:glm-5.3-flash', name: 'Yuna' },
      ],
      modes: [], configOptions: [], authMethods: [],
    });
    resolveProviderConfigMock.mockResolvedValue({ apiKey: 'sk-1', baseUrl: 'https://api.example.com', model: 'm1', providerName: 'p1' });
    writeForProviderMock.mockResolvedValue({ ok: true });
    await handlers.acpStartSessionHandler({
      threadId: 't-m6',
      cliId: CodeCli.OPEN_CODE,
      model: 'custom-custom8a/glm-5.3-flash',
    } as never);
    expect(mockService.setConfig).not.toHaveBeenCalled();
  });

  // info 当前模型属于错误提供商时优先选择 providerId:apiModelId 限定条目，而不是同后缀的默认提供商模型
  it('startSession 当前模型提供商不匹配时优先选提供商限定条目', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-m7',
      currentModelId: 'opencode/glm-5.3-flash',
      models: [
        { modelId: 'opencode/glm-5.3-flash', name: 'Open' },
        { modelId: 'yuna-opencode/custom-custom8a:glm-5.3-flash', name: 'Yuna' },
      ],
      modes: [], configOptions: [], authMethods: [],
    });
    resolveProviderConfigMock.mockResolvedValue({ apiKey: 'sk-1', baseUrl: 'https://api.example.com', model: 'm1', providerName: 'p1' });
    writeForProviderMock.mockResolvedValue({ ok: true });
    await handlers.acpStartSessionHandler({
      threadId: 't-m7',
      cliId: CodeCli.OPEN_CODE,
      model: 'custom-custom8a/glm-5.3-flash',
    } as never);
    expect(mockService.setConfig).toHaveBeenCalledWith('t-m7', {
      model: 'yuna-opencode/custom-custom8a:glm-5.3-flash',
    });
  });

  // info 非目录 id（无 / 前缀）沿用既有 setConfig 语义（CLI 配置 id 直传）
  it('startSession 非目录模型 id 沿用既有 setConfig 语义', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-m5', models: [], modes: [], configOptions: [], authMethods: [],
    });
    await handlers.acpStartSessionHandler({ threadId: 't-m5', cliId: CodeCli.CLAUDE_CODE, model: 'legacy-cli-model' } as never);
    expect(mockService.setConfig).toHaveBeenCalledWith('t-m5', { model: 'legacy-cli-model' });
    expect(resolveProviderConfigMock).not.toHaveBeenCalled();
  });

  // info 对话框条目驱动（截图回归）：ocm- 平台分组条目经账户缓存反解 accountId → 写盘型注入账户凭证
  it('startSession ocm- 平台条目驱动写盘型 CLI 注入账户凭证', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-p1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    const accountId = 'custom-cbacea84-a1b6-42f1-a1e9-6fdccf74a5b7';
    mockIdeSnapshot.models = {
      entries: [
        { id: `ocm-${accountId}-deepseek-v4-flash`, providerId: `ocp-${accountId}`, displayName: 'DeepSeek V4 Flash', requestName: 'deepseek-v4-flash' },
      ],
      providers: [{ id: `ocp-${accountId}`, displayName: 'Custom', paradigm: 'openai-compatible' }],
    };
    mockPlatformAccounts.length = 0;
    mockPlatformAccounts.push({
      id: accountId, vendorId: 'custom', label: 'Custom', baseUrl: 'https://api.example.com',
      apiProtocol: 'openai-completions', apiKey: 'sk-1', runtimeKey: 'custom-portal',
    });
    resolveProviderConfigMock.mockResolvedValue({ apiKey: 'sk-1', baseUrl: 'https://api.example.com', model: 'deepseek-v4-flash', providerName: 'Custom' });
    writeForProviderMock.mockResolvedValue({ ok: true });
    const result = await handlers.acpStartSessionHandler({
      threadId: 't-p1', cliId: CodeCli.OPEN_CODE, model: `ocm-${accountId}-deepseek-v4-flash`,
    } as never);
    expect('error' in result ? result.error : undefined).toBeUndefined();
    // info 账户段最长前缀反解 → 平台账户凭证解析
    expect(resolveProviderConfigMock).toHaveBeenCalledWith(accountId);
    expect(writeForProviderMock).toHaveBeenCalledWith(expect.objectContaining({
      toolId: CodeCli.OPEN_CODE,
      providerId: accountId,
      model: 'deepseek-v4-flash',
    }));
    // info 目录条目 id 禁止整串下发 setConfig（CLI 仅识别自身模型 id）
    expect(mockService.setConfig).not.toHaveBeenCalled();
  });

  // info 对话框条目驱动：平台条目 + 写盘型 CLI → writeForProvider 收账户 id + 条目元数据（enable 联动）
  it('startSession 平台条目驱动写盘型 CLI 传账户 id 与条目元数据', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-p2', models: [], modes: [], configOptions: [], authMethods: [],
    });
    const accountId = 'custom-cbacea84-a1b6-42f1-a1e9-6fdccf74a5b7';
    mockIdeSnapshot.models = {
      entries: [
        { id: `ocm-${accountId}-deepseek-v4-flash`, providerId: `ocp-${accountId}`, displayName: 'DeepSeek V4 Flash', requestName: 'deepseek-v4-flash', contextWindowTokens: 131072 },
      ],
      providers: [{ id: `ocp-${accountId}`, displayName: 'Custom', paradigm: 'openai-compatible' }],
    };
    mockPlatformAccounts.length = 0;
    mockPlatformAccounts.push({
      id: accountId, vendorId: 'custom', label: 'Custom', baseUrl: 'https://api.example.com',
      apiProtocol: 'openai-completions', apiKey: 'sk-1', runtimeKey: 'custom-portal',
    });
    mockCliProviders[CodeCli.CLAUDE_CODE] = { [accountId]: { config: { detailed: true } } };
    resolveProviderConfigMock.mockResolvedValue({ apiKey: 'sk-1', baseUrl: 'https://api.example.com', model: 'deepseek-v4-flash', providerName: 'Custom' });
    writeForProviderMock.mockResolvedValue({ ok: true });
    const result = await handlers.acpStartSessionHandler({
      threadId: 't-p2', cliId: CodeCli.CLAUDE_CODE, model: `ocm-${accountId}-deepseek-v4-flash`,
    } as never);
    expect('error' in result ? result.error : undefined).toBeUndefined();
    expect(writeForProviderMock).toHaveBeenCalledWith(expect.objectContaining({
      toolId: CodeCli.CLAUDE_CODE,
      providerId: accountId,
      model: 'deepseek-v4-flash',
      modelMeta: { modelLabel: 'DeepSeek V4 Flash', contextWindow: 131072 },
      updateCurrent: true,
    }));
    expect(mockService.setConfig).not.toHaveBeenCalled();
  });

  // info 对话框条目驱动：本地 provider 条目（uuid id）→ 本地快照凭证 + requestName，不联动面板 current
  it('startSession 本地条目驱动写盘型 CLI 用本地凭证且不联动面板', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-p3', models: [], modes: [], configOptions: [], authMethods: [],
    });
    mockIdeSnapshot.models = {
      entries: [
        { id: 'entry-local-1', providerId: 'prov-local-1', displayName: 'Local Model', requestName: 'local-model', contextWindowTokens: 128000 },
      ],
      providers: [
        { id: 'prov-local-1', displayName: 'Local Prov', paradigm: 'openai-compatible', apiKey: 'sk-local', baseURL: 'https://local.example.com' },
      ],
    };
    mockPlatformAccounts.length = 0;
    writeForProviderMock.mockResolvedValue({ ok: true });
    const result = await handlers.acpStartSessionHandler({
      threadId: 't-p3', cliId: CodeCli.OPEN_CODE, model: 'entry-local-1',
    } as never);
    expect('error' in result ? result.error : undefined).toBeUndefined();
    // info 本地条目不走平台账户解析
    expect(resolveProviderConfigMock).not.toHaveBeenCalled();
    expect(writeForProviderMock).toHaveBeenCalledWith(expect.objectContaining({
      toolId: CodeCli.OPEN_CODE,
      providerId: 'prov-local-1',
      model: 'local-model',
      modelMeta: { modelLabel: 'Local Model', contextWindow: 128000 },
      updateCurrent: false,
    }));
  });

  // info 条目不存在且无 '/' 前缀 → 明确报错（目录 id 失效场景，不再 legacy setConfig 整串下发）
  it('startSession 条目不存在的非目录 id 返回错误且不启动', async () => {
    mockIdeSnapshot.models = { entries: [], providers: [] };
    const result = await handlers.acpStartSessionHandler({
      threadId: 't-p4', cliId: CodeCli.CLAUDE_CODE, model: 'ocm-gone-deepseek-v4-flash',
    } as never);
    expect(result).toMatchObject({ error: { errorKind: 'unknown' } });
    expect(String((result as { error?: { message?: string } }).error?.message)).toContain('模型条目不存在');
    expect(mockService.ensureSession).not.toHaveBeenCalled();
  });

  // info T20：prompt 直发消息落库（binding 元数据进 meta）+ 即返 turnId/msgId
  it('prompt 落库用户消息并即返 turnId/msgId', async () => {
    (mockService.prompt as jest.Mock).mockResolvedValue({ queued: false });
    chatRpcMock.persistIdeAcpBinding({ threadId: 't8', cliId: 'claude-code', acpSessionId: 'sid-1', model: null, mode: null, gen: 0, cwd: 'D:\\ws' });
    const result = await handlers.acpPromptHandler({ threadId: 't8', blocks: [{ type: 'text', text: '你好' }] });
    // info 即返语义：turnId 生成、msgId 为落库消息 id
    expect(result).toMatchObject({ msgId: 'u-1' });
    expect(String((result as { turnId: string }).turnId)).toMatch(/^turn-/);
    const messages = getT8Messages();
    const last = messages[messages.length - 1] as { role: string; content: string; meta?: { codecliAcp?: { cliId: string } } };
    expect(last).toMatchObject({ role: 'user', content: '你好' });
    expect(last.meta?.codecliAcp).toEqual({ cliId: 'claude-code' });
    // info 后台开回合：flush 后 prompt 被调
    await flushAsync();
    expect(mockService.prompt).toHaveBeenCalledWith('t8', [{ type: 'text', text: '你好' }]);
  });

  // info T20：closeSession 清除绑定
  it('close 清除线程绑定', async () => {
    (mockService as unknown as { closeSession: jest.Mock }).closeSession = jest.fn().mockResolvedValue(undefined);
    chatRpcMock.persistIdeAcpBinding({ threadId: 't7', cliId: 'claude-code', acpSessionId: 'sid-1', model: null, mode: null, gen: 0, cwd: 'D:\\ws' });
    await handlers.acpCloseHandler({ threadId: 't7' });
    expect(chatRpcMock.readIdeAcpBinding('t7')).toBeNull();
  });

  // info HTTP 通道入参解包：requestBody.body 携带真实入参（nodeServer registerRouter 统一形状）
  it('HTTP 通道 requestBody.body 解包 start-session', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    const result = await handlers.acpStartSessionHandler({
      requestBody: { body: { threadId: 't-http', cliId: 'opencode', cwd: process.cwd() } },
    } as never);
    expect('acpSessionId' in result ? result.acpSessionId : undefined).toBe('sid-1');
    expect(mockService.ensureSession).toHaveBeenCalledWith('t-http', 'opencode', process.cwd());
  });

  // info HTTP 通道 prompt 解包
  it('HTTP 通道 requestBody.body 解包 prompt', async () => {
    (mockService.prompt as jest.Mock).mockResolvedValue({ queued: false });
    const result = await handlers.acpPromptHandler({
      requestBody: { body: { threadId: 't1', blocks: [{ type: 'text', text: 'hi' }] } },
    } as never);
    expect(result).toMatchObject({ turnId: expect.any(String), msgId: expect.any(String) });
    await flushAsync();
    expect(mockService.prompt).toHaveBeenCalledWith('t1', [{ type: 'text', text: 'hi' }]);
  });

  // info 发送兜底 ensure：无会话报错且回读持久化 binding 存在时后台自动重建再发
  it('prompt 无会话时兜底 ensure 重建并重发', async () => {
    const noSession = new AcpServiceError('unknown', 'no acp session for thread t9');
    (mockService.prompt as jest.Mock)
      .mockRejectedValueOnce(noSession)
      .mockResolvedValueOnce({ queued: false });
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-new', models: [], modes: [], configOptions: [], authMethods: [],
    });
    chatRpcMock.persistIdeAcpBinding({ threadId: 't9', cliId: 'opencode', acpSessionId: 'sid-old', model: null, mode: null, gen: 1, cwd: 'D:\\ws' });
    const result = await handlers.acpPromptHandler({ threadId: 't9', blocks: [{ type: 'text', text: 'hi' }] });
    expect(result).toMatchObject({ turnId: expect.any(String) });
    // info 后台链：flush 后 ensure 重建 + 重发完成
    await flushAsync();
    await flushAsync();
    expect(mockService.ensureSession).toHaveBeenCalledWith('t9', 'opencode');
    expect(mockService.prompt).toHaveBeenCalledTimes(2);
  });

  // info 发送兜底 ensure：无会话且无持久化绑定时后台链静默失败（不 ensure，响应仍即返 turnId）
  it('prompt 无会话且无绑定时后台链静默失败', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const noSession = new AcpServiceError('unknown', 'no acp session for thread t7');
    (mockService.prompt as jest.Mock).mockRejectedValue(noSession);
    const result = await handlers.acpPromptHandler({ threadId: 't7', blocks: [{ type: 'text', text: 'hi' }] });
    expect(result).toMatchObject({ turnId: expect.any(String) });
    await flushAsync();
    expect(mockService.ensureSession).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  // info HTTP 通道 stop/config/permission/state/close 全路由解包（抽样校验）
  it('HTTP 通道解包 stop 与 close', async () => {
    (mockService as unknown as { stopTurn: jest.Mock }).stopTurn = jest.fn();
    (mockService as unknown as { closeSession: jest.Mock }).closeSession = jest.fn().mockResolvedValue(undefined);
    await handlers.acpStopHandler({ requestBody: { body: { threadId: 't1' } } } as never);
    expect((mockService as unknown as { stopTurn: jest.Mock }).stopTurn).toHaveBeenCalledWith('t1');
    await handlers.acpCloseHandler({ requestBody: { body: { threadId: 't1' } } } as never);
    expect(chatRpcMock.readIdeAcpBinding('t1')).toBeNull();
  });

  // info 安装态分支：托管安装产 envMode 缺省（隔离合成），系统安装产 envMode=system（保留 ambient mise）
  it('getSpawnSpec 安装态产出 envMode（installed → 无键 / installed-system → system）', async () => {
    const managed = await handlers.getSpawnSpecForTest(CodeCli.OPEN_CODE);
    expect(managed.envMode).toBeUndefined();
    expect(managed.env.MISE_DATA_DIR).toBeDefined();
    mockInstallStatus[CodeCli.OPEN_CODE] = 'installed-system';
    const system = await handlers.getSpawnSpecForTest(CodeCli.OPEN_CODE);
    expect(system.envMode).toBe('system');
    expect(system.env.MISE_DATA_DIR).toBeUndefined();
    mockInstallStatus[CodeCli.OPEN_CODE] = 'installed';
  });

  // info 启动能力开关（多模态/1M 上下文）在 ACP 写盘链路的应用：providerConfig 开关覆盖条目元数据
  it('startSession 写盘应用 providerConfig 能力开关（supportsImage + maxContext）', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-cap1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    // info 当前供应商显式开两个开关（131072 窗口应抬升到 1M，多模态应为 true）
    mockCliProviders[CodeCli.OPEN_CODE] = {
      'prov-cap': { config: {}, supportsImage: true, maxContext: true },
    };
    mockCliCurrent[CodeCli.OPEN_CODE] = 'prov-cap';
    writeForProviderMock.mockResolvedValue({ ok: true });
    mockIdeSnapshot.models = {
      entries: [
        { id: 'entry-cap-1', providerId: 'prov-cap', displayName: 'Cap Model', requestName: 'cap-model', contextWindowTokens: 131072 },
      ],
      providers: [
        { id: 'prov-cap', displayName: 'Local', paradigm: 'openai-compatible', apiKey: 'sk-cap', baseURL: 'https://local.example.com' },
      ],
    };
    const result = await handlers.acpStartSessionHandler({
      threadId: 't-cap1', cliId: CodeCli.OPEN_CODE, model: 'entry-cap-1',
    } as never);
    expect('error' in result ? result.error : undefined).toBeUndefined();
    // info 写盘元数据：窗口取 max(目录, 1M)，多模态以开关值为准
    expect(writeForProviderMock).toHaveBeenCalledWith(expect.objectContaining({
      modelMeta: { modelLabel: 'Cap Model', contextWindow: 1_000_000, supportsImage: true },
    }));
  });

  // info ACP 启动副指令：native 形态（CLI 本体进程）拼进 spawn args（与面板/终端统一携带）
  it('getSpawnSpec native 形态追加启动副指令', async () => {
    mockCliProviders[CodeCli.OPEN_CODE] = { 'prov-spawn': { parameters: '--auto' } };
    mockCliCurrent[CodeCli.OPEN_CODE] = 'prov-spawn';
    const spec = await handlers.getSpawnSpecForTest(CodeCli.OPEN_CODE);
    // info opencode native 形态：acp 子命令之后追加副指令（whitespace 分词）
    expect(spec.args).toEqual(['acp', '--auto']);
  });

  // info Claude 自定义模型名注入 ANTHROPIC_CUSTOM_MODEL_OPTION，避免 adapter 对未知模型发起 5s 探针校验
  it('getSpawnSpec Claude 自定义模型注入 custom model option', async () => {
    mockCliProviders[CodeCli.CLAUDE_CODE] = { 'prov-env': {} };
    mockCliCurrent[CodeCli.CLAUDE_CODE] = 'prov-env';
    (runtimeModule.resolveToolProvider as jest.Mock).mockResolvedValueOnce({
      apiKey: 'sk-env',
      baseUrl: 'http://127.0.0.1:23333',
      model: 'custom-custom8a:glm-5.3-flash',
      providerName: 'Yuna',
    });
    const spec = await handlers.getSpawnSpecForTest(CodeCli.CLAUDE_CODE);
    expect(spec.env.ANTHROPIC_MODEL).toBe('custom-custom8a:glm-5.3-flash');
    expect(spec.env.ANTHROPIC_CUSTOM_MODEL_OPTION).toBe('custom-custom8a:glm-5.3-flash');
  });

  // info ACP 启动副指令：adapter 形态（协议桥接二进制）不追加，避免 CLI 私有 flag 被桥接器拒参
  it('getSpawnSpec adapter 形态不追加启动副指令', async () => {
    mockCliProviders[CodeCli.CLAUDE_CODE] = { 'prov-spawn': { parameters: '--auto' } };
    mockCliCurrent[CodeCli.CLAUDE_CODE] = 'prov-spawn';
    const spec = await handlers.getSpawnSpecForTest(CodeCli.CLAUDE_CODE);
    // info claude adapter 形态：args 保持原样（桥接器进程不接收 CLI 私有 flag）
    expect(spec.args).toEqual([]);
  });

  // info ACP 启动副指令：不安全字符与启动器同源拒绝（spawn 构建直接失败）
  it('getSpawnSpec 副指令不安全时拒绝构建', async () => {
    mockCliProviders[CodeCli.OPEN_CODE] = {
      'prov-spawn': { parameters: '--print; rm -rf /' },
    };
    mockCliCurrent[CodeCli.OPEN_CODE] = 'prov-spawn';
    await expect(handlers.getSpawnSpecForTest(CodeCli.OPEN_CODE)).rejects.toThrow(
      '启动参数包含不安全字符',
    );
  });
});

// info 读取 mock chatRpc 中 t8 线程消息（落库断言用）
function getT8Messages(): unknown[] {
  const snapshot = chatRpcMock.__getMockSnapshotForTest?.();
  return snapshot?.messages['t8'] ?? [];
}

  // info 图片引用按工作区 cwd 读取并转 base64 wire block
  it('prompt 图片路径转为 base64 图片块', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = require('node:fs') as typeof import('node:fs');
    const { tmpdir } = require('node:os') as typeof import('node:os');
    const { join } = require('node:path') as typeof import('node:path');
    const root = mkdtempSync(join(tmpdir(), 'acp-img-'));
    try {
      writeFileSync(join(root, 'pixel.png'), Buffer.from([1, 2, 3, 4]));
      mockBindingByThread.set('t-img', {
        threadId: 't-img',
        cliId: 'opencode',
        acpSessionId: 'sid-img',
        model: null,
        mode: null,
        gen: 0,
        cwd: root,
      });
      (mockService.prompt as jest.Mock).mockResolvedValue({ queued: false });
      const result = await handlers.acpPromptHandler({
        threadId: 't-img',
        blocks: [
          { type: 'text', text: '看图' },
          { type: 'image', path: 'pixel.png', mimeType: 'image/png' },
        ],
      });
      expect((result as { error?: unknown }).error).toBeUndefined();
      await flushAsync();
      expect(mockService.prompt).toHaveBeenCalledWith('t-img', [
        { type: 'text', text: '看图' },
        { type: 'image', mimeType: 'image/png', data: Buffer.from([1, 2, 3, 4]).toString('base64') },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

