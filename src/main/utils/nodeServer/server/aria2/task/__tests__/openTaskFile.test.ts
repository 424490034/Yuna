import { stat } from 'node:fs/promises';
import { shell } from 'electron';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import { normalizeTaskOutputPath, openTaskFileCore } from '../openTaskFile';

jest.mock('node:fs/promises', () => ({
  stat: jest.fn(),
}));

jest.mock('electron', () => ({
  shell: {
    openPath: jest.fn(),
  },
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
    },
  },
}));

/** 测试请求体 */
const body = { gid: 'gid-1' };

/** 读取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

describe('normalizeTaskOutputPath', () => {
  it('规范化 Windows 重复分隔符', () => {
    expect(normalizeTaskOutputPath('C:/downloads//file.bin', 'win32')).toBe(
      'C:\\downloads\\file.bin',
    );
  });

  it('拒绝相对路径与设备命名空间', () => {
    expect(normalizeTaskOutputPath('relative/file.bin', 'linux')).toBeNull();
    expect(
      normalizeTaskOutputPath('//?/C:/Windows/system32', 'win32'),
    ).toBeNull();
  });
});

describe('openTaskFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });
    (stat as jest.Mock).mockResolvedValue({ isFile: () => true });
    (shell.openPath as jest.Mock).mockResolvedValue('');
  });

  it('打开已完成单文件任务', async () => {
    const result = await openTaskFileCore(body, 'linux');

    expect(shell.openPath).toHaveBeenCalledWith('/downloads/demo.bin');
    expect(result).toEqual({
      gid: 'gid-1',
      path: '/downloads/demo.bin',
      opened: true,
    });
  });

  it('未完成任务返回结构化错误', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'active',
      files: [{ path: '/downloads/demo.bin' }],
    });

    const result = await openTaskFileCore(body, 'linux');

    expect(result.opened).toBe(false);
    expect(result.errorCode).toBe('not-completed');
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('多文件任务返回结构化错误', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      files: [{ path: '/downloads/a.bin' }, { path: '/downloads/b.bin' }],
    });

    const result = await openTaskFileCore(body, 'linux');

    expect(result.errorCode).toBe('not-single-file');
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('目标文件不存在时返回结构化错误', async () => {
    (stat as jest.Mock).mockRejectedValue(new Error('ENOENT'));

    const result = await openTaskFileCore(body, 'linux');

    expect(result.errorCode).toBe('file-not-found');
    expect(result.error).toContain('ENOENT');
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('系统打开失败时返回结构化错误', async () => {
    (shell.openPath as jest.Mock).mockResolvedValue('没有可用的应用');

    const result = await openTaskFileCore(body, 'linux');

    expect(result.opened).toBe(false);
    expect(result.errorCode).toBe('open-failed');
    expect(result.error).toBe('没有可用的应用');
  });

  it('系统打开调用异常时返回结构化错误', async () => {
    (shell.openPath as jest.Mock).mockRejectedValue(new Error('打开失败'));

    const result = await openTaskFileCore(body, 'linux');

    expect(result.opened).toBe(false);
    expect(result.errorCode).toBe('open-failed');
    expect(result.error).toBe('打开失败');
  });

  it('非法路径返回结构化错误', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      files: [{ path: 'relative/demo.bin' }],
    });

    const result = await openTaskFileCore(body, 'linux');

    expect(result.errorCode).toBe('invalid-path');
    expect(stat).not.toHaveBeenCalled();
  });

  it('任务不存在时返回结构化错误', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue(undefined);

    const result = await openTaskFileCore(body, 'linux');

    expect(result.errorCode).toBe('task-not-found');
  });
});
