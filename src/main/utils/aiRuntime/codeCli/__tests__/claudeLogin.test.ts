// info Claude 登录状态探测测试（三平台分支，mock fs 与 child_process）

import { checkClaudeLogin } from '../claudeLogin';
import { existsSync as fsExistsSync } from 'fs';
import { exec as cpExec } from 'child_process';

// info 隔离 mcp/transport 传递依赖（其加载链会拉入 MCP 内置注册表与 knex 数据库层，测试无需真实实现）
jest.mock('../../../shellEnv', () => ({
  getShellEnv: jest.fn(async () => ({})),
}));
// info mock fs 存在性探测（保留真实实现其余 API，避免依赖链在模块加载期 promisify(undefined) 崩溃）
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  existsSync: jest.fn(),
}));
// info mock 命令执行（mac Keychain 探测，保留真实实现其余 API）
jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  exec: jest.fn(),
}));

// info mock 句柄
const fsMock = fsExistsSync as unknown as jest.Mock;
const execMock = cpExec as unknown as jest.Mock;
// info 原始 platform 描述符（describeEach 分支前保存）
const platformDesc = Object.getOwnPropertyDescriptor(process, 'platform');

// info 测试后恢复 platform
afterEach(() => {
  if (platformDesc) Object.defineProperty(process, 'platform', platformDesc);
  jest.clearAllMocks();
});

// info 覆盖 platform 工具
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform });
}

describe('checkClaudeLogin', () => {
  it('win：credentials.json 存在时 loggedIn 为 true', async () => {
    setPlatform('win32');
    fsMock.mockReturnValue(true);
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(true);
    expect(result.source).toBe('file');
  });

  it('win：credentials.json 不存在时 loggedIn 为 false', async () => {
    setPlatform('win32');
    fsMock.mockReturnValue(false);
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(false);
    expect(result.source).toBe('file');
  });

  it('linux：credentials.json 存在时 loggedIn 为 true', async () => {
    setPlatform('linux');
    fsMock.mockReturnValue(true);
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(true);
    expect(result.source).toBe('file');
  });

  it('mac：Keychain 退出码 0 → loggedIn 为 true', async () => {
    setPlatform('darwin');
    execMock.mockImplementation(
      (_cmd: string, _opts: unknown, cb: (e: Error | null) => void) => {
        cb(null);
      },
    );
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(true);
    expect(result.source).toBe('keychain');
  });

  it('mac：Keychain 退出码非 0 → loggedIn 为 false', async () => {
    setPlatform('darwin');
    execMock.mockImplementation(
      (_cmd: string, _opts: unknown, cb: (e: Error | null) => void) => {
        cb(new Error('not found'));
      },
    );
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(false);
    expect(result.source).toBe('keychain');
  });

  // info 并发去重：面板与诊断同时探测时只起一个子进程
  it('无 signal 的并发探测合并为一次执行', async () => {
    setPlatform('darwin');
    // info 用对象承载延迟回调：闭包内赋值不会被 TS 控制流分析收窄为恒 null
    const pending: { release?: () => void } = {};
    execMock.mockImplementation(
      (_cmd: string, _opts: unknown, cb: (e: Error | null) => void) => {
        pending.release = () => cb(null);
      },
    );
    const first = checkClaudeLogin();
    const second = checkClaudeLogin();
    // info 首个探测未完成前不应再起子进程
    expect(execMock).toHaveBeenCalledTimes(1);
    pending.release?.();
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual({ loggedIn: true, source: 'keychain' });
    expect(b).toEqual(a);
    expect(execMock).toHaveBeenCalledTimes(1);
  });

  // info 可中止调用不并入共享请求：各自独立执行并透传 signal
  it('带 signal 的调用独立执行并透传 signal', async () => {
    setPlatform('darwin');
    execMock.mockImplementation(
      (_cmd: string, _opts: unknown, cb: (e: Error | null) => void) => {
        cb(null);
      },
    );
    const controller = new AbortController();
    const shared = checkClaudeLogin();
    const abortable = checkClaudeLogin({ signal: controller.signal });
    await Promise.all([shared, abortable]);
    expect(execMock).toHaveBeenCalledTimes(2);
    const abortableCall = execMock.mock.calls.find(
      (call) => (call[1] as { signal?: AbortSignal }).signal === controller.signal,
    );
    expect(abortableCall).toBeDefined();
  });
});
