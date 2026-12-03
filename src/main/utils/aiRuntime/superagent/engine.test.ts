// info Engine 与回复端口单测：接单链路、评估决定、同工单同会话有序、四种 purpose 的准入规则

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry, type SubscriptionRegistry } from './subscriptionRegistry';
import { createEngine, EngineRefusal, type SuperAgentEngine } from './engine';
import { blockedByEarlier, ReplyRefusal, type ReplyPort } from './replyCore';
import { createEvaluation, queueForEval } from './evalEngine';
import { ticketStage } from './ticketCore';
import type { GateSettings } from './gateCore';

/** 固定策略配置 */
const settingsOf = (): GateSettings & { enabledRules: Array<{ id: string }> } => ({
  acceptMode: 'auto',
  enabledRules: [{ id: 'implementation' }],
  sources: { im: { allowed: [{ id: 'alice', name: 'Alice' }] } },
});

/** 固定时刻 */
const NOW = '2026-11-29T10:00:00.000Z';

/** Thread 键 */
const THREAD = 'channel:feishu:acc1:chat1';

describe('Engine 接单链路', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let registry: SubscriptionRegistry;
  let engine: SuperAgentEngine;

  /** 落一条 Trigger 并建立一条显式评估 */
  const seedExplicitEval = (triggerId: string): void => {
    store.insertTrigger({
      id: triggerId,
      source: 'im',
      sourceId: 'feishu:acc1',
      actor: 'alice',
      human: true,
      objectId: `msg-${triggerId}`,
      threadKey: THREAD,
      preview: '请修复登录按钮间距',
      at: NOW,
      payload: '{}',
      disposition: 'pending',
      nodeId: 'local',
    });
    const evaluation = createEvaluation({
      threadKey: THREAD,
      batch: {
        triggerIds: [triggerId],
        strength: 'explicit',
        primaryTriggerId: triggerId,
        actor: { source: 'im', id: 'alice' },
        basis: { source: 'im', via: 'addressed', addressed: 'mention', sender: 'Alice' },
      },
      policyVersion: 'mandate-v1',
      timeoutMs: 120_000,
      now: NOW,
      actor: { source: 'im', id: 'alice' },
    });
    store.domain.upsertEval(evaluation);
  };

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-engine-'));
    store = openSuperAgentStore(stateDir);
    registry = openSubscriptionRegistry(store);
    engine = createEngine({
      store,
      domain: store.domain,
      registry,
      settings: settingsOf,
      now: () => NOW,
    });
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('显式接单在一条链路内建单、建订阅、入队确认回复、落决定', () => {
    seedExplicitEval('trg-1');
    const ticket = engine.acceptExplicit({
      triggerId: 'trg-1',
      title: '修复登录按钮间距',
      scope: '登录页提交按钮',
      worktreeName: 'fix-login-padding',
      acknowledgement: '将修正按钮间距',
    });

    // 建单
    expect(store.domain.getTicket(ticket.id)?.title).toBe('修复登录按钮间距');
    // 建订阅：跟随发起它的 Thread
    expect(registry.followsOf(ticket.id).map((sub) => sub.threadKey)).toEqual([THREAD]);
    expect(registry.followsOf(ticket.id)[0]?.own).toBe(true);
    // 入队确认回复
    const receipts = store.domain.listWaitingReceipts();
    expect(receipts).toHaveLength(1);
    expect(receipts[0]?.purpose).toBe('acknowledgement');
    expect(receipts[0]?.ticketId).toBe(ticket.id);
    // 落决定并清空评估
    expect(store.domain.listEvals()).toHaveLength(0);
    expect(store.domain.listDecisionsByThread(THREAD)[0]?.kind).toBe('accept');
    // 阶段：有 pending 派工即为排队中
    expect(ticketStage(store.domain.getTicket(ticket.id)!)).toEqual({ stage: 'working', action: 'queued' });
  });

  it('决定落库后回写批次 Trigger 终态为已扇出（不再停在评估中）', () => {
    seedExplicitEval('trg-1');
    engine.acceptExplicit({
      triggerId: 'trg-1',
      title: '修复登录按钮间距',
      scope: '登录页提交按钮',
    });
    expect(store.getTrigger('trg-1')?.disposition).toBe('fanned-out');
  });

  it('接单与判定决策都外发 decision-recorded 事件（界面无需轮询即可感知）', () => {
    const events: Array<{ kind: string; subject: string; payload?: Record<string, unknown> }> = [];
    const emitting = createEngine({
      store,
      domain: store.domain,
      registry,
      settings: settingsOf,
      now: () => NOW,
      emit: (event) => events.push(event),
    });
    // 显式接单路径
    seedExplicitEval('trg-1');
    const ticket = emitting.acceptExplicit({ triggerId: 'trg-1', title: '任务', scope: '范围' });
    // 推断判定路径（ignore 分支同样外发）
    store.insertTrigger({
      id: 'trg-2',
      source: 'im',
      sourceId: 'feishu:acc1',
      actor: 'deploy[bot]',
      human: false,
      objectId: 'msg-2',
      threadKey: THREAD,
      preview: '构建完成',
      at: NOW,
      payload: '{}',
      disposition: 'pending',
      nodeId: 'local',
    });
    store.domain.upsertEval(
      createEvaluation({
        threadKey: THREAD,
        batch: {
          triggerIds: ['trg-2'],
          strength: 'inferred',
          primaryTriggerId: 'trg-2',
          actor: { source: 'im', id: 'deploy[bot]' },
          basis: { source: 'im', via: 'bot' },
        },
        policyVersion: 'mandate-v1',
        timeoutMs: 120_000,
        now: NOW,
        actor: { source: 'im', id: 'deploy[bot]' },
      }),
    );
    emitting.decide(
      'trg-2',
      {
        decision: 'ignore',
        ruleAssessments: [{ rule_id: 'implementation', matched: false, reason: '无需实现' }],
        direction: { implementation_requested: false, target_basis: 'undetermined', requires_design_decision: false, evidence: 'no implementation intent' },
        title: '构建通知',
        scope: '',
        reason: '无需实现的构建通知',
      },
      { source: 'panel', id: 'orchestrator' },
    );
    const decisions = events.filter((event) => event.kind === 'decision-recorded');
    expect(decisions).toHaveLength(2);
    // accept 事件载荷带工单 id，ignore 事件带判定种类（事件主体为决定 id）
    expect(decisions[0]?.payload?.ticketId).toBe(ticket.id);
    expect(decisions[0]?.payload?.kind).toBe('accept');
    expect(decisions[1]?.payload?.kind).toBe('ignore');
  });

  it('报告事件外发问题字段（澄清卡据问题渲染；无问题不带该键）', () => {
    const events: Array<{ kind: string; subject: string; payload?: Record<string, unknown> }> = [];
    const emitting = createEngine({
      store,
      domain: store.domain,
      registry,
      settings: settingsOf,
      now: () => NOW,
      emit: (event) => events.push(event),
    });
    seedExplicitEval('trg-1');
    const ticket = emitting.acceptExplicit({ triggerId: 'trg-1', title: '任务', scope: '范围' });
    // 带提问的报告：事件载荷带问题
    emitting.report(ticket.id, {
      state: 'waiting',
      summary: '需要确认样式',
      question: '按钮间距用 8px 还是 12px',
    });
    const updated = events.filter((event) => event.kind === 'ticket-updated');
    expect(updated).toHaveLength(1);
    expect(updated[0]?.subject).toBe(ticket.id);
    expect(updated[0]?.payload?.state).toBe('waiting');
    expect(updated[0]?.payload?.question).toBe('按钮间距用 8px 还是 12px');
    // 普通进度报告：事件载荷不带问题键
    emitting.report(ticket.id, { state: 'progress', summary: '做了一半' });
    const second = events.filter((event) => event.kind === 'ticket-updated')[1];
    expect(second?.payload?.question).toBeUndefined();
  });

  it('非显式候选不能走确定性接单', () => {
    store.insertTrigger({
      id: 'trg-2',
      source: 'im',
      sourceId: 'feishu:acc1',
      actor: 'deploy[bot]',
      human: false,
      objectId: 'msg-2',
      threadKey: THREAD,
      preview: '构建完成',
      at: NOW,
      payload: '{}',
      disposition: 'pending',
      nodeId: 'local',
    });
    store.domain.upsertEval(
      createEvaluation({
        threadKey: THREAD,
        batch: {
          triggerIds: ['trg-2'],
          strength: 'inferred',
          primaryTriggerId: 'trg-2',
          actor: { source: 'im', id: 'deploy[bot]' },
          basis: { source: 'im', via: 'bot' },
        },
        policyVersion: 'mandate-v1',
        timeoutMs: 120_000,
        now: NOW,
        actor: { source: 'im', id: 'deploy[bot]' },
      }),
    );
    expect(() =>
      engine.acceptExplicit({ triggerId: 'trg-2', title: '构建', scope: '构建' }),
    ).toThrow(EngineRefusal);
  });

  it('未知 Trigger 接单按契约拒绝', () => {
    expect(() => engine.acceptExplicit({ triggerId: 'nope', title: 't', scope: 's' })).toThrow(
      EngineRefusal,
    );
  });

  it('已被人 stop 的工单不能重试', () => {
    seedExplicitEval('trg-3');
    const ticket = engine.acceptExplicit({ triggerId: 'trg-3', title: '任务', scope: '范围' });
    engine.stop(ticket.id);
    expect(store.domain.getTicket(ticket.id)?.ended?.by).toBe('human');
    expect(() => engine.retry(ticket.id)).toThrow(EngineRefusal);
  });

  it('已被工单拥有的跟进不能由主会话抢排队', () => {
    seedExplicitEval('trg-4');
    engine.acceptExplicit({ triggerId: 'trg-4', title: '任务', scope: '范围' });
    // info 同一 Thread 上已有人发工单 → 归 worker 决定
    store.insertTrigger({
      id: 'trg-5',
      source: 'im',
      sourceId: 'feishu:acc1',
      actor: 'alice',
      human: true,
      objectId: 'msg-5',
      threadKey: THREAD,
      preview: '补充一点',
      at: NOW,
      payload: '{}',
      disposition: 'pending',
      nodeId: 'local',
    });
    expect(() => engine.requeue('trg-5')).toThrow(EngineRefusal);
  });

  it('未被拥有的 Trigger 可以重新排队', () => {
    store.insertTrigger({
      id: 'trg-6',
      source: 'im',
      sourceId: 'feishu:acc1',
      actor: 'alice',
      human: true,
      objectId: 'msg-6',
      threadKey: 'channel:feishu:acc1:chat9',
      preview: '独立消息',
      at: NOW,
      payload: '{}',
      disposition: 'pending',
      nodeId: 'local',
    });
    expect(engine.requeue('trg-6')).toBe(true);
    expect(store.domain.getThreadEvalState('channel:feishu:acc1:chat9')?.pending).toEqual(['trg-6']);
  });
});

