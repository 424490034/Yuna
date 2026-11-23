import { stat } from 'node:fs/promises';
import { shell } from 'electron';
import {
  openTaskFolderCore,
  resolveTaskFolderPath,
} from '../openTaskFolder';

jest.mock('node:fs/promises', () => ({
  stat: jest.fn(),
}));

jest.mock('electron', () => ({
  shell: {
    openPath: jest.fn(),
    showItemInFolder: jest.fn(),
  },
}));

describe('resolveTaskFolderPath', () => {
  it('接受绝对路径且保留原始分隔符', () => {
    expect(resolveTaskFolderPath('C:\\downloads\\demo.bin', 'win32')).toBe(
      'C:\\downloads\\demo.bin',
    );
    expect(resolveTaskFolderPath('/downloads/demo.bin', 'linux')).toBe(
      '/downloads/demo.bin',
    );
  });

  it('拒绝相对路径与空路径', () => {
    expect(resolveTaskFolderPath('relative/demo.bin', 'linux')).toBeNull();
    expect(resolveTaskFolderPath('', 'win32')).toBeNull();
  });
});

describe('openTaskFolder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (stat as jest.Mock).mockResolvedValue({
      isFile: () => true,
      isDirectory: () => false,
    });
    (shell.openPath as jest.Mock).mockResolvedValue('');
  });

  it('文件路径使用系统文件管理器定位', async () => {
    const result = await openTaskFolderCore(
      { path: '/downloads/demo.bin', select: true },
      'linux',
    );

    expect(shell.showItemInFolder).toHaveBeenCalledWith('/downloads/demo.bin');
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(result).toEqual({
      path: '/downloads/demo.bin',
      opened: true,
    });
  });

  it('Windows 文件路径保持反斜杠不变', async () => {
    const target = 'C:\\downloads\\demo.bin';

    const result = await openTaskFolderCore({ path: target }, 'win32');

    expect(shell.showItemInFolder).toHaveBeenCalledWith(target);
    expect(result.opened).toBe(true);
  });

  it('目录路径使用系统文件管理器打开', async () => {
    (stat as jest.Mock).mockResolvedValue({
      isFile: () => false,
      isDirectory: () => true,
    });

    const result = await openTaskFolderCore(
      { path: '/downloads' },
      'linux',
    );

    expect(shell.openPath).toHaveBeenCalledWith('/downloads');
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
    expect(result.opened).toBe(true);
  });

  it('相对路径返回明确错误', async () => {
    const result = await openTaskFolderCore(
      { path: 'downloads/demo.bin' },
      'linux',
    );

    expect(result.opened).toBe(false);
    expect(result.errorCode).toBe('invalid-path');
    expect(stat).not.toHaveBeenCalled();
  });

  it('目标不存在时返回明确错误', async () => {
    (stat as jest.Mock).mockRejectedValue(new Error('ENOENT'));

    const result = await openTaskFolderCore(
      { path: '/downloads/missing.bin' },
      'linux',
    );

    expect(result.opened).toBe(false);
    expect(result.errorCode).toBe('not-found');
    expect(result.error).toContain('ENOENT');
  });

  it('系统打开目录失败时返回明确错误', async () => {
    (stat as jest.Mock).mockResolvedValue({
      isFile: () => false,
      isDirectory: () => true,
    });
    (shell.openPath as jest.Mock).mockResolvedValue('没有可用的应用');

    const result = await openTaskFolderCore(
      { path: '/downloads' },
      'linux',
    );

    expect(result.opened).toBe(false);
    expect(result.errorCode).toBe('open-failed');
    expect(result.error).toBe('没有可用的应用');
  });

  it('目标既不是文件也不是目录时返回明确错误', async () => {
    (stat as jest.Mock).mockResolvedValue({
      isFile: () => false,
      isDirectory: () => false,
    });

    const result = await openTaskFolderCore(
      { path: '/downloads/device' },
      'linux',
    );

    expect(result.opened).toBe(false);
    expect(result.errorCode).toBe('unsupported-target');
  });
});
