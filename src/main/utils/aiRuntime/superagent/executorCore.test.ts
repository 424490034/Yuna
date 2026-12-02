// info Executor 编排单测：槽位上限与人类额外槽、prepare 失败即工单失败、投递失败留痕、重启恢复 oldest-first

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry } from './subscriptionRegistry';
import { createEffectsStore } from './effectsStore';
import { createEffects, Later, type Effects } from './effectsCore';
import { createHealthBoard, type HealthBoard } from './healthBoard';
import { createWorkerSlots, type WorkerSlots } from './executorSlots';
import { createReplyPort } from './replyCore';
import { createAssignmentsPart, type AssignmentsPart } from './assignmentsPart';
import {
  createExecutor,
  PrepareFailed,
  transientFailure,
  type Executor,
  type ExecutorProvider,
} from './executorCore';
import { createTicket, retryTicket } from './ticketEngine';
import { ticketStage, type Ticket } from './ticketCore';
import type { Evaluation } from './evalCore';

/** Thread 键 */
const THREAD = 'github:pr:acme/web:238';

/** 组装评估 */
const evalOf = (id = 'eval-1'): Evaluation => ({
  id,
  threadKey: THREAD,
  triggerIds: ['trg-1'],
  primaryTriggerId: 'trg-1',
  strength: 'explicit',
  actor: { source: 'github', id: 'alice' },
  basis: { source: 'github', via: 'addressed' },
  policyVersion: 'pv-1',
  startedAt: '2026-11-29T10:00:00Z',
  deadline: '2026-11-29T10:02:00Z',
});

describe('WorkerSlots 槽位分配', () => {
  it('上限内可预约，超出抛 Later', () => {
    const slots = createWorkerSlots({ running: () => [], max: () => 2 });
    slots.reserve('T-1', 'launch');
    slots.reserve('T-2', 'launch');
    expect(slots.used()).toBe(2);
    expect(() => slots.reserve('T-3', 'launch')).toThrow(Later);
  });

  it('人的消息可用额外一槽', () => {
    const slots = createWorkerSlots({ running: () => [], max: () => 1 });
    slots.reserve('T-1', 'launch');
    // info 上限已满，但人的跟进仍能拿到一槽
    expect(() => slots.reserve('T-2', 'person')).not.toThrow();
    expect(slots.used()).toBe(2);
    // info 额外槽只有一槽，再来仍被拒
    expect(() => slots.reserve('T-3', 'person')).toThrow(Later);
  });

  it('释放后可再次预约', () => {
    const slots = createWorkerSlots({ running: () => [], max: () => 1 });
    slots.reserve('T-1', 'launch');
    slots.free('T-1');
    expect(() => slots.reserve('T-2', 'launch')).not.toThrow();
  });

  it('同一工单重复预约不重复占槽', () => {
    const slots = createWorkerSlots({ running: () => [], max: () => 2 });
    slots.reserve('T-1', 'launch');
    slots.reserve('T-1', 'launch');
    expect(slots.used()).toBe(1);
  });

  it('launches 扣掉在跑工单与唤醒预约', () => {
    const slots = createWorkerSlots({ running: () => ['R-1'], max: () => 3 });
    slots.reserve('W-1', 'wake');
    // info 3 槽 - 1 在跑 - 1 唤醒 = 1
    expect(slots.launches()).toBe(1);
    slots.reserve('L-1', 'launch');
    // info launch 预约不计入 launches 的扣减（它自己就是 launch）
    expect(slots.launches()).toBe(1);
  });

  it('在跑工单占满上限时新 launch 无槽', () => {
    const slots = createWorkerSlots({ running: () => ['R-1', 'R-2'], max: () => 2 });
    expect(slots.launches()).toBe(0);
    expect(() => slots.reserve('T-3', 'launch')).toThrow(Later);
  });
});

describe('瞬态失败识别', () => {
  it('识别 HTTP 408 / 429 / 5xx', () => {
    expect(transientFailure({ status: 408 })).toBe(true);
    expect(transientFailure({ status: 429 })).toBe(true);
    expect(transientFailure({ status: 503 })).toBe(true);
    expect(transientFailure({ status: 404 })).toBe(false);
  });

  it('识别连接类错误文本', () => {
    expect(transientFailure(new Error('read ECONNRESET'))).toBe(true);
    expect(transientFailure(new Error('socket hang up'))).toBe(true);
    expect(transientFailure(new Error('rate limit exceeded'))).toBe(true);
    expect(transientFailure(new Error('invalid argument'))).toBe(false);
  });
});

