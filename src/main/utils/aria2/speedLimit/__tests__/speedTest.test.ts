import { runSpeedTest } from '../speedTest';
import type { SpeedTestSettings } from '../types';

/**
 * 创建测速配置
 * @param patch 覆盖字段
 * @returns 配置
 */
const createSettings = (
  patch: Partial<SpeedTestSettings> = {},
): SpeedTestSettings => ({
  providers: [],
  selectedProviderId: '',
  concurrency: 4,
  maxDurationSec: 10,
  maxDataMB: 1,
  ...patch,
});

describe('runSpeedTest', () => {
  it('没有 provider 时返回 no-provider，不伪造数据', async () => {
    const result = await runSpeedTest(createSettings());
    expect(result).toMatchObject({
      ok: false,
      reason: 'no-provider',
      download: 0,
      upload: 0,
    });
  });

  it('provider 无可用端点时返回 provider-unsupported', async () => {
    const result = await runSpeedTest(
      createSettings({
        providers: [
          {
            id: 'empty',
            label: 'Empty',
            download: null,
            upload: null,
          },
        ],
        selectedProviderId: 'empty',
      }),
    );
    expect(result.reason).toBe('provider-unsupported');
  });

  it('使用注入 fetch 测量真实下载字节', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      body: null,
      arrayBuffer: async () => new ArrayBuffer(1024),
    }) as unknown as typeof fetch;
    let now = 0;
    const result = await runSpeedTest(
      createSettings({
        providers: [
          {
            id: 'test',
            label: 'Test',
            download: { url: 'https://example.com/down' },
            upload: null,
          },
        ],
        selectedProviderId: 'test',
      }),
      {
        fetchImpl,
        now: () => {
          now += 100;
          return now;
        },
      },
    );
    expect(fetchImpl).toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(result.download).toBeGreaterThan(0);
  });
});
