/**
 * terminalRpc 测试 — 终端三动作分发（sessionRespondToPrompt / sessionBuffer / sessionInfo）
 */

// info mock 终端会话服务：单测仅验证 RPC 分发与载荷透传，PTY 守卫细节由 service 层自身覆盖
jest.mock('../../../../aiRuntime/ide/terminal/terminalSessionService', () => ({
  respondToTerminalSessionAuthPrompt: jest.fn(),
  getTerminalBuffer: jest.fn(),
  getTerminalSession: jest.fn(),
  getTerminalSessionScope: jest.fn(),
  createTerminalSession: jest.fn(),
  listTerminalSessions: jest.fn(() => []),
  writeTerminalSession: jest.fn(() => false),
  resizeTerminalSession: jest.fn(() => false),
  killTerminalSession: jest.fn(() => false),
}));

// info 隔离其余延迟加载依赖：避免拉入 electron / ssh2 / 窗口工厂等运行时
jest.mock('../../../../aiRuntime/ide/terminal/terminalSftpService', () => ({}));
jest.mock('../../../../aiRuntime/ide/terminal/terminalProfileSecrets', () => ({}));
jest.mock('../../../../aiRuntime/ide/terminal/terminalBuiltinProfiles', () => ({}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(),
}));

import terminalRpcHandler from '../terminalRpc';
import {
  respondToTerminalSessionAuthPrompt,
  getTerminalBuffer,
  getTerminalSession,
  getTerminalSessionScope,
  createTerminalSession,
  killTerminalSession,
} from '../../../../aiRuntime/ide/terminal/terminalSessionService';
import { getYunaWindowById } from '../../../../routerWin/ide/yunaAppWindow';
import { workspaceStore } from '../workspaceSnapshot';
import { registerWindowRoot, unregisterWindowRoot } from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';

/** 认证提示写入 mock（按具体函数类型收窄，规避宽泛 Mock 类型） */
const mockRespondToPrompt = respondToTerminalSessionAuthPrompt as jest.MockedFunction<
  typeof respondToTerminalSessionAuthPrompt
>;

/** 缓冲切片读取 mock */
const mockGetBuffer = getTerminalBuffer as jest.MockedFunction<typeof getTerminalBuffer>;

/** 会话信息读取 mock */
const mockGetSession = getTerminalSession as jest.MockedFunction<typeof getTerminalSession>;

/** 构造 RPC 入参（LogicFuncProps 最小形状） */
function makeProps(body: Record<string, unknown>): Parameters<typeof terminalRpcHandler>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof terminalRpcHandler>[0];
}

/** 构造带动作的请求体（固定调用方窗口身份） */
function makeBody(action: string, args: unknown[]): Record<string, unknown> {
  return { action, args, yunaWinId: 'win-1' };
}

/** 会话归属读取 mock（默认返回调用窗口 win-1 可见的窗口会话） */
const mockGetScope = getTerminalSessionScope as jest.MockedFunction<typeof getTerminalSessionScope>;

beforeEach(() => {
  mockRespondToPrompt.mockReset();
  mockGetBuffer.mockReset();
  mockGetSession.mockReset();
  mockGetScope.mockReset();
  // info 缺省归属可见（win-1 的窗口会话），归属拦截由专用用例覆盖
  mockGetScope.mockReturnValue({ origin: 'window', ownerWinId: 'win-1' });
});

describe('terminalRpc 归属校验（可见即可操作语义）', () => {
  it('sessionKill：不可见会话诚实失败返回 session-forbidden', async () => {
    mockGetScope.mockReturnValue({ origin: 'window', ownerWinId: 'win-other' });
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionKill', ['t-other'])));
    expect(resp).toEqual({ ok: false, error: 'session-forbidden' });
  });

  it('sessionWrite：不可见会话诚实失败返回 session-forbidden', async () => {
    mockGetScope.mockReturnValue({ origin: 'window', ownerWinId: null });
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionWrite', ['t-ghost', 'ls\r'])));
    expect(resp).toEqual({ ok: false, error: 'session-forbidden' });
  });

  it('agent 会话（origin=agent）对任意窗口可见可操作', async () => {
    mockGetScope.mockReturnValue({ origin: 'agent', ownerWinId: 'win-agent' });
    (killTerminalSession as jest.Mock).mockReturnValueOnce(true);
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionKill', ['t-agent'])));
    expect(resp).toEqual({ ok: true });
  });

  it('sessionList：按调用窗口过滤（透传 ownerWinId 过滤参数）', async () => {
    const listTerminalSessions = (await import(
      '../../../../aiRuntime/ide/terminal/terminalSessionService'
    )).listTerminalSessions as jest.Mock;
    listTerminalSessions.mockReturnValueOnce([]);
    await terminalRpcHandler(makeProps(makeBody('sessionList', [])));
    expect(listTerminalSessions).toHaveBeenCalledWith({ ownerWinId: 'win-1' });
  });

  it('sessionSubscribe：不可见会话拦截订阅返回 session-forbidden', async () => {
    // info 窗口定位先于归属校验：需命中调用窗口后再触发拦截
    (getYunaWindowById as jest.Mock).mockReturnValueOnce({ webContents: {} });
    mockGetScope.mockReturnValue({ origin: 'window', ownerWinId: 'win-other' });
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionSubscribe', ['t-other'])));
    expect(resp).toEqual({ ok: false, error: 'session-forbidden' });
  });
});

