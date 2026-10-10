/**
 * persistCadenceCore 测试 — 假时钟驱动验证防抖 + 最大脏龄双条件落盘语义
 */
import { PersistCadence } from '../persistCadenceCore';

/** 假时钟测试环境（手动推进时间并触发到期定时器） */
function createHarness(options?: { debounceMs?: number; maxDirtyAgeMs?: number }) {
  let currentTime = 0;
  let flushCount = 0;
  // info 单定时器模型：记录到期绝对时刻，advance 到点即触发
  let timerFn: (() => void) | null = null;
  let timerDueAt = 0;
  const cadence = new PersistCadence({
    debounceMs: options?.debounceMs ?? 2000,
    maxDirtyAgeMs: options?.maxDirtyAgeMs ?? 15_000,
    flush: () => {
      flushCount += 1;
    },
    now: () => currentTime,
    setTimer: (fn, ms) => {
      timerFn = fn;
      timerDueAt = currentTime + ms;
      return 'timer';
    },
    clearTimer: () => {
      timerFn = null;
    },
  });
  return {
    cadence,
    /** 推进假时钟并触发已到期定时器（可能级联触发新定时器） */
    advance(ms: number) {
      const target = currentTime + ms;
      while (currentTime < target) {
        if (timerFn && timerDueAt <= target) {
          currentTime = timerDueAt;
          const fn = timerFn;
          timerFn = null;
          fn();
        } else {
          currentTime = target;
        }
      }
    },
    get flushCount() {
      return flushCount;
    },
    get currentTime() {
      return currentTime;
    },
    get hasPendingTimer() {
      return timerFn !== null;
    },
  };
}

describe('PersistCadence', () => {
  it('单次标脏：防抖到期 flush 一次', () => {
    const h = createHarness();
    h.cadence.schedule();
    expect(h.cadence.isDirty).toBe(true);
    expect(h.flushCount).toBe(0);
    h.advance(2000);
    expect(h.flushCount).toBe(1);
    expect(h.cadence.isDirty).toBe(false);
  });

  it('连续标脏：防抖窗口内合并，最大脏龄到期强制 flush（首脏不顺延）', () => {
    const h = createHarness({ debounceMs: 2000, maxDirtyAgeMs: 10_000 });
    h.cadence.schedule();
    // info 每 1s 标脏一次共 9 次：朴素 debounce 会无限顺延，此处最迟 10s 必刷
    for (let i = 0; i < 9; i += 1) {
      h.advance(1000);
      h.cadence.schedule();
    }
    expect(h.flushCount).toBe(0);
    h.advance(1000);
    expect(h.flushCount).toBe(1);
    expect(h.cadence.isDirty).toBe(false);
  });

  it('写入停止后按防抖窗口 flush（不等最大脏龄）', () => {
    const h = createHarness({ debounceMs: 2000, maxDirtyAgeMs: 60_000 });
    h.cadence.schedule();
    h.advance(2000);
    expect(h.flushCount).toBe(1);
  });

  it('flushNow 立即落盘并清除挂起定时器', () => {
    const h = createHarness();
    h.cadence.schedule();
    h.cadence.flushNow();
    expect(h.flushCount).toBe(1);
    expect(h.cadence.isDirty).toBe(false);
    expect(h.hasPendingTimer).toBe(false);
    // info 再推进不再触发（定时器已清）
    h.advance(60_000);
    expect(h.flushCount).toBe(1);
  });

  it('未标脏时 flushNow 不触发 flush', () => {
    const h = createHarness();
    h.cadence.flushNow();
    expect(h.flushCount).toBe(0);
  });

  it('dispose 取消挂起定时器且不 flush（丢弃语义）', () => {
    const h = createHarness();
    h.cadence.schedule();
    h.cadence.dispose();
    expect(h.cadence.isDirty).toBe(false);
    expect(h.hasPendingTimer).toBe(false);
    h.advance(60_000);
    expect(h.flushCount).toBe(0);
  });

  it('dispose 后再次标脏：重新计龄并正常 flush', () => {
    const h = createHarness();
    h.cadence.schedule();
    h.advance(1000);
    h.cadence.dispose();
    h.advance(60_000);
    h.cadence.schedule();
    h.advance(1000);
    expect(h.flushCount).toBe(0);
    h.advance(1000);
    expect(h.flushCount).toBe(1);
  });
});
