// info Effects 队列单测：合并语义、队列位置保持、Later 不计失败、有序阻塞、代数防误删、重启不丢

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { createEffectsStore } from './effectsStore';
import { createEffects, FAILURES_BEFORE_ERROR, Later, type Effects } from './effectsCore';
import { createHealthBoard, type HealthBoard } from './healthBoard';

describe('Effects 持久副作用队列', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let board: HealthBoard;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-effects-'));
    store = openSuperAgentStore(stateDir);
    board = createHealthBoard();
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  /** 造一个可注入时钟的队列（关掉心跳，避免真实计时器干扰注入时钟） */
  const effectsOf = (clock: { t: number }, batchSize?: number): Effects =>
    createEffects({
      store: createEffectsStore(store.db),
      claimHealth: (kind) => board.claim(kind),
      now: () => clock.t,
      tickMs: 0,
      ...(batchSize ? { batchSize } : {}),
    });

  it('同 kind 同 key 合并为一行，代数递增且队列位置不变', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    const seen: string[] = [];
    effects.handle('notice', async (payload) => {
      seen.push(payload.summary);
    });
    effects.enqueue('notice', 'prompts', { value: { v: 1 }, summary: 'first' });
    effects.enqueue('notice', 'prompts', { value: { v: 2 }, summary: 'second' });
    expect(effects.pending('notice', 'prompts')).toBe(true);
    effects.start();
    await effects.idle('notice');
    // info 只执行一次，载荷取最新
    expect(seen).toEqual(['second']);
    expect(effects.pending('notice', 'prompts')).toBe(false);
  });

  it('Later 按初始退避重排且不累加失败次数', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    /** 调用次数 */
    let calls = 0;
    effects.handle(
      'launch',
      async () => {
        calls += 1;
        if (calls === 1) {
          throw new Later('worker slots are full');
        }
      },
      { retry: [5_000, 300_000] },
    );
    effects.enqueue('launch', 'A-1', { ticketId: 'T-1', assignmentId: 'A-1' });
    effects.start();
    await effects.idle('launch');
    // info 第一次被 Later 挡住，仍在队列里
    expect(calls).toBe(1);
    expect(effects.pending('launch', 'A-1')).toBe(true);
    // info 失败次数仍为 0，健康项不报 error
    expect(board.all.launch?.state).toBe('ready');

    clock.t += 5_000;
    await effects.idle('launch');
    expect(calls).toBe(2);
    expect(effects.pending('launch', 'A-1')).toBe(false);
  });

  it('普通失败按指数退避重试，连续失败达阈值后健康项报 error', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    /** 调用次数 */
    let calls = 0;
    effects.handle(
      'delivery',
      async () => {
        calls += 1;
        throw new Error('boom');
      },
      { retry: [1_000, 60_000] },
    );
    effects.enqueue('delivery', 'T-1', { ticketId: 'T-1' });
    effects.start();

    // info 第一次失败后 due = 1000 + 1000
    await effects.idle('delivery');
    expect(calls).toBe(1);
    expect(effects.pending('delivery', 'T-1')).toBe(true);

    // info 连续跑到阈值
    for (let i = 1; i <= FAILURES_BEFORE_ERROR; i += 1) {
      clock.t += 60_000;
      await effects.idle('delivery');
    }
    expect(calls).toBeGreaterThanOrEqual(FAILURES_BEFORE_ERROR);
    expect(board.all.delivery?.state).toBe('error');
  });

  it('quiet 的 kind 连续失败不报健康 error', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    effects.handle(
      'delivery',
      async () => {
        throw new Error('boom');
      },
      { retry: [1_000, 1_000], quiet: true },
    );
    effects.enqueue('delivery', 'T-1', { ticketId: 'T-1' });
    effects.start();
    for (let i = 0; i <= FAILURES_BEFORE_ERROR; i += 1) {
      clock.t += 10_000;
      await effects.idle('delivery');
    }
    // info delivery 的失败已显示在工单上，不重复报健康
    expect(board.all.delivery?.state).toBe('ready');
  });

  it('有序 kind 失败时阻塞同 kind 后续行', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    const order: string[] = [];
    /** 第一条是否已失败过一次 */
    let failedOnce = false;
    effects.handle(
      'relay',
      async (payload) => {
        order.push(payload.text);
        if (payload.text === 'first' && !failedOnce) {
          failedOnce = true;
          throw new Error('boom');
        }
      },
      { ordered: true, retry: [1_000, 60_000] },
    );
    effects.enqueue('relay', 'r1', { text: 'first' });
    effects.enqueue('relay', 'r2', { text: 'second' });
    effects.start();
    await effects.idle('relay');
    // info 第一条失败后，第二条不得越序执行
    expect(order).toEqual(['first']);
    expect(effects.pending('relay', 'r2')).toBe(true);

    clock.t += 1_000;
    await effects.idle('relay');
    // info 第一条重试成功后，第二条才放行
    expect(order).toEqual(['first', 'first', 'second']);
  });

  it('有序 kind 在最早一行持续失败时，后续行一直不执行', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    const order: string[] = [];
    effects.handle(
      'relay',
      async (payload) => {
        order.push(payload.text);
        if (payload.text === 'first') {
          throw new Error('boom');
        }
      },
      { ordered: true, retry: [1_000, 60_000] },
    );
    effects.enqueue('relay', 'r1', { text: 'first' });
    effects.enqueue('relay', 'r2', { text: 'second' });
    effects.start();
    for (let i = 0; i < 3; i += 1) {
      clock.t += 60_000;
      await effects.idle('relay');
    }
    // info 首轮失败后每条重试都仍是 first，后续行从未执行
    expect(order.length).toBeGreaterThanOrEqual(2);
    expect(order.every((text) => text === 'first')).toBe(true);
    expect(effects.pending('relay', 'r2')).toBe(true);
  });

  it('无序 kind 的失败不阻塞其他行', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    const done: string[] = [];
    effects.handle(
      'delivery',
      async (payload) => {
        if (payload.ticketId === 'T-1') {
          throw new Error('boom');
        }
        done.push(payload.ticketId);
      },
      { limit: () => 4, retry: [1_000, 60_000] },
    );
    effects.enqueue('delivery', 'T-1', { ticketId: 'T-1' });
    effects.enqueue('delivery', 'T-2', { ticketId: 'T-2' });
    effects.start();
    await effects.idle('delivery');
    // info T-2 不受 T-1 失败影响
    expect(done).toEqual(['T-2']);
    expect(effects.pending('delivery', 'T-1')).toBe(true);
  });

  it('运行中被重新入队时，旧尝试不会删掉新载荷（代数防护）', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    /** 已执行载荷 */
    const seen: string[] = [];
    /** 每次执行时把载荷换成下一个，模拟运行期间持续补充信息 */
    effects.handle('assessment', async (payload) => {
      seen.push(payload.triggerId);
      if (payload.triggerId === 'trg-1') {
        effects.enqueue('assessment', 'E-1', { triggerId: 'trg-2' });
      }
    });
    effects.enqueue('assessment', 'E-1', { triggerId: 'trg-1' });
    effects.start();
    // info 第一轮执行后，运行中入队的新载荷未被误删
    await effects.idle('assessment');
    expect(seen).toEqual(['trg-1', 'trg-2']);
    expect(effects.pending('assessment', 'E-1')).toBe(false);
  });

  it('运行中入队的新载荷在旧尝试结束后仍保留（代数不匹配不删除）', async () => {
    const clock = { t: 1_000 };
    const store2 = createEffectsStore(store.db);
    /** 已执行载荷 */
    const seen: string[] = [];
    /** 首次执行时挂起，等待外部入队后再放行 */
    let release: (() => void) | undefined;
    const effects = createEffects({
      store: store2,
      claimHealth: (kind) => board.claim(`second:${kind}`),
      now: () => clock.t,
      tickMs: 0,
    });
    effects.handle('assessment', async (payload) => {
      seen.push(payload.triggerId);
      if (payload.triggerId === 'trg-1') {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
    });
    effects.enqueue('assessment', 'E-9', { triggerId: 'trg-1' });
    effects.start();
    // info 等第一轮真正跑起来
    while (!release) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    // info 旧尝试仍在跑时更新载荷：代数 +1，队列里出现新载荷
    effects.enqueue('assessment', 'E-9', { triggerId: 'trg-9' });
    release();
    await effects.idle('assessment');
    // info 旧尝试按 (seq, generation) 精确匹配失败，不删新行；新载荷随后被执行
    expect(seen).toEqual(['trg-1', 'trg-9']);
    expect(effects.pending('assessment', 'E-9')).toBe(false);
  });

  it('limit 为 0 时不执行（暂停语义）', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    /** 暂停开关 */
    let paused = true;
    /** 执行次数 */
    let calls = 0;
    effects.handle(
      'assessment',
      async () => {
        calls += 1;
      },
      { limit: () => (paused ? 0 : 4) },
    );
    effects.enqueue('assessment', 'E-1', { triggerId: 'trg-1' });
    effects.start();
    await effects.idle('assessment');
    expect(calls).toBe(0);
    expect(effects.pending('assessment', 'E-1')).toBe(true);

    paused = false;
    effects.kick();
    await effects.idle('assessment');
    expect(calls).toBe(1);
  });

  it('未开始处理时入队的行留库，重启后不丢', async () => {
    const clock = { t: 1_000 };
    const first = effectsOf(clock);
    first.enqueue('reply', 'R-1', {});
    // info 未 start 即视为进程退出前的排队状态
    expect(first.pending('reply', 'R-1')).toBe(true);

    // info 新实例：handler 重新注册后仍能取到旧行
    const second = effectsOf(clock);
    /** 已发送消息 key */
    const sent: string[] = [];
    second.handle('reply', async (_payload, key) => {
      sent.push(key);
    });
    second.start();
    await second.idle('reply');
    expect(sent).toEqual(['R-1']);
  });

  it('cancel 丢弃待执行行', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    /** 执行次数 */
    let calls = 0;
    effects.handle('notice', async () => {
      calls += 1;
    });
    effects.enqueue('notice', 'prompts', { value: {}, summary: 'x' });
    effects.cancel('notice', 'prompts');
    effects.start();
    await effects.idle('notice');
    expect(calls).toBe(0);
    expect(effects.pending('notice', 'prompts')).toBe(false);
  });

  it('drain 停止派发但保留待执行行', async () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    /** 执行次数 */
    let calls = 0;
    effects.handle('notice', async () => {
      calls += 1;
    });
    await effects.drain();
    effects.enqueue('notice', 'prompts', { value: {}, summary: 'x' });
    effects.start();
    await effects.idle('notice');
    // info 已 drain 的实例不再派发
    expect(calls).toBe(0);
    expect(effects.pending('notice', 'prompts')).toBe(true);
  });

  it('同一 kind 注册两次抛错', () => {
    const clock = { t: 1_000 };
    const effects = effectsOf(clock);
    effects.handle('reply', async () => undefined);
    expect(() => effects.handle('reply', async () => undefined)).toThrow(/already have a handler/);
  });
});
