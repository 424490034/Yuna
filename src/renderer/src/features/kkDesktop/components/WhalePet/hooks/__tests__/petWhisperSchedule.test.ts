/**
 * petWhisperSchedule.test — 碎碎念固定拍纯调度逻辑。
 *
 * 覆盖：启动即到点、周期未到点、跳过不推进、队列上限、下一拍最小周期。
 */
import {
  collectDueWhisperPets,
  DEFAULT_WHISPER_INTERVAL_SEC,
  normalizeWhisperPeriodSec,
  WHISPER_QUEUE_MAX,
} from '../petWhisperSchedule';

/** 构造可见启用条目 */
const entry = (petId: string, periodSec: number, overrides = {}) => ({
  petId,
  enabled: true,
  periodSec,
  visible: true,
  ...overrides,
});

describe('normalizeWhisperPeriodSec', () => {
  it('非法回退兜底，过小夹到 1，取整', () => {
    expect(normalizeWhisperPeriodSec(undefined)).toBe(DEFAULT_WHISPER_INTERVAL_SEC);
    expect(normalizeWhisperPeriodSec(0)).toBe(1);
    expect(normalizeWhisperPeriodSec(-5)).toBe(1);
    expect(normalizeWhisperPeriodSec(90.4)).toBe(90);
  });
});

describe('collectDueWhisperPets', () => {
  it('从未说过时启动即到点', () => {
    const result = collectDueWhisperPets({
      now: 1_000,
      entries: [entry('a', 60)],
      lastWhisperAt: new Map(),
      pendingCount: 0,
    });
    expect(result.due).toEqual(['a']);
  });

  it('周期未到点不进入本拍', () => {
    const result = collectDueWhisperPets({
      now: 1_000,
      entries: [entry('a', 60)],
      lastWhisperAt: new Map([['a', 1_000 - 59_000]]),
      pendingCount: 0,
    });
    expect(result.due).toEqual([]);
  });

  it('跳过判定命中时不入队（末次时刻由调用方保持不推进）', () => {
    const result = collectDueWhisperPets({
      now: 1_000,
      entries: [entry('a', 60)],
      lastWhisperAt: new Map(),
      pendingCount: 0,
      shouldSkip: (petId) => petId === 'a',
    });
    expect(result.due).toEqual([]);
  });

  it('队列达到上限后不再入队', () => {
    const result = collectDueWhisperPets({
      now: 1_000,
      entries: [entry('a', 60), entry('b', 60)],
      lastWhisperAt: new Map(),
      pendingCount: WHISPER_QUEUE_MAX - 1,
    });
    expect(result.due).toEqual(['a']);
  });

  it('下一拍取所有启用且可见实例的最小周期', () => {
    const result = collectDueWhisperPets({
      now: 1_000,
      entries: [
        entry('a', 120),
        entry('b', 30),
        entry('hidden', 10, { visible: false }),
        entry('off', 5, { enabled: false }),
      ],
      lastWhisperAt: new Map(),
      pendingCount: 0,
    });
    expect(result.nextPeriodSec).toBe(30);
    // info 隐藏/关闭实例不参与调度
    expect(result.due).toEqual(['a', 'b']);
  });

  it('没有可调度实例时回退兜底周期', () => {
    const result = collectDueWhisperPets({
      now: 1_000,
      entries: [entry('hidden', 10, { visible: false })],
      lastWhisperAt: new Map(),
      pendingCount: 0,
      fallbackPeriodSec: 300,
    });
    expect(result.due).toEqual([]);
    expect(result.nextPeriodSec).toBe(300);
  });
});
