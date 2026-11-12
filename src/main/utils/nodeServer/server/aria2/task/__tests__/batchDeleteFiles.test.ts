import { existsSync, lstatSync, rmSync } from 'node:fs';
import { shell } from 'electron';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import batchDeleteFiles from '../batchDeleteFiles';

jest.mock('node:fs', () => ({
  existsSync: jest.fn(),
  lstatSync: jest.fn(),
  rmSync: jest.fn(),
}));

jest.mock('electron', () => ({
  shell: {
    trashItem: jest.fn(),
  },
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      getTaskFiles: jest.fn(),
      removeTask: jest.fn(),
      removeTaskResult: jest.fn(),
    },
    configManager: {
      getUserConfig: jest.fn(),
    },
  },
}));

jest.mock('../../../../../aria2/monitor/Aria2Monitor', () => ({
  Aria2Monitor: {
    notifyNotificationsChanged: jest.fn(),
  },
}));

/** 测试请求 */
const request = {
  requestBody: {
    body: {
      gids: ['gid-1'],
      deleteFiles: true,
    },
  },
  source: 'request',
  responseBody: {},
} as never;

describe('batchDeleteFiles', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (existsSync as jest.Mock).mockReturnValue(true);
    (lstatSync as jest.Mock).mockReturnValue({ isDirectory: () => false });
    const client = Aria2Application.engineClient as NonNullable<
      typeof Aria2Application.engineClient
    >;
    (client.fetchTaskItem as jest.Mock).mockResolvedValue({
      dir: 'C:\\downloads',
      status: 'complete',
    });
    (client.getTaskFiles as jest.Mock).mockResolvedValue([
      { path: 'C:\\downloads\\ok.bin' },
      { path: 'C:\\Windows\\evil.bin' },
    ]);
    (client.removeTask as jest.Mock).mockResolvedValue('OK');
    (client.removeTaskResult as jest.Mock).mockResolvedValue('OK');
    (shell.trashItem as jest.Mock).mockResolvedValue(undefined);
    const userConfigMock = Aria2Application.configManager
      ?.getUserConfig as unknown as jest.Mock;
    userConfigMock.mockImplementation(
      (key: string, fallback: unknown) =>
        key === 'file-deletion-mode' ? 'trash' : fallback,
    );
  });

  it('默认移入回收站且仅处理任务目录内文件', async () => {
    const result = await batchDeleteFiles(request);

    expect(shell.trashItem).toHaveBeenCalledWith('C:\\downloads\\ok.bin');
    expect(shell.trashItem).not.toHaveBeenCalledWith('C:\\Windows\\evil.bin');
    expect(result.successCount).toBe(1);
    expect(result.deletedFileCount).toBe(1);
  });

  it('永久删除模式直接删除文件', async () => {
    const userConfigMock = Aria2Application.configManager
      ?.getUserConfig as unknown as jest.Mock;
    userConfigMock.mockImplementation(
      (key: string, fallback: unknown) =>
        key === 'file-deletion-mode' ? 'permanent' : fallback,
    );

    await batchDeleteFiles(request);

    expect(rmSync).toHaveBeenCalledWith('C:\\downloads\\ok.bin', {
      force: true,
    });
    expect(rmSync).not.toHaveBeenCalledWith('C:\\Windows\\evil.bin', {
      force: true,
    });
    expect(shell.trashItem).not.toHaveBeenCalled();
  });

  it('移除任务失败时不删除本地文件', async () => {
    const client = Aria2Application.engineClient as NonNullable<
      typeof Aria2Application.engineClient
    >;
    (client.removeTaskResult as jest.Mock).mockRejectedValue(
      new Error('remove result failed'),
    );
    (client.removeTask as jest.Mock).mockRejectedValue(
      new Error('remove task failed'),
    );

    const result = await batchDeleteFiles(request);

    expect(result.successCount).toBe(0);
    expect(result.results[0].error).toContain('移除任务失败');
    expect(shell.trashItem).not.toHaveBeenCalled();
    expect(rmSync).not.toHaveBeenCalledWith('C:\\downloads\\ok.bin', {
      force: true,
    });
  });

  it('进行中任务先移除任务再删除文件', async () => {
    const client = Aria2Application.engineClient as NonNullable<
      typeof Aria2Application.engineClient
    >;
    (client.fetchTaskItem as jest.Mock).mockResolvedValue({
      dir: 'C:\\downloads',
      status: 'active',
    });

    await batchDeleteFiles(request);

    expect(client.removeTask).toHaveBeenCalledWith({ gid: 'gid-1' });
    expect(shell.trashItem).toHaveBeenCalledWith('C:\\downloads\\ok.bin');
  });

  it('引擎不可用时抛出错误', async () => {
    const original = Aria2Application.engineClient;
    (Aria2Application as { engineClient: unknown }).engineClient = undefined;
    await expect(batchDeleteFiles(request)).rejects.toThrow(
      'Aria2引擎客户端未初始化',
    );
    (Aria2Application as { engineClient: unknown }).engineClient = original;
  });
});
