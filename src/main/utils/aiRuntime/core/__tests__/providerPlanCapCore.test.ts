/**
 * @jest-environment node
 */
// info provider 计划并发上限单测：登记解析、设置只降不升、FIFO 并发租约

import {
  createProviderPlanLane,
  resolveEffectivePlanMaxInFlight,
  resolveProviderPlanMaxInFlight,
} from '../providerPlanCapCore';

/** 等待一轮宏任务，驱动排队者被唤醒 */
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('resolveProviderPlanMaxInFlight', () => {
  it('订阅型 provider 解析计划上限', () => {
    expect(resolveProviderPlanMaxInFlight('coralbricks-subscription')).toBe(1);
    // info 别名/大小写经预设归一后仍命中
    expect(resolveProviderPlanMaxInFlight('  CORALBRICKS-SUBSCRIPTION ')).toBe(1);
  });

  it('未登记或空 provider 无计划约束', () => {
    expect(resolveProviderPlanMaxInFlight('openai')).toBeUndefined();
    expect(resolveProviderPlanMaxInFlight(undefined)).toBeUndefined();
    expect(resolveProviderPlanMaxInFlight('')).toBeUndefined();
  });
});

describe('resolveEffectivePlanMaxInFlight（只降不升）', () => {
  it('设置项可降低登记上限，不可抬高', () => {
    expect(resolveEffectivePlanMaxInFlight(4, 2)).toBe(2);
    expect(resolveEffectivePlanMaxInFlight(1, 5)).toBe(1);
    expect(resolveEffectivePlanMaxInFlight(1, undefined)).toBe(1);
  });

  it('非法设置项忽略；无登记时按设置项', () => {
    expect(resolveEffectivePlanMaxInFlight(1, 0)).toBe(1);
    expect(resolveEffectivePlanMaxInFlight(1, Number.NaN)).toBe(1);
    expect(resolveEffectivePlanMaxInFlight(undefined, 3)).toBe(3);
    expect(resolveEffectivePlanMaxInFlight(undefined, undefined)).toBeUndefined();
  });
});

describe('createProviderPlanLane（FIFO 并发租约）', () => {
  it('上限 1 时第二个申请排队，释放后放行', async () => {
    const lane = createProviderPlanLane(1);
    const releaseFirst = await lane.acquire();
    expect(lane.inFlight).toBe(1);
    let secondAcquired = false;
    const second = lane.acquire().then((release) => {
      secondAcquired = true;
      return release;
    });
    await flush();
    expect(secondAcquired).toBe(false);
    expect(lane.pending).toBe(1);
    releaseFirst();
    const releaseSecond = await second;
    expect(secondAcquired).toBe(true);
    expect(lane.inFlight).toBe(1);
    expect(lane.pending).toBe(0);
    releaseSecond();
    expect(lane.inFlight).toBe(0);
  });

  it('释放函数幂等：重复调用只让出一次槽位', async () => {
    const lane = createProviderPlanLane(2);
    const release = await lane.acquire();
    expect(lane.inFlight).toBe(1);
    release();
    release();
    expect(lane.inFlight).toBe(0);
  });

  it('无计划上限时不限并发', async () => {
    const lane = createProviderPlanLane(undefined);
    const releaseA = await lane.acquire();
    const releaseB = await lane.acquire();
    // info 无上限租约不记在途计数，释放为空操作
    expect(lane.inFlight).toBe(0);
    expect(lane.pending).toBe(0);
    releaseA();
    releaseB();
  });

  it('非法上限按不限并发处理', async () => {
    const lane = createProviderPlanLane(0);
    const release = await lane.acquire();
    expect(lane.pending).toBe(0);
    release();
  });
});
