// info completionProbeRunner 单测：退避调度触发一次探测 → 解析回调；abort 后不再触发
import { PROBE_DELAYS_MS } from '../completionProbeCore';
import { startCompletionProbe } from '../completionProbeRunner';

/** 冲刷微任务（让 probe().finally(schedule) 链推进） */
async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
  }
}

describe('startCompletionProbe', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('到达首次延迟后执行探测并回调解析百分比', async () => {
    const controller = new AbortController();
    const estimates: number[] = [];
    const probes: string[] = [];
    startCompletionProbe({
      signal: controller.signal,
      isRunning: () => true,
      getInflight: () => [],
      probe: async (promptText) => {
        probes.push(promptText);
        return '约 42% 完成';
      },
      onEstimate: (percent) => estimates.push(percent),
    });

    expect(probes.length).toBe(0);
    jest.advanceTimersByTime(PROBE_DELAYS_MS[0]);
    await flush();
    expect(probes.length).toBe(1);
    expect(estimates).toEqual([42]);

    controller.abort();
  });

  it('isRunning 为假时跳过探测', async () => {
    const controller = new AbortController();
    let called = 0;
    startCompletionProbe({
      signal: controller.signal,
      isRunning: () => false,
      getInflight: () => [],
      probe: async () => {
        called += 1;
        return '50%';
      },
      onEstimate: () => undefined,
    });
    jest.advanceTimersByTime(PROBE_DELAYS_MS[0]);
    await flush();
    expect(called).toBe(0);
    controller.abort();
  });

  it('abort 后停止调度（不再触发后续探测）', async () => {
    const controller = new AbortController();
    let called = 0;
    startCompletionProbe({
      signal: controller.signal,
      isRunning: () => true,
      getInflight: () => [],
      probe: async () => {
        called += 1;
        return '10%';
      },
      onEstimate: () => undefined,
    });
    jest.advanceTimersByTime(PROBE_DELAYS_MS[0]);
    await flush();
    expect(called).toBe(1);
    controller.abort();
    jest.advanceTimersByTime(PROBE_DELAYS_MS[1] * 2);
    await flush();
    expect(called).toBe(1);
  });

  it('无百分比的回复不回调', async () => {
    const controller = new AbortController();
    let estimates = 0;
    startCompletionProbe({
      signal: controller.signal,
      isRunning: () => true,
      getInflight: () => [],
      probe: async () => 'still working',
      onEstimate: () => {
        estimates += 1;
      },
    });
    jest.advanceTimersByTime(PROBE_DELAYS_MS[0]);
    await flush();
    expect(estimates).toBe(0);
    controller.abort();
  });
});
