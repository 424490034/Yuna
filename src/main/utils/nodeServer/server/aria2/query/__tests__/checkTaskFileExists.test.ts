import { stat } from 'node:fs/promises';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import checkTaskFileExists from '../checkTaskFileExists';

jest.mock('node:fs/promises', () => ({
  stat: jest.fn(),
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
    },
  },
}));

/** 测试请求 */
const request = {
  requestBody: { body: { gid: 'gid-1' } },
  source: 'request',
  responseBody: {},
} as never;

describe('checkTaskFileExists', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const client = Aria2Application.engineClient as NonNullable<
      typeof Aria2Application.engineClient
    >;
    (client.fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      dir: 'C:\\downloads',
      files: [{ path: 'C:\\downloads\\a.bin' }],
    });
    (stat as jest.Mock).mockResolvedValue({
      isDirectory: () => false,
      size: 1024,
    });
  });

  it('返回目标文件存在状态与大小', async () => {
    const result = await checkTaskFileExists(request);

    expect(result.exists).toBe(true);
    expect(result.isDirectory).toBe(false);
    expect(result.size).toBe(1024);
    expect(result.paths).toEqual([
      {
        path: 'C:\\downloads\\a.bin',
        exists: true,
        isDirectory: false,
        size: 1024,
      },
    ]);
  });

  it('文件不存在时返回 exists=false', async () => {
    (stat as jest.Mock).mockRejectedValue(new Error('ENOENT'));

    const result = await checkTaskFileExists(request);

    expect(result.exists).toBe(false);
    expect(result.size).toBe(0);
    expect(result.paths[0].exists).toBe(false);
  });

  it('没有文件明细时检查任务目录', async () => {
    const client = Aria2Application.engineClient as NonNullable<
      typeof Aria2Application.engineClient
    >;
    (client.fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      dir: 'C:\\downloads',
      files: [],
    });
    (stat as jest.Mock).mockResolvedValue({
      isDirectory: () => true,
      size: 4096,
    });

    const result = await checkTaskFileExists(request);

    expect(stat).toHaveBeenCalledWith('C:\\downloads');
    expect(result.exists).toBe(true);
    expect(result.isDirectory).toBe(true);
    expect(result.size).toBe(0);
  });

  it('任务不存在时抛出错误', async () => {
    const client = Aria2Application.engineClient as NonNullable<
      typeof Aria2Application.engineClient
    >;
    (client.fetchTaskItem as jest.Mock).mockResolvedValue(undefined);

    await expect(checkTaskFileExists(request)).rejects.toThrow('未找到任务');
  });

  it('引擎不可用时抛出错误', async () => {
    const original = Aria2Application.engineClient;
    (Aria2Application as { engineClient: unknown }).engineClient = undefined;
    await expect(checkTaskFileExists(request)).rejects.toThrow(
      'Aria2 引擎客户端未初始化',
    );
    (Aria2Application as { engineClient: unknown }).engineClient = original;
  });
});
