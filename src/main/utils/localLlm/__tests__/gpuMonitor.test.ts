/**
 * 显卡监控采样解析测试。
 */
import { parseNvidiaSmiCsv, sampleGpuMetrics } from '../gpuMonitor';

describe('gpuMonitor', () => {
  it('解析 nvidia-smi CSV 并处理 N/A 字段', () => {
    const csv = '0, NVIDIA GeForce RTX 4070, 1500, 12282, 12, 41, 58.20\n1, NVIDIA RTX A6000, N/A, 49140, 0, N/A, N/A\n';
    const rows = parseNvidiaSmiCsv(csv);
    expect(rows.length).toBe(2);
    expect(rows[0]).toEqual({
      index: 0,
      name: 'NVIDIA GeForce RTX 4070',
      usedMiB: 1500,
      totalMiB: 12282,
      utilPercent: 12,
      tempC: 41,
      powerW: 58.2,
    });
    expect(rows[1].usedMiB).toBeNull();
    expect(rows[1].tempC).toBeNull();
  });

  it('nvidia-smi 正常时返回可用结果，失败时返回不可用而不抛错', async () => {
    const ok = await sampleGpuMetrics({
      exec: async () => ({ stdout: '0, RTX 4070, 100, 12000, 5, 35, 40\n' }),
    });
    expect(ok.available).toBe(true);
    expect(ok.gpus[0].name).toBe('RTX 4070');

    const fail = await sampleGpuMetrics({
      exec: async () => {
        throw new Error('command not found');
      },
    });
    expect(fail.available).toBe(false);
    expect(fail.gpus).toEqual([]);
  });
});