describe('terminalRpc 终端三动作', () => {
  it('sessionRespondToPrompt：透传 id/text 并回传服务层结果', async () => {
    mockRespondToPrompt.mockReturnValue(true);
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionRespondToPrompt', ['t1', 'pw\r'])));
    expect(mockRespondToPrompt).toHaveBeenCalledWith('t1', 'pw\r');
    expect(resp).toEqual({ ok: true });
  });

  it('sessionRespondToPrompt：无挂起提示时诚实失败', async () => {
    mockRespondToPrompt.mockReturnValue(false);
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionRespondToPrompt', ['t1', 'pw\r'])));
    expect(resp).toEqual({ ok: false });
  });

  it('sessionBuffer：透传 id/maxBytes 并回传缓冲切片', async () => {
    const slice = {
      id: 't1',
      content: 'out',
      seq: 3,
      alive: true,
      exitCode: null,
      bufferBytes: 3,
      authPrompt: null,
    };
    mockGetBuffer.mockReturnValue(slice);
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionBuffer', ['t1', 4096])));
    expect(mockGetBuffer).toHaveBeenCalledWith('t1', 4096);
    expect(resp).toEqual({ ok: true, slice });
  });

  it('sessionBuffer：缺省 maxBytes 传 undefined，会话不存在时 slice 为 null', async () => {
    mockGetBuffer.mockReturnValue(null);
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionBuffer', ['ghost'])));
    expect(mockGetBuffer).toHaveBeenCalledWith('ghost', undefined);
    expect(resp).toEqual({ ok: true, slice: null });
  });

  it('sessionInfo：按 id 返回会话信息', async () => {
    const session = {
      id: 't1',
      title: '终端 1',
      cwd: '/mock',
      shell: 'local',
      cols: 80,
      rows: 24,
      alive: true,
      bufferBytes: 0,
      createdAt: 1,
      pid: 1234,
      origin: 'window' as const,
      ownerWinId: 'win-1',
      phase: 'running' as const,
    };
    mockGetSession.mockReturnValue(session);
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionInfo', ['t1'])));
    expect(mockGetSession).toHaveBeenCalledWith('t1');
    expect(resp).toEqual({ ok: true, session });
  });

  it('sessionInfo：会话不存在时 session 为 null', async () => {
    mockGetSession.mockReturnValue(null);
    const resp = await terminalRpcHandler(makeProps(makeBody('sessionInfo', ['ghost'])));
    expect(resp).toEqual({ ok: true, session: null });
  });
});

/** sessionCreate cwd 语义（含参考项目根绝对路径直通；PTY 创建由 service 层自身覆盖） */
describe('terminalRpc sessionCreate cwd 解析', () => {
  const MAIN_ROOT = 'D:\\work\\main-project';

  beforeEach(() => {
    (createTerminalSession as jest.Mock).mockReset();
    (createTerminalSession as jest.Mock).mockReturnValue({ id: 't1', title: '终端 1' });
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: MAIN_ROOT,
      recents: [MAIN_ROOT],
      refsByProject: {},
      untitledConfigPath: null,
    });
    // info 窗口级工作区：登记调用窗口根（cwd 解析按窗口根，未登记按空工作区处理）
    registerWindowRoot('win-1', MAIN_ROOT);
  });

  afterEach(() => {
    unregisterWindowRoot('win-1');
    workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  });

  it('参考项目根绝对路径 cwd 直通（不拼接主根）', async () => {
    const refCwd = 'D:\\code\\vscode-main\\src';
    await terminalRpcHandler(makeProps(makeBody('sessionCreate', [{ cwd: refCwd }])));
    expect(createTerminalSession).toHaveBeenCalledWith(expect.objectContaining({ cwd: refCwd }));
  });

  it('相对 cwd 拼接主项目根（现有语义保护）', async () => {
    await terminalRpcHandler(makeProps(makeBody('sessionCreate', [{ cwd: 'src' }])));
    expect(createTerminalSession).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: `${MAIN_ROOT}\\src` }),
    );
  });

  it('空 cwd 缺省主项目根', async () => {
    await terminalRpcHandler(makeProps(makeBody('sessionCreate', [{}])));
    expect(createTerminalSession).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: MAIN_ROOT }),
    );
  });

  it('SSH 会话不做本地 cwd 解析', async () => {
    await terminalRpcHandler(
      makeProps(makeBody('sessionCreate', [{ shell: 'ssh.exe', cwd: 'relative/x' }])),
    );
    expect(createTerminalSession).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: 'relative/x' }),
    );
  });

  it('未登记窗口根（独立终端窗口）显式绝对 cwd 仍直通生效', async () => {
    // info 独立终端窗口不持有窗口根，其 cwd 由打开方以绝对路径注入，须原样生效
    unregisterWindowRoot('win-1');
    const openedCwd = 'D:\\work\\caller-project';
    await terminalRpcHandler(makeProps(makeBody('sessionCreate', [{ cwd: openedCwd }])));
    expect(createTerminalSession).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: openedCwd }),
    );
  });

  it('未登记窗口根且未提供 cwd 时不注入 cwd（窗口级隔离，不回落全局快照）', async () => {
    unregisterWindowRoot('win-1');
    await terminalRpcHandler(makeProps(makeBody('sessionCreate', [{}])));
    const created = (createTerminalSession as jest.Mock).mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect('cwd' in created).toBe(false);
  });
});
