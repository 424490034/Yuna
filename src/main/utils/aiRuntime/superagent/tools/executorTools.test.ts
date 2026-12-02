// info Executor 工具集单测：无面向人工具、确认前置校验、报告阶段联动、交回幂等、Thread 订阅边界

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './../storeCore';
import { openSubscriptionRegistry, type SubscriptionRegistry } from './../subscriptionRegistry';
import { createReplyPort } from './../replyCore';
import { createAssignmentsPart, type AssignmentsPart } from './../assignmentsPart';
import { buildExecutorTools, EXECUTOR_TOOL_NAMES, humanFacingToolsFound } from './executorTools';
import { executionToolsFound } from './routeToolCore';
import { createTicket, endTicket } from './../ticketEngine';
import { ticketStage, type Ticket } from './../ticketCore';
import type { Evaluation } from './../evalCore';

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

describe('Executor 工具集', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let registry: SubscriptionRegistry;
  let assignments: AssignmentsPart;
  let ticket: Ticket;
  let tools: ReturnType<typeof buildExecutorTools>;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-exec-tools-'));
    store = openSuperAgentStore(stateDir);
    registry = openSubscriptionRegistry(store);
    assignments = createAssignmentsPart({
      store: store.domain,
      replies: createReplyPort(store.domain),
      now: () => '2026-11-29T10:00:00.000Z',
      reaches: (current, triggerId) =>
        current.inputs.some((item) => item.kind === 'trigger' && item.triggerId === triggerId),
      isHumanTrigger: (triggerId) => store.getTrigger(triggerId)?.human === true,
    });
    ticket = createTicket(store.domain, registry, {
      evaluation: evalOf(),
      title: '修复按钮间距',
      scope: '登录页',
      rules: [],
      threadKey: THREAD,
      policyVersion: 'pv-1',
      now: '2026-11-29T10:00:00.000Z',
    }).ticket;
    tools = buildExecutorTools({
      ticket,
      store,
      domain: store.domain,
      registry,
      replies: createReplyPort(store.domain),
      assignments,
      requestPass: () => undefined,
    });
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  /** 落一条人发 Trigger 并投递给工单 */
  const seedHumanTrigger = (id = 'trg-1'): void => {
    store.insertTrigger({
      id,
      source: 'github',
      sourceId: 'acme/web',
      actor: 'alice',
      human: true,
      objectId: `c-${id}`,
      threadKey: THREAD,
      preview: '请修复按钮间距',
      at: '2026-11-29T10:00:00.000Z',
      payload: '{}',
      disposition: 'fanned-out',
      nodeId: 'local',
    });
    const current = store.domain.getTicket(ticket.id)!;
    store.domain.upsertTicket({
      ...current,
      inputs: [{ id: `in-${id}`, kind: 'trigger', triggerId: id, at: '2026-11-29T10:00:00.000Z', human: true }],
      undelivered: [],
    });
  };

  it('工具集不含面向人的工具', () => {
    const names = tools.map((tool) => tool.name);
    expect(humanFacingToolsFound(names)).toEqual([]);
    expect(names).not.toContain('ask_user_question');
    expect(names).not.toContain('present');
  });

  it('工具集不含执行类工具（执行类由 worker 自带工作工具承担）', () => {
    const names = tools.map((tool) => tool.name);
    expect(executionToolsFound(names)).toEqual([]);
  });

  it('工具名与清单一一对应且共 6 个', () => {
    expect(tools.map((tool) => tool.name).sort()).toEqual([...EXECUTOR_TOOL_NAMES].sort());
    expect(tools).toHaveLength(6);
  });

  it('确认人发请求入队一条确认回复', async () => {
    seedHumanTrigger();
    const ack = tools.find((tool) => tool.name === 'orchestrator_ack');
    const result = (await ack?.execute({ trigger_id: 'trg-1', text: '开始处理按钮间距' })) as {
      trigger_id: string;
      acknowledgement: string;
    };
    expect(result.trigger_id).toBe('trg-1');
    expect(result.acknowledgement).toBe('waiting');
    expect(store.domain.listWaitingReceipts()).toHaveLength(1);
  });

  it('机器人消息不能确认', async () => {
    store.insertTrigger({
      id: 'trg-bot',
      source: 'github',
      sourceId: 'acme/web',
      actor: 'deploy[bot]',
      human: false,
      objectId: 'c-bot',
      threadKey: THREAD,
      preview: '构建完成',
      at: '2026-11-29T10:00:00.000Z',
      payload: '{}',
      disposition: 'fanned-out',
      nodeId: 'local',
    });
    const ack = tools.find((tool) => tool.name === 'orchestrator_ack');
    await expect(ack?.execute({ trigger_id: 'trg-bot', text: '收到' })).rejects.toThrow(
      /original human trigger/,
    );
  });

  it('不属于本工单的消息不能确认', async () => {
    // info 落一条 Trigger 但只把另一条投递给工单，确认未到达的那条应被拒
    store.insertTrigger({
      id: 'trg-1',
      source: 'github',
      sourceId: 'acme/web',
      actor: 'alice',
      human: true,
      objectId: 'c-1',
      threadKey: THREAD,
      preview: '别的请求',
      at: '2026-11-29T10:00:00.000Z',
      payload: '{}',
      disposition: 'fanned-out',
      nodeId: 'local',
    });
    seedHumanTrigger('trg-other');
    const ack = tools.find((tool) => tool.name === 'orchestrator_ack');
    await expect(ack?.execute({ trigger_id: 'trg-1', text: '收到' })).rejects.toThrow(
      /does not belong to this worker/,
    );
  });

  it('已结束的工单不能确认', async () => {
    seedHumanTrigger();
    endTicket(store.domain, store.domain.getTicket(ticket.id)!, {
      by: 'human',
      outcome: 'stopped',
      now: '2026-11-29T10:05:00.000Z',
    });
    const ack = tools.find((tool) => tool.name === 'orchestrator_ack');
    await expect(ack?.execute({ trigger_id: 'trg-1', text: '收到' })).rejects.toThrow(/ended/);
  });

  it('报告 ready 且无跟随 Thread 时完成工单', async () => {
    assignments.started(ticket.id, ticket.assignments[0].id);
    const report = tools.find((tool) => tool.name === 'orchestrator_report');
    await report?.execute({ state: 'ready', summary: '改好了' });
    // info 没有需要等合并的 PR 时，ready 即完成
    expect(ticketStage(store.domain.getTicket(ticket.id)!)).toEqual({ stage: 'ended' });
  });

  it('报告 ready 且有跟随 Thread 时进入等人审阅', async () => {
    assignments.follow(ticket.id, 'github:pr:acme/web:300', true);
    assignments.started(ticket.id, ticket.assignments[0].id);
    const report = tools.find((tool) => tool.name === 'orchestrator_report');
    await report?.execute({ state: 'ready', summary: '改好了' });
    // info PR 还开着，工单保持开启等人验收
    expect(ticketStage(store.domain.getTicket(ticket.id)!)).toEqual({
      stage: 'person',
      action: 'review',
    });
  });

  it('报告 blocked 带提问时工单进入等待回答', async () => {
    assignments.follow(ticket.id, 'github:pr:acme/web:300', true);
    assignments.started(ticket.id, ticket.assignments[0].id);
    const report = tools.find((tool) => tool.name === 'orchestrator_report');
    const result = (await report?.execute({
      state: 'blocked',
      summary: '需要确认样式',
      human_action: '按钮间距用 8px 还是 12px',
    })) as { attention?: { question: string }; notification: string };
    expect(result.attention?.question).toBe('按钮间距用 8px 还是 12px');
    // info 交接给人的报告需要转发到主会话
    expect(result.notification).toBe('orchestrator');
    expect(ticketStage(store.domain.getTicket(ticket.id)!)).toEqual({
      stage: 'person',
      action: 'answer',
    });
  });

  it('progress 报告不外发（留在内部）', async () => {
    assignments.started(ticket.id, ticket.assignments[0].id);
    const report = tools.find((tool) => tool.name === 'orchestrator_report');
    const result = (await report?.execute({
      state: 'progress',
      summary: '已完成一半',
    })) as { notification: string };
    expect(result.notification).toBe('internal_only');
  });

  it('交回同一条消息第二次被拒（幂等）', async () => {
    seedHumanTrigger();
    const handbackTool = tools.find((tool) => tool.name === 'orchestrator_trigger_handback');
    await handbackTool?.execute({ trigger_id: 'trg-1', reason: '超出本单范围' });
    await expect(
      handbackTool?.execute({ trigger_id: 'trg-1', reason: '超出本单范围' }),
    ).rejects.toThrow(/handed that trigger back already/);
  });

  it('交回后该 Trigger 重新进入评估队列', async () => {
    seedHumanTrigger();
    const handbackTool = tools.find((tool) => tool.name === 'orchestrator_trigger_handback');
    await handbackTool?.execute({ trigger_id: 'trg-1', reason: '超出本单范围' });
    expect(store.domain.getThreadEvalState(THREAD)?.pending).toContain('trg-1');
  });

  it('退订自有 Thread 被拒', async () => {
    const unrelated = tools.find((tool) => tool.name === 'orchestrator_thread_unrelated');
    // info 自有 Thread 不可解绑，否则可逃逸对任务来源的问责
    await expect(
      unrelated?.execute({ thread: THREAD, reason: '与本单无关' }),
    ).rejects.toThrow();
  });

  it('退订附加 Thread 成功', async () => {
    const follow = tools.find((tool) => tool.name === 'orchestrator_thread_follow');
    await follow?.execute({ thread: 'github:issue:acme/web:9', reason: '相关 Issue' });
    expect(registry.followsOf(ticket.id).map((sub) => sub.threadKey)).toContain(
      'github:issue:acme/web:9',
    );

    const unrelated = tools.find((tool) => tool.name === 'orchestrator_thread_unrelated');
    await unrelated?.execute({ thread: 'github:issue:acme/web:9', reason: '与本单无关' });
    expect(registry.followsOf(ticket.id).map((sub) => sub.threadKey)).not.toContain(
      'github:issue:acme/web:9',
    );
  });

  it('只读工单资源返回阶段与授权', async () => {
    const read = tools.find((tool) => tool.name === 'orchestrator_read');
    const result = (await read?.execute({ resource: 'ticket', offset: 0, limit: 20 })) as {
      id: string;
      stage: { stage: string };
      mandate: { scope: string };
    };
    expect(result.id).toBe(ticket.id);
    expect(result.stage.stage).toBe('working');
    expect(result.mandate.scope).toBe('登录页');
  });

  it('放弃自己的 Thread 之外的解绑需先订阅', async () => {
    const unrelated = tools.find((tool) => tool.name === 'orchestrator_thread_unrelated');
    await expect(
      unrelated?.execute({ thread: 'github:issue:acme/web:99', reason: '无关' }),
    ).rejects.toThrow(/does not follow that thread/);
  });
});