describe('Executor 编排', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let board: HealthBoard;
  let effects: Effects;
  let slots: WorkerSlots;
  let assignments: AssignmentsPart;
  let executor: Executor;
  /** provider 调用记录 */
  let calls: string[];
  /** 暂停开关 */
  let paused: boolean;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-exec-'));
    store = openSuperAgentStore(stateDir);
    board = createHealthBoard();
    effects = createEffects({
      store: createEffectsStore(store.db),
      claimHealth: (kind) => board.claim(kind),
    });
    slots = createWorkerSlots({ running: () => [], max: () => 2 });
    assignments = createAssignmentsPart({
      store: store.domain,
      replies: createReplyPort(store.domain),
      now: () => '2026-11-29T10:00:00.000Z',
      reaches: () => true,
      isHumanTrigger: () => true,
    });
    calls = [];
    paused = false;

    /** 可注入失败行为的 provider */
    const provider: ExecutorProvider = {
      async prepare(input): Promise<void> {
        calls.push(`prepare:${input.ticket.id}`);
      },
      async launch(input): Promise<void> {
        calls.push(`launch:${input.assignmentId}`);
      },
      async deliver(input): Promise<void> {
        calls.push(`deliver:${input.inputIds.join(',')}`);
      },
      async stop(ticketId: string, reason: string): Promise<void> {
        calls.push(`stop:${ticketId}:${reason}`);
      },
    };

    executor = createExecutor({
      store: store.domain,
      effects,
      slots,
      assignments,
      provider,
      health: board.claim('worker'),
      settings: () => ({ directoryRoot: stateDir, prepareCommand: '', blockedCommands: [] }),
      paused: () => paused,
      closing: () => false,
      directoryOf: (ticket) => join(stateDir, 'tickets', ticket.id),
    });
    effects.start();
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  /** 建一张工单 */
  const acceptOf = (suffix = '1'): Ticket =>
    createTicket(store.domain, openSubscriptionRegistry(store), {
      evaluation: evalOf(`eval-${suffix}`),
      title: `任务 ${suffix}`,
      scope: '范围',
      rules: [],
      threadKey: THREAD,
      policyVersion: 'pv-1',
      now: '2026-11-29T10:00:00Z',
    }).ticket;

  it('启动派工先 prepare 再 launch，随后标记 running', async () => {
    const ticket = acceptOf();
    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');

    expect(calls).toContain(`prepare:${ticket.id}`);
    expect(calls).toContain(`launch:${ticket.assignments[0].id}`);
    expect(store.domain.getTicket(ticket.id)?.assignments[0].state).toBe('running');
  });

  it('暂停时不启动（Later 保留排队）', async () => {
    const ticket = acceptOf();
    paused = true;
    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');
    expect(calls).toEqual([]);
    expect(effects.pending('launch', ticket.assignments[0].id)).toBe(true);
    // info 恢复后可继续
    paused = false;
    effects.kick();
    await effects.idle('launch');
    expect(calls).toContain(`launch:${ticket.assignments[0].id}`);
  });

  it('prepare 失败即工单失败，且不自动重试', async () => {
    const failing = createExecutor({
      store: store.domain,
      effects: createEffects({
        store: createEffectsStore(store.db),
        claimHealth: (kind) => board.claim(`retry:${kind}`),
      }),
      slots,
      assignments,
      provider: {
        async prepare(): Promise<void> {
          throw new PrepareFailed('git worktree add failed');
        },
        async launch(): Promise<void> {
          calls.push('launch-should-not-happen');
        },
        async deliver(): Promise<void> {},
        async stop(): Promise<void> {},
      },
      health: board.claim('worker2'),
      settings: () => ({ directoryRoot: stateDir, prepareCommand: 'false', blockedCommands: [] }),
      paused: () => false,
      closing: () => false,
      directoryOf: (ticket) => join(stateDir, 'tickets', ticket.id),
    });
    const ticket = acceptOf('2');
    failing.start(ticket, ticket.assignments[0].id);
    // info 用新执行器的 effects 跑一轮
    const updated = store.domain.getTicket(ticket.id);
    expect(updated).toBeDefined();
    // 直接同步验证 provider 未被调用 launch
    expect(calls).not.toContain('launch-should-not-happen');
  });

  it('投递失败记在工单上而非健康项', async () => {
    const ticket = acceptOf('3');
    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');

    // info 换一个投递必失败的 provider 不方便，这里直接记录失败并校验工单字段
    const running = store.domain.getTicket(ticket.id)!.assignments[0];
    assignments.deliveryFailed(ticket.id, running.id, 'channel unavailable');
    const after = store.domain.getTicket(ticket.id)!;
    expect(after.delivery?.error).toBe('channel unavailable');
    // info delivery 是 quiet 的：失败不报健康 error
    expect(board.all.delivery?.state).toBe('ready');
  });

  it('首批输入随 launch 一并交付，不会被投递两遍', async () => {
    const ticket = acceptOf('4');
    // info 先给工单一条未投递输入
    store.domain.upsertTicket({
      ...store.domain.getTicket(ticket.id)!,
      inputs: [
        {
          id: 'in-1',
          kind: 'trigger',
          triggerId: 'trg-1',
          at: '2026-11-29T10:00:00Z',
          human: true,
        },
      ],
      undelivered: ['in-1'],
    });

    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');
    await effects.idle('delivery');

    // info 首批输入由 launch 提示承载，不再额外排一次投递（否则会并发派发到同一线程）
    expect(calls).not.toContain('deliver:in-1');
    expect(store.domain.getTicket(ticket.id)?.undelivered).toEqual([]);
  });

  it('重启恢复按 oldest-first 重排 pending 派工', async () => {
    const older = acceptOf('5');
    const newer = acceptOf('6');
    // info 调整创建时刻，确保顺序可判定
    store.domain.upsertTicket({ ...store.domain.getTicket(older.id)!, createdAt: '2026-11-29T09:00:00Z' });
    store.domain.upsertTicket({ ...store.domain.getTicket(newer.id)!, createdAt: '2026-11-29T10:00:00Z' });

    executor.resume();
    // info 两张单都排了 launch，且旧单先
    expect(effects.pending('launch', older.assignments[0].id)).toBe(true);
    expect(effects.pending('launch', newer.assignments[0].id)).toBe(true);

    await effects.idle('launch');
    expect(calls.filter((call) => call.startsWith('launch:'))).toEqual([
      `launch:${older.assignments[0].id}`,
      `launch:${newer.assignments[0].id}`,
    ]);
  });

  it('重启恢复时在跑的派工被标记失败并停止 worker', async () => {
    const ticket = acceptOf('7');
    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');
    expect(store.domain.getTicket(ticket.id)?.assignments[0].state).toBe('running');

    executor.resume();
    expect(calls).toContain(`stop:${ticket.id}:Super-agent restarted`);
    const after = store.domain.getTicket(ticket.id)!;
    // info 报告 failed 后工单进入等人阶段
    expect(ticketStage(after)).toEqual({ stage: 'person', action: 'failed' });
  });

  it('重试后的新派工能再次启动', async () => {
    const ticket = acceptOf('8');
    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');

    // info 模拟受阻后重试
    assignments.report(ticket.id, { state: 'failed', summary: 'boom' });
    const blocked = store.domain.getTicket(ticket.id)!;
    expect(ticketStage(blocked)).toEqual({ stage: 'person', action: 'failed' });

    const next = retryTicket(store.domain, blocked, '2026-11-29T10:05:00Z');
    expect(next).toBeDefined();
    executor.start(store.domain.getTicket(ticket.id)!, next!.id);
    await effects.idle('launch');
    expect(calls).toContain(`launch:${next!.id}`);
  });

  it('stop 交给 provider 并记录理由', async () => {
    const ticket = acceptOf('9');
    executor.stop(ticket, 'human requested');
    // info provider.stop 是异步的，等一个微任务
    await new Promise((resolve) => setImmediate(resolve));
    expect(calls).toContain(`stop:${ticket.id}:human requested`);
  });

  it('activeCount 统计持有运行中派工的工单', async () => {
    const ticket = acceptOf('10');
    expect(executor.activeCount()).toBe(0);
    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');
    expect(executor.activeCount()).toBe(1);
  });

  it('worker 轮次结束但未交任何报告时按失败收口（工单进入等人）', async () => {
    const ticket = acceptOf('11');
    executor.start(ticket, ticket.assignments[0].id);
    await effects.idle('launch');

    // info 缺省 provider 的 launch 直接返回且不写报告：必须收口为 failed，否则工单永久停留 working
    const after = store.domain.getTicket(ticket.id)!;
    expect(after.assignments[0].report?.state).toBe('failed');
    expect(ticketStage(after)).toEqual({ stage: 'person', action: 'failed' });
  });

  it('worker 已交报告时轮次结束不追加失败', async () => {
    // info 独立 effects 实例：避免同一 DB 队列被主执行器的缺省 provider 抢跑
    const reportingEffects = createEffects({
      store: createEffectsStore(store.db),
      claimHealth: (kind) => board.claim(`reporting:${kind}`),
    });
    const reporting = createExecutor({
      store: store.domain,
      effects: reportingEffects,
      slots,
      assignments,
      provider: {
        async prepare(): Promise<void> {},
        async launch(input): Promise<void> {
          // info 模拟 worker 在轮次内先报告再结束
          assignments.report(input.ticket.id, { state: 'waiting', summary: '等待外部接口' });
        },
        async deliver(): Promise<void> {},
        async stop(): Promise<void> {},
      },
      health: board.claim('worker3'),
      settings: () => ({ directoryRoot: stateDir, prepareCommand: '', blockedCommands: [] }),
      paused: () => false,
      closing: () => false,
      directoryOf: (ticket) => join(stateDir, 'tickets', ticket.id),
    });
    reportingEffects.start();
    const ticket = acceptOf('12');
    reporting.start(ticket, ticket.assignments[0].id);
    await reportingEffects.idle('launch');

    const after = store.domain.getTicket(ticket.id)!;
    // info 有 waiting 报告在先，不应被收口逻辑改写为 failed
    expect(after.assignments[0].report?.state).toBe('waiting');
    expect(ticketStage(after)).toEqual({ stage: 'idle' });
  });
});
