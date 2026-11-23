// info 停滞等待者图单测：承诺提问、未承诺排除、父子等待、显式边、传递链路与去重守卫
import {
  buildStalledWaiters,
  StallGuard,
  renderStalledWaitersNotice,
  type StalledWaiterDependencies,
  type StallUnansweredSend,
  type StallWaitEdge,
} from '../stalledWaitersCore';

/** 构造依赖注入 */
function makeDeps(input: {
  edges?: StallWaitEdge[];
  sends?: Record<string, StallUnansweredSend[]>;
  parents?: Record<string, string>;
  lastMessageAt?: Record<string, number>;
}): StalledWaiterDependencies {
  const edges = input.edges ?? [];
  return {
    waitersOn: (agentId) => edges.filter((edge) => edge.on === agentId),
    getAgent: (agentId) => {
      const parentId = input.parents?.[agentId];
      return parentId === undefined
        ? { runStartedAt: 0 }
        : { parentId, runStartedAt: 0 };
    },
    unansweredSends: (waiter) => input.sends?.[waiter] ?? [],
    lastMessageAt: (from, to) => input.lastMessageAt?.[`${from}>${to}`],
  };
}

describe('stalledWaitersCore 构建', () => {
  it('已承诺后续回复的未答提问进入直接等待', () => {
    const deps = makeDeps({
      edges: [{ waiter: 'peer', on: 'main', since: 10 }],
      sends: {
        peer: [{ to: 'main', sentAt: 10, promised: true, ask: 'can you review?', promise: 'later' }],
      },
    });
    const waiters = buildStalledWaiters('main', deps);
    expect(waiters).toHaveLength(1);
    expect(waiters[0]).toMatchObject({
      id: 'peer',
      via: [],
      ask: 'can you review?',
      promise: 'later',
      since: 10,
    });
  });

  it('未承诺的直接提问不进入提醒', () => {
    const deps = makeDeps({
      edges: [{ waiter: 'peer', on: 'main', since: 10 }],
      sends: { peer: [{ to: 'main', sentAt: 10, promised: false }] },
    });
    expect(buildStalledWaiters('main', deps)).toEqual([]);
  });

  it('子代理等待父代理：父代理在等待开始后未再发消息时进入提醒', () => {
    const deps = makeDeps({
      edges: [{ waiter: 'child', on: 'main', since: 50 }],
      parents: { child: 'main' },
      lastMessageAt: { 'main>child': 40 },
    });
    const waiters = buildStalledWaiters('main', deps);
    expect(waiters).toHaveLength(1);
    expect(waiters[0].id).toBe('child');
  });

  it('父代理在等待开始后已发消息时不算停滞', () => {
    const deps = makeDeps({
      edges: [{ waiter: 'child', on: 'main', since: 30 }],
      parents: { child: 'main' },
      lastMessageAt: { 'main>child': 40 },
    });
    expect(buildStalledWaiters('main', deps)).toEqual([]);
  });

  it('显式登记的等待边直接计入', () => {
    const deps = makeDeps({
      edges: [{ waiter: 'peer', on: 'main', since: 99 }],
    });
    const waiters = buildStalledWaiters('main', deps);
    expect(waiters).toHaveLength(1);
    expect(waiters[0]).toMatchObject({ id: 'peer', since: 99 });
  });

  it('间接等待经直接等待者形成传递链路', () => {
    const deps = makeDeps({
      edges: [
        { waiter: 'peer', on: 'main', since: 10 },
        { waiter: 'downstream', on: 'main', via: ['peer'], since: 20 },
      ],
      sends: { peer: [{ to: 'main', sentAt: 10, promised: true }] },
    });
    const waiters = buildStalledWaiters('main', deps);
    expect(waiters.map((waiter) => waiter.id)).toEqual(['peer', 'downstream']);
    expect(waiters[1].via).toEqual(['peer']);
    expect(waiters[1].key).toContain('via');
  });
});

describe('StallGuard 去重', () => {
  const baseWaiter = {
    id: 'peer',
    via: [],
    since: 0,
    key: 'peer\0ask\0',
  };

  it('同一对只提醒一次，新对再次提醒', () => {
    const guard = new StallGuard();
    expect(guard.take([baseWaiter], 1_000)).toContain('peer');
    expect(guard.take([baseWaiter], 2_000)).toBeUndefined();
    expect(guard.take([{ ...baseWaiter, key: 'peer\0ask\0b' }], 3_000)).toContain('peer');
  });

  it('提醒文本包含等待时长与回复指引', () => {
    const now = 125_000;
    const text = renderStalledWaitersNotice([{ ...baseWaiter, since: 65_000 }], now);
    expect(text).toContain('1m0s');
    expect(text).toContain('agent://<id>');
    expect(text.startsWith('<system-notice>')).toBe(true);
  });
});
