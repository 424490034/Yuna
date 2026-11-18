/**
 * @jest-environment node
 */
// info 显示常亮断言用例：覆盖按需持有、空闲宽限到期、轮次持有与释放后重建

import {
  DisplayAwake,
  type DisplayAwakeHold,
  type DisplayAwakeKeeper,
} from '../displayAwake';

/** 可观测的假断言持有 */
class FakeHold implements DisplayAwakeHold {
  /** 是否已释放 */
  stopped = false;

  stop(): void {
    this.stopped = true;
  }
}

/** 可观测的假断言提供者 */
class FakeKeeper implements DisplayAwakeKeeper {
  /** 创建过的断言 */
  readonly holds: FakeHold[] = [];

  /** 断言种类 */
  readonly kind = 'windows' as const;

  /** 不可用原因 */
  readonly reason = null;

  start(): DisplayAwakeHold | null {
    const hold = new FakeHold();
    this.holds.push(hold);
    return hold;
  }

  pid(): number | undefined {
    return 7000;
  }
}

describe('DisplayAwake', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('首次活动才取得断言，重复活动复用同一断言', () => {
    const keeper = new FakeKeeper();
    const awake = new DisplayAwake({ keeper, graceMs: 1_000 });

    expect(keeper.holds).toHaveLength(0);
    expect(awake.hold()).toBe(true);
    expect(awake.hold()).toBe(true);
    expect(keeper.holds).toHaveLength(1);
    expect(awake.isHolding()).toBe(true);
  });

  it('轮次外活动在宽限期到期后自动释放，不误保持常亮', () => {
    const keeper = new FakeKeeper();
    const awake = new DisplayAwake({ keeper, graceMs: 1_000 });
    awake.hold();

    jest.advanceTimersByTime(999);
    expect(keeper.holds[0]?.stopped).toBe(false);
    jest.advanceTimersByTime(1);
    expect(keeper.holds[0]?.stopped).toBe(true);
    expect(awake.isHolding()).toBe(false);
  });

  it('轮次持有期间宽限期不释放，轮次结束立即释放', () => {
    const keeper = new FakeKeeper();
    const awake = new DisplayAwake({ keeper, graceMs: 1_000 });
    awake.holdUntilReleased();
    awake.hold();

    jest.advanceTimersByTime(60_000);
    expect(keeper.holds[0]?.stopped).toBe(false);

    expect(awake.releaseTurn()).toBe(true);
    expect(keeper.holds[0]?.stopped).toBe(true);
    expect(awake.isHolding()).toBe(false);
  });

  it('轮次未产生活动时结束轮次不丢弃既有宽限断言', () => {
    const keeper = new FakeKeeper();
    const awake = new DisplayAwake({ keeper, graceMs: 1_000 });
    awake.hold();
    awake.holdUntilReleased();

    expect(awake.releaseTurn()).toBe(false);
    expect(keeper.holds[0]?.stopped).toBe(false);
    jest.advanceTimersByTime(1_000);
    expect(keeper.holds[0]?.stopped).toBe(true);
  });

  it('释放后再次活动重建断言', () => {
    const keeper = new FakeKeeper();
    const awake = new DisplayAwake({ keeper, graceMs: 1_000 });
    awake.hold();
    awake.release();
    expect(awake.isHolding()).toBe(false);

    awake.hold();
    expect(keeper.holds).toHaveLength(2);
    expect(awake.isHolding()).toBe(true);
  });

  it('断言提供者不可用时不伪造持有状态', () => {
    const keeper: DisplayAwakeKeeper = {
      kind: 'unsupported',
      reason: '平台不可用',
      start: () => null,
      pid: () => undefined,
    };
    const awake = new DisplayAwake({ keeper, graceMs: 1_000 });
    expect(awake.hold()).toBe(false);
    expect(awake.isHolding()).toBe(false);
    expect(awake.releaseTurn()).toBe(false);
  });
});
