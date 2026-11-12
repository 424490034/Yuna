import { existsSync, lstatSync, rmSync } from 'node:fs';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import batchDeleteFiles from '../batchDeleteFiles';

jest.mock('node:fs', () => ({
  existsSync: jest.fn(),
  lstatSync: jest.fn(),
  rmSync: jest.fn(),
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      getTaskFiles: jest.fn(),
      removeTask: jest.fn(),
      removeTaskResult: jest.fn(),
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
  });

  it('仅删除任务目录内的文件并移除任务', async () => {
    const result = await batchDeleteFiles(request);

    expect(rmSync).toHaveBeenCalledWith('C:\\downloads\\ok.bin', {
      force: true,
    });
    expect(rmSync).not.toHaveBeenCalledWith('C:\\Windows\\evil.bin', {
      force: true,
    });
    expect(result.successCount).toBe(1);
    expect(result.deletedFileCount).toBe(1);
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
