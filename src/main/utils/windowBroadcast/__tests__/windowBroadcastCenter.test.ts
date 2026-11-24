// info 窗口广播中心单测：订阅裁剪、窗口关闭清理、进度节流与终态补丁

import {
  WindowBroadcastCenter,
  type BroadcastTarget,
} from '../windowBroadcastCenter';

/** 一次发送记录 */
interface SendRecord {
  /** 通道名 */
  channel: string;
  /** 原样载荷参数 */
  args: readonly unknown[];
}

/** 假广播目标 */
interface FakeTarget extends BroadcastTarget {
  /** 发送记录集合 */
  sends: SendRecord[];
  /** 存活开关（可变，模拟窗口关闭） */
  state: { alive: boolean };
}

/** 创建假窗口目标 */
const createTarget = (winId: string): FakeTarget => {
  // info 存活开关
  const state = { alive: true };
  // info 发送记录
  const sends: SendRecord[] = [];
  return {
    winId,
    state,
    sends,
    isAlive: () => state.alive,
    send: (channel, args) => {
      sends.push({ channel, args });
    },
  };
};

/** 创建 10 个窗口目标 */
const createTenTargets = (): FakeTarget[] =>
  Array.from({ length: 10 }, (_, index) => createTarget(`win-${index}`));

/** 汇总全部目标的发送条数 */
const totalSends = (targets: readonly FakeTarget[]): number =>
  targets.reduce((sum, target) => sum + target.sends.length, 0);

/** 构造一次广播请求 */
const buildRequest = (
  targets: readonly FakeTarget[],
  options: {
    topic?: string;
    winIds?: ReadonlySet<string>;
    throttleMs?: number;
    throttleKey?: string;
    immediate?: boolean;
    args?: readonly unknown[];
  } = {},
) => ({
  channel: options.topic ?? 'test:channel',
  args: options.args ?? [{ value: 1 }],
  scope: 'yuna' as const,
  targets,
  topic: options.topic ?? 'test:topic',
  winIds: options.winIds,
  throttleMs: options.throttleMs,
  throttleKey: options.throttleKey,
  immediate: options.immediate,
});

describe('WindowBroadcastCenter 订阅裁剪', () => {
  // info 每例新建中心，隔离订阅表与节流队列
  let center: WindowBroadcastCenter;

  beforeEach(() => {
    center = new WindowBroadcastCenter();
  });

  it('未订阅主题保持全量语义：10 窗全部收到', () => {
    // info 10 个候选窗口
    const targets = createTenTargets();
    // info 从未订阅的主题
    center.broadcast(buildRequest(targets));
    expect(totalSends(targets)).toBe(10);
  });

  it('订阅后仅向 3 个订阅窗口扇出，10 窗扇出降为 3', () => {
    // info 10 个候选窗口
    const targets = createTenTargets();
    // info 仅前 3 个窗口订阅
    [0, 1, 2].forEach((index) => center.subscribe('yuna', 'test:topic', `win-${index}`));

    center.broadcast(buildRequest(targets));

    expect(totalSends(targets)).toBe(3);
    expect(targets[0].sends).toHaveLength(1);
    expect(targets[1].sends).toHaveLength(1);
    expect(targets[2].sends).toHaveLength(1);
    expect(targets[3].sends).toHaveLength(0);
  });

  it('显式 winIds 优先于订阅表', () => {
    // info 10 个候选窗口
    const targets = createTenTargets();
    // info 订阅 3 个窗口
    [0, 1, 2].forEach((index) => center.subscribe('yuna', 'test:topic', `win-${index}`));

    center.broadcast(
      buildRequest(targets, {
        winIds: new Set(['win-7']),
      }),
    );

    expect(totalSends(targets)).toBe(1);
    expect(targets[7].sends).toHaveLength(1);
  });

  it('取消订阅后剩余订阅窗口继续接收，已取消窗口不再接收', () => {
    // info 10 个候选窗口
    const targets = createTenTargets();
    // info 3 个窗口订阅后取消其中一个
    [0, 1, 2].forEach((index) => center.subscribe('yuna', 'test:topic', `win-${index}`));
    center.unsubscribe('yuna', 'test:topic', 'win-1');

    center.broadcast(buildRequest(targets));

    expect(totalSends(targets)).toBe(2);
    expect(targets[1].sends).toHaveLength(0);
  });

  it('窗口关闭清理后订阅表移除该窗口，且不投递已销毁窗口', () => {
    // info 3 个候选窗口
    const targets = createTenTargets().slice(0, 3);
    [0, 1, 2].forEach((index) => center.subscribe('yuna', 'test:topic', `win-${index}`));

    // info 模拟 win-0 关闭：清理订阅并标记销毁
    center.removeWindow('yuna', 'win-0');
    targets[0].state.alive = false;

    center.broadcast(buildRequest(targets));

    expect(targets[0].sends).toHaveLength(0);
    expect(targets[1].sends).toHaveLength(1);
    expect(targets[2].sends).toHaveLength(1);
    expect(center.getSubscribedWinIds('yuna', 'test:topic')?.has('win-0')).toBe(false);
  });

  it('订阅主题全部取消后不再回退全量广播（仍保持主题裁剪）', () => {
    // info 3 个候选窗口
    const targets = createTenTargets().slice(0, 3);
    center.subscribe('yuna', 'test:topic', 'win-0');
    center.unsubscribe('yuna', 'test:topic', 'win-0');

    center.broadcast(buildRequest(targets));

    expect(totalSends(targets)).toBe(0);
    expect(center.isTopicScoped('yuna', 'test:topic')).toBe(true);
  });

  it('单窗口发送异常不影响其余窗口', () => {
    // info 两个候选窗口，其中一个发送抛错
    const broken = createTarget('win-broken');
    broken.send = () => {
      throw new Error('window gone');
    };
    const healthy = createTarget('win-healthy');

    center.broadcast(buildRequest([broken, healthy]));

    expect(healthy.sends).toHaveLength(1);
  });

  it('不同作用域订阅互不影响', () => {
    // info 两个候选窗口
    const targets = createTenTargets().slice(0, 2);
    // info 仅 global 作用域订阅 win-0
    center.subscribe('global', 'test:topic', 'win-0');

    center.broadcast(buildRequest(targets));

    // info yuna 作用域未订阅，保持全量
    expect(totalSends(targets)).toBe(2);
  });
});

