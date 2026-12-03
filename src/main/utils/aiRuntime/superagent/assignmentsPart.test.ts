// info Assignments part 单测：报告校验、ready 的结束路径（无跟随 Thread 直接完成 / 有跟随则等它们关闭）

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry, type SubscriptionRegistry } from './subscriptionRegistry';
import { createAssignmentsPart, followsDone, ReportRefusal } from './assignmentsPart';
import { createReplyPort } from './replyCore';
import { createTicket } from './ticketEngine';
import { ticketStage, type Ticket } from './ticketCore';
import type { Evaluation } from './evalCore';

/** Thread 键 */
const THREAD = 'github:pr:acme/web:238';

/** 组装评估 */
const evalOf = (): Evaluation => ({
  id: 'eval-1',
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

describe('Assignments part', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let registry: SubscriptionRegistry;
  let part: ReturnType<typeof createAssignmentsPart>;
  let ticket: Ticket;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-assign-'));
    store = openSuperAgentStore(stateDir);
    registry = openSubscriptionRegistry(store);
    part = createAssignmentsPart({
      store: store.domain,
      replies: createReplyPort(store.domain),
      now: () => '2026-11-29T10:00:00.000Z',
      // info 本组只验证报告与结束路径，Trigger 归属判定恒真
      reaches: () => true,
      isHumanTrigger: () => true,
    });
    ticket = createTicket(store.domain, registry, {
      evaluation: evalOf(),
      title: '修复按钮间距',
      scope: '登录页',
      rules: [],
      threadKey: THREAD,
      policyVersion: 'pv-1',
      now: '2026-11-29T10:00:00Z',
    }).ticket;
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('派工开始后工单进入进行中', () => {
    part.started(ticket.id, ticket.assignments[0].id);
    const current = store.domain.getTicket(ticket.id)!;
    expect(current.assignments[0].state).toBe('running');
    expect(ticketStage(current)).toEqual({ stage: 'working' });
  });

  it('无跟随 Thread 时 ready 报告直接完成工单', () => {
    part.started(ticket.id, ticket.assignments[0].id);
    const updated = part.report(ticket.id, { state: 'ready', summary: '改好了' });
    expect(updated.ended?.outcome).toBe('completed');
  });

  it('报告落库即外发工单事件（waiting 带提问，ready 转结束事件）', () => {
    const events: Array<{ kind: string; subject: string; payload?: Record<string, unknown> }> = [];
    const emitting = createAssignmentsPart({
      store: store.domain,
      replies: createReplyPort(store.domain),
      now: () => '2026-11-29T10:00:00.000Z',
      reaches: () => true,
      isHumanTrigger: () => true,
      emit: (event) => events.push(event),
    });
    emitting.started(ticket.id, ticket.assignments[0].id);
    // waiting + 提问：ticket-updated 载荷带问题
    emitting.report(ticket.id, {
      state: 'waiting',
      summary: '需要确认样式',
      question: '按钮间距用 8px 还是 12px',
    });
    const first = events.find((event) => event.kind === 'ticket-updated');
    expect(first?.subject).toBe(ticket.id);
    expect(first?.payload?.state).toBe('waiting');
    expect(first?.payload?.question).toBe('按钮间距用 8px 还是 12px');
    // ready：无跟随直接结束 → ticket-ended 载荷带结局
    emitting.report(ticket.id, { state: 'ready', summary: '改好了' });
    const ended = events.find((event) => event.kind === 'ticket-ended');
    expect(ended?.subject).toBe(ticket.id);
    expect(ended?.payload?.outcome).toBe('completed');
  });

  it('有跟随 Thread 时 ready 报告不结束工单，保持等人审阅', () => {
    part.follow(ticket.id, 'github:pr:acme/web:300', true);
    part.started(ticket.id, ticket.assignments[0].id);
    const updated = part.report(ticket.id, { state: 'ready', summary: '改好了' });
    // info PR 还开着，工单不能提前结束
    expect(updated.ended).toBeUndefined();
    expect(ticketStage(updated)).toEqual({ stage: 'person', action: 'review' });
  });

  it('跟随的 Thread 全部关闭后按关闭去向结束工单', () => {
    part.follow(ticket.id, 'github:pr:acme/web:300', true);
    part.started(ticket.id, ticket.assignments[0].id);
    part.report(ticket.id, { state: 'ready', summary: '改好了' });
    part.threadClosed('github:pr:acme/web:300', 'merged');
    const current = store.domain.getTicket(ticket.id)!;
    expect(current.ended?.outcome).toBe('merged');
    expect(current.ended?.by).toBe('executor');
  });

  it('未开出自有 Thread 时，要求全部跟随 Thread 都关闭', () => {
    part.follow(ticket.id, 'github:pr:acme/web:300', false);
    part.follow(ticket.id, 'github:pr:acme/web:301', false);
    part.started(ticket.id, ticket.assignments[0].id);
    part.report(ticket.id, { state: 'ready', summary: '改好了' });
    part.threadClosed('github:pr:acme/web:300', 'merged');
    expect(store.domain.getTicket(ticket.id)?.ended).toBeUndefined();
    part.threadClosed('github:pr:acme/web:301', 'closed');
    // info 结局取最近一次关闭的去向
    expect(store.domain.getTicket(ticket.id)?.ended?.outcome).toBe('closed');
  });

  it('dropped 报告在任何情形下都直接结束工单', () => {
    part.follow(ticket.id, 'github:pr:acme/web:300', true);
    part.started(ticket.id, ticket.assignments[0].id);
    part.report(ticket.id, { state: 'dropped', summary: '无需处理' });
    expect(store.domain.getTicket(ticket.id)?.ended?.outcome).toBe('dropped');
  });

  it('提问与结果就绪不能同时出现', () => {
    part.started(ticket.id, ticket.assignments[0].id);
    expect(() =>
      part.report(ticket.id, { state: 'ready', summary: '好了', question: '要合并吗' }),
    ).toThrow(ReportRefusal);
  });

  it('blocked 报告后工单进入受阻等人', () => {
    part.started(ticket.id, ticket.assignments[0].id);
    const updated = part.report(ticket.id, { state: 'blocked', summary: '缺少凭据' });
    expect(ticketStage(updated)).toEqual({ stage: 'person', action: 'blocked' });
  });

  it('followsDone 在无跟随 Thread 时返回 undefined', () => {
    expect(followsDone(ticket)).toBeUndefined();
  });
});