describe('接单后真正启动派工', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let registry: SubscriptionRegistry;
  /** 启动记录：ticketId:assignmentId */
  let started: string[];
  /** 停止记录：ticketId:reason */
  let stopped: string[];

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-engine-start-'));
    store = openSuperAgentStore(stateDir);
    registry = openSubscriptionRegistry(store);
    started = [];
    stopped = [];
    store.insertTrigger({
      id: 'trg-1',
      source: 'im',
      sourceId: 'feishu:acc1',
      actor: 'alice',
      human: true,
      objectId: 'msg-1',
      threadKey: THREAD,
      preview: '请修复登录按钮间距',
      at: NOW,
      payload: '{}',
      disposition: 'pending',
      nodeId: 'local',
    });
    store.domain.upsertEval(
      createEvaluation({
        threadKey: THREAD,
        batch: {
          triggerIds: ['trg-1'],
          strength: 'explicit',
          primaryTriggerId: 'trg-1',
          actor: { source: 'im', id: 'alice' },
          basis: { source: 'im', via: 'addressed', addressed: 'mention', sender: 'Alice' },
        },
        policyVersion: 'mandate-v1',
        timeoutMs: 120_000,
        now: NOW,
        actor: { source: 'im', id: 'alice' },
      }),
    );
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  /** 带派工回调的 Engine */
  const engineWithCallbacks = (): SuperAgentEngine =>
    createEngine({
      store,
      domain: store.domain,
      registry,
      settings: settingsOf,
      now: () => NOW,
      startAssignment: (ticket, assignmentId) => {
        started.push(`${ticket.id}:${assignmentId}`);
      },
      stopAssignment: (ticket, reason) => {
        stopped.push(`${ticket.id}:${reason}`);
      },
    });

  it('接单后启动首个派工（否则工单永远停在排队中）', () => {
    const engine = engineWithCallbacks();
    const ticket = engine.acceptExplicit({
      triggerId: 'trg-1',
      title: '修复登录按钮间距',
      scope: '登录页提交按钮',
    });
    expect(started).toEqual([`${ticket.id}:${ticket.assignments[0].id}`]);
  });

  it('重试后启动新派工', () => {
    const engine = engineWithCallbacks();
    const ticket = engine.acceptExplicit({
      triggerId: 'trg-1',
      title: '任务',
      scope: '范围',
    });
    started = [];
    // info 制造可重试状态：投递失败
    const current = store.domain.getTicket(ticket.id)!;
    store.domain.upsertTicket({ ...current, delivery: { error: 'boom', at: NOW } });
    const assignment = engine.retry(ticket.id);
    expect(started).toEqual([`${ticket.id}:${assignment.id}`]);
  });

  it('人 stop 时停掉 worker', () => {
    const engine = engineWithCallbacks();
    const ticket = engine.acceptExplicit({
      triggerId: 'trg-1',
      title: '任务',
      scope: '范围',
    });
    engine.stop(ticket.id);
    expect(stopped).toEqual([`${ticket.id}:Human asked to stop`]);
  });

  it('未注入回调时接单仍可完成（仅不启动派工）', () => {
    const engine = createEngine({
      store,
      domain: store.domain,
      registry,
      settings: settingsOf,
      now: () => NOW,
    });
    const ticket = engine.acceptExplicit({
      triggerId: 'trg-1',
      title: '任务',
      scope: '范围',
    });
    expect(store.domain.getTicket(ticket.id)).toBeDefined();
  });
});

