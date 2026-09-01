// info 进程占用检测测试（win32 tasklist 解析 + 非 win32 直通）

import { execFile } from 'node:child_process';

jest.mock('node:child_process', () => ({
  execFile: jest.fn(),
}));

import { findRunningPids } from '../processLock';

const mockedExecFile = execFile as unknown as jest.Mock;

// info 切换平台 mock（保留原值恢复）
function withPlatform(platform: NodeJS.Platform, fn: () => Promise<void>): Promise<void> {
  return (async () => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: platform });
    try {
      await fn();
    } finally {
      if (original) Object.defineProperty(process, 'platform', original);
    }
  })();
}

// info 模拟 execFile 异步回调风格（promisify 后返回 { stdout }；真实签名第四位为回调，第三位为 options）
function fakeTasklist(stdout: string, error?: Error): void {
  mockedExecFile.mockImplementation(
    (_cmd: string, _args: string[], _opts: unknown, cb: (err: Error | null, out: { stdout: string }) => void) => {
      if (error) cb(error, { stdout: '' });
      else cb(null, { stdout });
    },
  );
}

describe('findRunningPids', () => {
  beforeEach(() => {
    mockedExecFile.mockReset();
  });

  it('win32：解析 tasklist CSV 的 PID 列', async () => {
    await withPlatform('win32', async () => {
      fakeTasklist('"agy.exe","14424","Console","1","123,456 K"\r\n"agy.exe","75544","Console","1","9,876 K"\r\n');
      await expect(findRunningPids('agy')).resolves.toEqual([14424, 75544]);
      // info /FI 过滤值独立传参（Node 自动为含空格值加引号）
      const args = mockedExecFile.mock.calls[0][1] as string[];
      const fiIndex = args.indexOf('/FI');
      expect(fiIndex).toBeGreaterThanOrEqual(0);
      expect(args[fiIndex + 1]).toBe('IMAGENAME eq agy.exe');
    });
  });

  it('win32：无运行进程（INFO 提示）返回空数组', async () => {
    await withPlatform('win32', async () => {
      fakeTasklist('INFO: No tasks are running which match the specified criteria.\n');
      await expect(findRunningPids('agy')).resolves.toEqual([]);
    });
  });

  it('win32：tasklist 执行失败时 fail-open 返回空数组（不阻断业务操作）', async () => {
    await withPlatform('win32', async () => {
      fakeTasklist('', new Error('tasklist crashed'));
      await expect(findRunningPids('agy')).resolves.toEqual([]);
    });
  });

  it('win32：输入名已带 .exe 时不重复补后缀', async () => {
    await withPlatform('win32', async () => {
      fakeTasklist('');
      await findRunningPids('agy.exe');
      const args = mockedExecFile.mock.calls[0][1] as string[];
      const fiIndex = args.indexOf('/FI');
      expect(args[fiIndex + 1]).toBe('IMAGENAME eq agy.exe');
    });
  });

  it('非 win32：不检测直接返回空数组（POSIX 删除运行中文件不受阻）', async () => {
    await withPlatform('darwin', async () => {
      await expect(findRunningPids('agy')).resolves.toEqual([]);
      expect(mockedExecFile).not.toHaveBeenCalled();
    });
    await withPlatform('linux', async () => {
      await expect(findRunningPids('agy')).resolves.toEqual([]);
      expect(mockedExecFile).not.toHaveBeenCalled();
    });
  });
});
