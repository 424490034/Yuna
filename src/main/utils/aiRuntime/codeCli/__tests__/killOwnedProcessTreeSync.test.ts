/** @jest-environment node */
// info 托管进程树同步回收单测：Windows 树杀与 POSIX 进程组信号

jest.mock('node:child_process', () => ({
  execFileSync: jest.fn(),
}));

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { killOwnedProcessTreeSync } from '../killOwnedProcessTreeSync';

const mockedExecFileSync = jest.mocked(execFileSync);
const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
const expectedTaskkill = path.win32.join(
  process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows',
  'System32',
  'taskkill.exe',
);

/** 覆盖测试进程平台（用例结束由 afterEach 还原） */
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

beforeEach(() => {
  mockedExecFileSync.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
  if (originalPlatform) {
    Object.defineProperty(process, 'platform', originalPlatform);
  }
});

describe('killOwnedProcessTreeSync', () => {
  it('Windows 使用 taskkill /T /F 同步回收整棵进程树', () => {
    setPlatform('win32');
    const killSpy = jest.spyOn(process, 'kill').mockReturnValue(true);

    killOwnedProcessTreeSync(4321);

    expect(mockedExecFileSync).toHaveBeenCalledWith(
      expectedTaskkill,
      ['/PID', '4321', '/T', '/F'],
      { windowsHide: true, stdio: 'ignore', timeout: 3000 },
    );
    expect(killSpy).not.toHaveBeenCalled();
  });

  it('Windows taskkill 失败时不抛错', () => {
    setPlatform('win32');
    mockedExecFileSync.mockImplementation(() => {
      throw new Error('taskkill failed');
    });

    expect(() => killOwnedProcessTreeSync(4321)).not.toThrow();
  });

  it('POSIX 优先向独立进程组发 SIGTERM', () => {
    setPlatform('linux');
    const killSpy = jest.spyOn(process, 'kill').mockReturnValue(true);

    killOwnedProcessTreeSync(4321);

    expect(killSpy).toHaveBeenCalledTimes(1);
    expect(killSpy).toHaveBeenCalledWith(-4321, 'SIGTERM');
  });

  it('POSIX 进程组信号失败后回落直接终止根进程', () => {
    setPlatform('linux');
    const killSpy = jest.spyOn(process, 'kill').mockImplementation((pid) => {
      if (pid === -4321) {
        throw Object.assign(new Error('no such process group'), { code: 'ESRCH' });
      }
      return true;
    });

    killOwnedProcessTreeSync(4321);

    expect(killSpy.mock.calls).toEqual([
      [-4321, 'SIGTERM'],
      [4321, 'SIGTERM'],
    ]);
  });

  it('POSIX 根进程也已退出时不抛错', () => {
    setPlatform('linux');
    jest.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
    });

    expect(() => killOwnedProcessTreeSync(4321)).not.toThrow();
  });
});
