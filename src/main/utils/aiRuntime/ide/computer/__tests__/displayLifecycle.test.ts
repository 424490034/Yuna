/**
 * @jest-environment node
 */
// info 显示生命周期用例：轮次持有/结束释放、对话框暂停恢复、共享断言与会话保留

import {
  DisplayLifecycle,
  type DisplayLifecycleKeeperFactory,
} from '../displayLifecycle';
import type { DisplayAwakeHold, DisplayAwakeKeeper } from '../displayAwake';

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

/** 构造生命周期与假提供者 */
function harness(): { lifecycle: DisplayLifecycle; keeper: FakeKeeper; factory: DisplayLifecycleKeeperFactory } {
  const keeper = new FakeKeeper();
  const factory: DisplayLifecycleKeeperFactory = () => keeper;
  const lifecycle = new DisplayLifecycle({ keeperFactory: factory, graceMs: 1_000 });
  return { lifecycle, keeper, factory };
}

describe('DisplayLifecycle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('轮次活动持有显示，轮次结束释放但不销毁会话', () => {
    const { lifecycle, keeper } = harness();
    lifecycle.beginTurn('t1');
    lifecycle.noteActivity('t1');
    expect(keeper.holds).toHaveLength(1);
    expect(lifecycle.status('t1')).toMatchObject({
      phase: 'active',
      turn: 1,
      holding: true,
    });

    lifecycle.endTurn('t1');
    expect(keeper.holds[0]?.stopped).toBe(true);
    expect(lifecycle.status('t1')).toMatchObject({ phase: 'idle', holding: false, turn: 1 });
  });

  it('对话框暂停释放显示，恢复后按新轮次重建断言', () => {
    const { lifecycle, keeper } = harness();
    lifecycle.beginTurn('t1');
    lifecycle.noteActivity('t1');
    const first = keeper.holds[0]!;

    lifecycle.pauseForDialog('t1');
    expect(first.stopped).toBe(true);
    expect(lifecycle.status('t1')).toMatchObject({ phase: 'paused', dialogOpen: true });

    lifecycle.resumeAfterDialog('t1');
    expect(lifecycle.status('t1')).toMatchObject({ phase: 'active', turn: 2, dialogOpen: false });
    expect(keeper.holds).toHaveLength(1);

    lifecycle.noteActivity('t1');
    expect(keeper.holds).toHaveLength(2);
    expect(keeper.holds[1]?.stopped).toBe(false);
  });

  it('未暂停时恢复不会重复开轮', () => {
    const { lifecycle } = harness();
    lifecycle.beginTurn('t1');
    lifecycle.resumeAfterDialog('t1');
    expect(lifecycle.status('t1')).toMatchObject({ phase: 'active', turn: 1 });
  });

  it('轮次结束后迟到的对话框恢复不会重新持有显示', () => {
    const { lifecycle, keeper } = harness();
    lifecycle.beginTurn('t1');
    lifecycle.noteActivity('t1');
    lifecycle.pauseForDialog('t1');
    lifecycle.endTurn('t1');
    lifecycle.resumeAfterDialog('t1');

    expect(lifecycle.status('t1')).toMatchObject({ phase: 'idle', holding: false, turn: 1 });
    expect(keeper.holds[0]?.stopped).toBe(true);
  });

  it('多个所有者共享断言，仍有活动轮次时不释放', () => {
    const { lifecycle, keeper } = harness();
    lifecycle.beginTurn('a');
    lifecycle.beginTurn('b');
    lifecycle.noteActivity('a');
    lifecycle.endTurn('a');
    expect(keeper.holds[0]?.stopped).toBe(false);

    lifecycle.noteActivity('b');
    lifecycle.endTurn('b');
    expect(keeper.holds[0]?.stopped).toBe(true);
  });

  it('并发的多张审批卡只在最后一张关闭后恢复', () => {
    const { lifecycle, keeper } = harness();
    lifecycle.beginTurn('t1');
    lifecycle.noteActivity('t1');
    lifecycle.pauseForDialog('t1');
    lifecycle.pauseForDialog('t1');
    lifecycle.resumeAfterDialog('t1');
    expect(lifecycle.status('t1')).toMatchObject({ phase: 'paused', dialogOpen: true });
    expect(keeper.holds[0]?.stopped).toBe(true);

    lifecycle.resumeAfterDialog('t1');
    expect(lifecycle.status('t1')).toMatchObject({ phase: 'active' });
  });

  it('轮次外活动只按宽限期持有', () => {
    const { lifecycle, keeper } = harness();
    lifecycle.noteActivity();
    expect(keeper.holds).toHaveLength(1);
    jest.advanceTimersByTime(1_000);
    expect(keeper.holds[0]?.stopped).toBe(true);
  });
});
