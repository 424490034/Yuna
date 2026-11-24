/**
 * DAP 复用可观测单测：计数、失败原因有界、快照拷贝、日志节流
 *
 * @jest-environment node
 */

import {
  DAP_REUSE_FAILURE_LIMIT,
  DapReuseObservability,
  DapReuseTimeoutError,
  isDapReuseTimeoutError,
} from '../dapReuseObservability';

describe('DapReuseObservability', () => {
  it('分别累计命中/未命中/回退/超时/清理计数', () => {
    const observer = new DapReuseObservability();
    observer.recordHit();
    observer.recordMiss();
    observer.recordFallback({ reason: '适配器拒绝复用' });
    observer.recordFallback({ reason: '断点重建超时', timedOut: true });
    observer.recordCleanup('ttl');
    observer.recordCleanup('crash');
    const snapshot = observer.snapshot();
    expect(snapshot.counters).toEqual({
      hit: 1,
      miss: 1,
      fallback: 2,
      timeout: 1,
      cleanup: 2,
    });
    expect(snapshot.cleanupByReason).toEqual({ ttl: 1, crash: 1 });
  });

  it('保留最近失败原因且窗口有界', () => {
    const observer = new DapReuseObservability({ failureLimit: 3 });
    for (let index = 0; index < 5; index += 1) {
      observer.recordFallback({ reason: `失败-${index}` });
    }
    const snapshot = observer.snapshot();
    expect(snapshot.recentFailures).toHaveLength(3);
    expect(snapshot.recentFailures.map((item) => item.reason)).toEqual([
      '失败-2',
      '失败-3',
      '失败-4',
    ]);
    expect(snapshot.lastFailure?.reason).toBe('失败-4');
    expect(snapshot.counters.fallback).toBe(5);
  });

  it('失败原因截断并压平换行，快照为只读拷贝', () => {
    const observer = new DapReuseObservability();
    observer.recordFallback({ reason: `第一行\n${'长'.repeat(400)}` });
    const first = observer.snapshot();
    const reason = first.recentFailures[0]?.reason ?? '';
    expect(reason).not.toContain('\n');
    expect(reason.length).toBeLessThanOrEqual(241);
    first.recentFailures[0].reason = '被外部修改';
    first.counters.hit = 99;
    const second = observer.snapshot();
    expect(second.recentFailures[0]?.reason).not.toBe('被外部修改');
    expect(second.counters.hit).toBe(0);
  });

  it('汇总日志按最小间隔节流，避免刷屏', () => {
    const now = { value: 1_000 };
    const lines: string[] = [];
    const observer = new DapReuseObservability({
      now: () => now.value,
      logIntervalMs: 10_000,
      logSink: (line) => lines.push(line),
    });
    observer.recordHit();
    observer.recordHit();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('hit=1');
    now.value += 5_000;
    observer.recordMiss();
    expect(lines).toHaveLength(1);
    now.value += 6_000;
    observer.recordHit();
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('hit=3');
    expect(lines[1]).toContain('miss=1');
  });

  it('默认不输出日志，reset 清空计数与失败窗口', () => {
    const observer = new DapReuseObservability();
    observer.recordFallback({ reason: '失败' });
    observer.recordCleanup('ttl');
    observer.reset();
    const snapshot = observer.snapshot();
    expect(snapshot.counters.fallback).toBe(0);
    expect(snapshot.counters.cleanup).toBe(0);
    expect(snapshot.recentFailures).toHaveLength(0);
    expect(snapshot.lastFailure).toBeUndefined();
  });

  it('超时错误可被识别', () => {
    const error = new DapReuseTimeoutError('超时');
    expect(isDapReuseTimeoutError(error)).toBe(true);
    expect(isDapReuseTimeoutError(new Error('超时'))).toBe(false);
    expect(error.name).toBe('DapReuseTimeoutError');
  });
});

describe('DAP_REUSE_FAILURE_LIMIT', () => {
  it('默认失败窗口为有界常量', () => {
    expect(DAP_REUSE_FAILURE_LIMIT).toBeGreaterThan(0);
    const observer = new DapReuseObservability();
    for (let index = 0; index <= DAP_REUSE_FAILURE_LIMIT; index += 1) {
      observer.recordFallback({ reason: `失败-${index}` });
    }
    expect(observer.snapshot().recentFailures).toHaveLength(DAP_REUSE_FAILURE_LIMIT);
  });
});