describe('回复端口', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let replies: ReplyPort;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-reply-'));
    store = openSuperAgentStore(stateDir);
    replies = createEngine({
      store,
      domain: store.domain,
      registry: openSubscriptionRegistry(store),
      settings: settingsOf,
      now: () => NOW,
    }).replies;
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('同一条消息入队两次只留一条（幂等）', () => {
    const first = replies.send({
      purpose: 'acknowledgement',
      text: '已接单',
      triggerId: 'trg-1',
      conversation: THREAD,
    });
    const second = replies.send({
      purpose: 'acknowledgement',
      text: '已接单',
      triggerId: 'trg-1',
      conversation: THREAD,
    });
    expect(first.reused).toBe(false);
    expect(second.reused).toBe(true);
    expect(second.id).toBe(first.id);
    expect(store.domain.listWaitingReceipts()).toHaveLength(1);
  });

  it('同工单同会话按入队顺序阻塞，不同工单互不阻塞', () => {
    const a1 = replies.send({
      purpose: 'acknowledgement',
      text: 'A1',
      ticketId: 'T-1',
      triggerId: 'trg-1',
      conversation: 'chat-1',
    });
    const a2 = replies.send({
      purpose: 'answer',
      text: 'A2',
      ticketId: 'T-1',
      triggerId: 'trg-2',
      conversation: 'chat-1',
    });
    const b1 = replies.send({
      purpose: 'acknowledgement',
      text: 'B1',
      ticketId: 'T-2',
      triggerId: 'trg-3',
      conversation: 'chat-1',
    });

    const receiptA1 = store.domain.getReceipt(a1.id)!;
    const receiptA2 = store.domain.getReceipt(a2.id)!;
    const receiptB1 = store.domain.getReceipt(b1.id)!;
    // info 同工单同会话：后一条被前一条阻塞
    expect(blockedByEarlier(store.domain, receiptA2)).toBe(true);
    // info 不同工单同会话：不阻塞
    expect(blockedByEarlier(store.domain, receiptB1)).toBe(false);
    // info 第一条本身不被阻塞
    expect(blockedByEarlier(store.domain, receiptA1)).toBe(false);
  });

  it('结果类回复在工单未就绪时被拒', () => {
    expect(() =>
      replies.send({ purpose: 'result', text: '做完了', ticketId: 'nope', conversation: THREAD }),
    ).toThrow(ReplyRefusal);
  });

  it('提问类回复必须匹配工单当前问题文本', () => {
    expect(() =>
      replies.send({
        purpose: 'attention',
        text: '需要确认',
        ticketId: 'nope',
        question: '样式是否合适',
        conversation: THREAD,
      }),
    ).toThrow(ReplyRefusal);
  });
});

