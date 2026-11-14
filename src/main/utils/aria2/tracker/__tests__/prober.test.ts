import { probeTrackerHealth } from '../prober';

describe('probeTrackerHealth', () => {
  it('存在代理时跳过 UDP 探测并标记为未知', async () => {
    const results = await probeTrackerHealth(
      ['udp://tracker.example:6969/announce'],
      { timeoutMs: 50, healthyThresholdMs: 3000, hasProxy: true },
    );

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      protocol: 'udp',
      status: 'unknown',
      evidence: 'none',
      lastProbeMs: null,
    });
  });

  it('去重输入并保持顺序', async () => {
    const results = await probeTrackerHealth(
      ['wss://a.example/announce', 'wss://a.example/announce'],
      { timeoutMs: 50, healthyThresholdMs: 3000 },
    );
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('unknown');
  });
});