describe('WindowBroadcastCenter 进度节流', () => {
  // info 每例新建中心并使用假定时器
  let center: WindowBroadcastCenter;

  beforeEach(() => {
    jest.useFakeTimers();
    center = new WindowBroadcastCenter();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('节流窗口内多次补丁合并为最后一次', () => {
    // info 单个候选窗口
    const targets = [createTarget('win-0')];

    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 1 }] }));
    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 2 }] }));
    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 3 }] }));

    // info 节流窗口未到期前不发送
    expect(targets[0].sends).toHaveLength(0);
    // info 到期后仅发送最后一次补丁
    jest.advanceTimersByTime(150);
    expect(targets[0].sends).toHaveLength(1);
    expect(targets[0].sends[0].args).toEqual([{ p: 3 }]);
  });

  it('节流到期后新补丁开启新窗口', () => {
    // info 单个候选窗口
    const targets = [createTarget('win-0')];

    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 1 }] }));
    jest.advanceTimersByTime(150);
    expect(targets[0].sends).toHaveLength(1);

    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 2 }] }));
    expect(targets[0].sends).toHaveLength(1);
    jest.advanceTimersByTime(150);
    expect(targets[0].sends).toHaveLength(2);
    expect(targets[0].sends[1].args).toEqual([{ p: 2 }]);
  });

  it('终态立即发送并先冲刷同键积压补丁，顺序为补丁后终态', () => {
    // info 单个候选窗口
    const targets = [createTarget('win-0')];

    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 1 }] }));
    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 2 }] }));
    center.broadcast(
      buildRequest(targets, {
        throttleMs: 150,
        throttleKey: 'patch',
        args: [{ p: 2, phase: 'done' }],
        immediate: true,
      }),
    );

    // info 积压补丁 + 终态各一次
    expect(targets[0].sends).toHaveLength(2);
    expect(targets[0].sends[0].args).toEqual([{ p: 2 }]);
    expect(targets[0].sends[1].args).toEqual([{ p: 2, phase: 'done' }]);
    expect(center.hasPendingThrottle('patch')).toBe(false);

    // info 终态已立即发送，后续定时器不再补发
    jest.runOnlyPendingTimers();
    expect(targets[0].sends).toHaveLength(2);
  });

  it('不同节流键互不覆盖且可分别冲刷', () => {
    // info 两个候选窗口
    const targets = [createTarget('win-0')];

    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'a', args: [{ p: 'a' }] }));
    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'b', args: [{ p: 'b' }] }));

    center.flushThrottle('a');
    expect(targets[0].sends).toHaveLength(1);
    expect(targets[0].sends[0].args).toEqual([{ p: 'a' }]);

    center.flushThrottle();
    expect(targets[0].sends).toHaveLength(2);
    expect(targets[0].sends[1].args).toEqual([{ p: 'b' }]);
  });

  it('reset 清空积压与订阅，定时器不再补发', () => {
    // info 单个候选窗口
    const targets = [createTarget('win-0')];
    center.subscribe('yuna', 'test:topic', 'win-0');
    center.broadcast(buildRequest(targets, { throttleMs: 150, throttleKey: 'patch', args: [{ p: 1 }] }));

    center.reset();

    expect(center.hasPendingThrottle()).toBe(false);
    expect(center.isTopicScoped('yuna', 'test:topic')).toBe(false);
    // info 定时器已取消，不再产生发送
    jest.runOnlyPendingTimers();
    expect(targets[0].sends).toHaveLength(0);
  });
});