describe('回复序号跨重启续号', () => {
  let stateDir: string;
  let store: SuperAgentStore;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-seq-'));
    store = openSuperAgentStore(stateDir);
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('重启后新回执的序号接在旧回执之后，不会与等待中的旧回执撞号', () => {
    const first = createEngine({
      store,
      domain: store.domain,
      registry: openSubscriptionRegistry(store),
      settings: settingsOf,
      now: () => NOW,
    });
    const a1 = first.replies.send({
      purpose: 'acknowledgement',
      text: 'A1',
      ticketId: 'T-1',
      triggerId: 'trg-1',
      conversation: 'chat-1',
    });
    // info 模拟进程重启：重新构造端口，内存计数归零
    const second = createEngine({
      store,
      domain: store.domain,
      registry: openSubscriptionRegistry(store),
      settings: settingsOf,
      now: () => NOW,
    });
    const a2 = second.replies.send({
      purpose: 'answer',
      text: 'A2',
      ticketId: 'T-1',
      triggerId: 'trg-2',
      conversation: 'chat-1',
    });
    expect(a2.id).not.toBe(a1.id);
    // info 重启后入队的第二条仍应排在前一条之后，被判为「有更早的等待项」
    expect(blockedByEarlier(store.domain, store.domain.getReceipt(a2.id)!)).toBe(true);
  });
});

describe('Eval 排队与评估态', () => {
  let stateDir: string;
  let store: SuperAgentStore;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-queue-'));
    store = openSuperAgentStore(stateDir);
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('排队追加 Trigger 并记录最近时刻', () => {
    queueForEval(store.domain, THREAD, ['trg-1'], NOW);
    queueForEval(store.domain, THREAD, ['trg-2'], '2026-11-29T10:05:00.000Z');
    const state = store.domain.getThreadEvalState(THREAD);
    expect(state?.pending).toEqual(['trg-1', 'trg-2']);
    expect(state?.lastAt).toBe('2026-11-29T10:05:00.000Z');
  });
});
