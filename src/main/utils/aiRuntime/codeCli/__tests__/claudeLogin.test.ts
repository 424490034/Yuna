// info Claude 登录状态探测测试（三平台分支，mock fs 与 child_process）

import { checkClaudeLogin } from '../claudeLogin';
import { existsSync as fsExistsSync } from 'fs';
import { exec as cpExec } from 'child_process';

// info 隔离 mcp/transport 传递依赖（其加载链会拉起 MCP 内置注册表与 knex 数据库层，测试无需真实实现）
jest.mock('../../mcp/transport', () => ({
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
  it('win：.credentials.json 存在时 loggedIn 为 true', async () => {
    setPlatform('win32');
    fsMock.mockReturnValue(true);
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(true);
    expect(result.source).toBe('file');
  });

  it('win：.credentials.json 不存在时 loggedIn 为 false', async () => {
    setPlatform('win32');
    fsMock.mockReturnValue(false);
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(false);
    expect(result.source).toBe('file');
  });

  it('linux：.credentials.json 存在时 loggedIn 为 true', async () => {
    setPlatform('linux');
    fsMock.mockReturnValue(true);
    const result = await checkClaudeLogin();
    expect(result.loggedIn).toBe(true);
    expect(result.source).toBe('file');
  });

  it('mac：Keychain 退出码 0 时 loggedIn 为 true', async () => {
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

  it('mac：Keychain 退出码非 0 时 loggedIn 为 false', async () => {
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
});
