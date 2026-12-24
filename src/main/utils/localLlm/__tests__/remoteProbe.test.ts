/**
 * 探测脚本输出解析测试。
 * @jest-environment node
 */
import { parseProbe } from '../remoteProbe';

describe('remoteProbe', () => {
  it('解析 GPU / 磁盘 / 系统 / llama 段', () => {
    const out = [
      'GPUS_BEGIN',
      '0, RTX 4090, 24564, 512, 33',
      '1, RTX 4090, 24564, 0, 0',
      'DISK_BEGIN',
      '/dev/sda1  104857600 52428800 52428800 50% /root',
      'OS_BEGIN',
      'Linux 6.5.0 x86_64',
      'LLAMA_BEGIN',
      'yes',
    ].join('\n');
    const probe = parseProbe(out);
    expect(probe.gpus).toHaveLength(2);
    expect(probe.gpus[0]).toMatchObject({ index: 0, name: 'RTX 4090', totalMiB: 24564, usedMiB: 512, utilization: 33 });
    expect(probe.diskFreeGb).toBe(50);
    expect(probe.os).toBe('Linux 6.5.0 x86_64');
    expect(probe.hasLlama).toBe(true);
  });

  it('nvidia-smi 缺失时返回空 GPU 列表', () => {
    const out = 'GPUS_BEGIN\nDISK_BEGIN\nOS_BEGIN\nLLAMA_BEGIN\nno';
    const probe = parseProbe(out);
    expect(probe.gpus).toEqual([]);
    expect(probe.hasLlama).toBe(false);
  });
});
