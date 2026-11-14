import batchReAddTask from '../batchReAddTask';
import { reAddTaskCore } from '../reAddTask';

jest.mock('../reAddTask', () => ({
  reAddTaskCore: jest.fn(),
}));

/** 测试请求 */
const request = {
  requestBody: {
    body: {
      gids: ['gid-1', 'gid-2'],
      mode: 'retry',
    },
  },
  source: 'request',
  responseBody: {},
} as never;

describe('batchReAddTask', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('逐项返回成功与失败结果', async () => {
    (reAddTaskCore as jest.Mock)
      .mockResolvedValueOnce({ gid: 'new-1', source: 'uri' })
      .mockRejectedValueOnce(new Error('缺少种子元数据'));

    const result = await batchReAddTask(request);

    expect(result.totalCount).toBe(2);
    expect(result.successCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.results).toEqual([
      { gid: 'gid-1', success: true, newGid: 'new-1', source: 'uri' },
      { gid: 'gid-2', success: false, error: '缺少种子元数据' },
    ]);
  });

  it('把覆盖确认参数传给单项重加', async () => {
    (reAddTaskCore as jest.Mock).mockResolvedValue({
      gid: 'new-1',
      source: 'torrent',
    });

    await batchReAddTask({
      requestBody: {
        body: { gids: ['gid-1'], mode: 'redownload', overwrite: true },
      },
    } as never);

    expect(reAddTaskCore).toHaveBeenCalledWith({
      gid: 'gid-1',
      mode: 'redownload',
      overwrite: true,
    });
  });

  it('空任务列表抛出错误', async () => {
    await expect(
      batchReAddTask({
        requestBody: { body: { gids: [], mode: 'retry' } },
      } as never),
    ).rejects.toThrow('任务 GID 列表不能为空');
  });

  it('不支持的模式抛出错误', async () => {
    await expect(
      batchReAddTask({
        requestBody: { body: { gids: ['gid-1'], mode: 'unknown' } },
      } as never),
    ).rejects.toThrow('不支持的任务重加模式');
  });
});
