/**
 * 常驻 GPU 历史采样器测试。
 * @jest-environment node
 */
import { EventEmitter } from 'node:events';
import { GpuHistorySampler, type SamplerChild } from '../gpuHistorySampler';

// 构造可控的假子进程
function fakeChild(): SamplerChild & { stdoutEmitter: EventEmitter; killMock: jest.Mock } {
  const stdoutEmitter = new EventEmitter();
  const procEmitter = new EventEmitter();
  const killMock = jest.fn(() => true);
  return {
    stdout: { on: (ev, cb) => stdoutEmitter.on(ev, cb) },
    on: (ev, cb) => procEmitter.on(ev, cb),
    kill: killMock,
    stdoutEmitter,
    killMock,
  };
}

describe('GpuHistorySampler', () => {
  it('多次读取只启动一个常驻流式进程，跨 chunk 半行拼接解析正确', () => {
    let nowVal = 1000;
    const child = fakeChild();
    const spawnMock = jest.fn(() => child);
    const sampler = new GpuHistorySampler({ spawnImpl: spawnMock, now: () => nowVal });

    sampler.getHistory(0);
    sampler.getHistory(0);
    expect(spawnMock).toHaveBeenCalledTimes(1);

    nowVal = 2000;
    child.stdoutEmitter.emit('data', '0, RTX 4070, 100, ');
    expect(sampler.getHistory(0).length).toBe(0);
    nowVal = 3000;
    child.stdoutEmitter.emit('data', '2000, 5, 30, 10\n0, RTX 4070, 200, 2000, 6, 31, 12\n');
    const hist = sampler.getHistory(0);
    expect(hist).toHaveLength(2);
    expect(hist[0]).toMatchObject({ at: 3000, usedMiB: 100, utilPercent: 5 });
    expect(hist[1]).toMatchObject({ usedMiB: 200 });
    sampler.dispose();
  });

  it('闲置超时自动关闭子进程，下次查看重新唤醒，环长受限', () => {
    jest.useFakeTimers();
    try {
      let nowVal = 10_000;
      const c1 = fakeChild();
      const c2 = fakeChild();
      const spawnMock = jest.fn().mockReturnValueOnce(c1).mockReturnValueOnce(c2);
      const sampler = new GpuHistorySampler({ spawnImpl: spawnMock, idleStopMs: 30_000, maxPoints: 2, now: () => nowVal });

      sampler.pushPoint({ at: 1, index: 0, usedMiB: 1, totalMiB: 10, utilPercent: 1, tempC: 20, powerW: 5 });
      sampler.pushPoint({ at: 2, index: 0, usedMiB: 2, totalMiB: 10, utilPercent: 1, tempC: 20, powerW: 5 });
      sampler.pushPoint({ at: 3, index: 0, usedMiB: 3, totalMiB: 10, utilPercent: 1, tempC: 20, powerW: 5 });
      expect(sampler.getHistory(0).map((p) => p.usedMiB)).toEqual([2, 3]);

      nowVal += 40_000;
      jest.advanceTimersByTime(5000);
      expect(c1.killMock).toHaveBeenCalled();

      // 再次查看时重新拉起新进程
      sampler.getHistory(0);
      expect(spawnMock).toHaveBeenCalledTimes(2);
      sampler.dispose();
    } finally {
      jest.useRealTimers();
    }
  });
});
