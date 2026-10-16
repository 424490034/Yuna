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
jest.mock('../../../store/ai/binaryPreference', () => ({
  BinaryPreferenceStore: {
    getToolStates: async () => ({
      'opencode': { installStatus: mockInstallStatus['opencode'] ?? 'installed' },
    }),
    setAcpEnabled: async () => undefined,
  },
}));

// info 被测模块与被 mock 的存储层（jest.mock 提升后 import 拿到 mock 引用）
import * as handlers from '../codeCliAcp';
import * as chatRpcModule from '../../ideAsync/chatRpc';

// info mock 存储层形状（宽松于真实模块签名：cliId 字符串直传、测试探针方法）
type ChatRpcMock = {
  readIdeAcpBinding: (threadId: string) => unknown;
  persistIdeAcpBinding: (binding: Record<string, unknown> & { threadId: string }) => void;
  clearIdeAcpBinding: (threadId: string) => void;
  appendIdeAcpUserMessage: (threadId: string, text: string, cliId: string) => string | null;
  appendIdeAcpAssistantMessage: (threadId: string, text: string, cliId: string) => string | null;
  __getMockSnapshotForTest?: () => { messages: Record<string, unknown[]> };
};
const chatRpcMock = chatRpcModule as unknown as ChatRpcMock;

// info 后台开回合链 flush（prompt 即返后让 microtask/macrotask 链跑完再断言）
const flushAsync = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('codeCliAcp handlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    handlers.setAcpServiceForTest(mockService);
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
    expect(result).toMatchObject({ error: { message: '仅支持文本消息' } });
  });

  // info T46 换绑解锁：线程已绑定其他 CLI 时允许切换（由 service 关闭旧会话后以新 cliId 重建）
  it('startSession 切换不同 CLI 允许换绑并重建', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    // info 直写持久化绑定（mock 存储层）
    chatRpcMock.persistIdeAcpBinding({ threadId: 't1', cliId: 'claude-code', acpSessionId: 'sid-0', model: null, mode: null, gen: 0, cwd: 'D:\\ws' });
    const result = await handlers.acpStartSessionHandler({ threadId: 't1', cliId: 'qwen-code' } as never);
    expect((result as { error?: unknown }).error).toBeUndefined();
    expect(mockService.ensureSession).toHaveBeenCalled();
    // info 换绑后绑定被新 cliId 覆盖
    expect(chatRpcMock.readIdeAcpBinding('t1')).toMatchObject({ cliId: 'qwen-code', acpSessionId: 'sid-1' });
  });

  // info T20：startSession 成功后 binding 持久化（sid 固化）
  it('startSession 成功后持久化 binding', async () => {
    (mockService.ensureSession as jest.Mock).mockResolvedValue({
      acpSessionId: 'sid-1', models: [], modes: [], configOptions: [], authMethods: [],
    });
    await handlers.acpStartSessionHandler({ threadId: 't9', cliId: 'claude-code' } as never);
    expect(chatRpcMock.readIdeAcpBinding('t9')).toMatchObject({ threadId: 't9', cliId: 'claude-code', acpSessionId: 'sid-1' });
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
});

// info 读取 mock chatRpc 中 t8 线程消息（落库断言用）
function getT8Messages(): unknown[] {
  const snapshot = chatRpcMock.__getMockSnapshotForTest?.();
  return snapshot?.messages['t8'] ?? [];
}
