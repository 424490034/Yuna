import batchStopSeeding from '../batchStopSeeding';
import { stopSeedingCore } from '../stopSeeding';

jest.mock('../stopSeeding', () => ({
  stopSeedingCore: jest.fn(),
}));

/** 测试请求 */
const request = {
  requestBody: { body: { gids: ['gid-1', 'gid-2'] } },
  source: 'request',
  responseBody: {},
} as never;

describe('batchStopSeeding', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('逐项返回成功与失败结果', async () => {
    (stopSeedingCore as jest.Mock)
      .mockResolvedValueOnce({ gid: 'gid-1', stopped: true })
      .mockRejectedValueOnce(new Error('任务不是活动状态'));

    const result = await batchStopSeeding(request);

    expect(result.totalCount).toBe(2);
    expect(result.successCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.results).toEqual([
      { gid: 'gid-1', success: true, stopped: true },
      { gid: 'gid-2', success: false, error: '任务不是活动状态' },
    ]);
  });

  it('空任务列表抛出错误', async () => {
    await expect(
      batchStopSeeding({
        requestBody: { body: { gids: [] } },
      } as never),
    ).rejects.toThrow('任务 GID 列表不能为空');
  });
});
