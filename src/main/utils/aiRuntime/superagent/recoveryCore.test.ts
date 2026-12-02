// info 失败与恢复单测：受阻判定、已读语义、重投计算、重启处置、重试退避阶梯

import {
  isAutomaticInput,
  needsRestart,
  redeliverableInputs,
  refusesAutomaticInput,
  RESTART_RECOVERY_NOTE,
  restartDisposition,
  sourceFailureDisposition,
  TRANSIENT_TRIES,
  turnRetryDelay,
  wasRead,
} from './recoveryCore';
import type { Ticket, TicketInput } from './ticketCore';

/** 造一张工单 */
const ticketOf = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: 'T-1',
  title: '修复按钮间距',
  decisionId: 'D-1',
  mandate: {
    strength: 'explicit',
    policyVersion: 'pv-1',
    basis: {},
    actor: { source: 'github', id: 'alice' },
    scope: '登录页',
  },
  assignments: [],
  inputs: [],
  undelivered: [],
  origin: { triggerId: 'trg-1', triggerIds: ['trg-1'] },
  createdAt: '2026-11-29T10:00:00Z',
  updatedAt: '2026-11-29T10:00:00Z',
  ...overrides,
});

/** 人发 Trigger 输入 */
const humanInput = (id: string, at = '2026-11-29T10:00:00Z'): TicketInput => ({
  id,
  kind: 'trigger',
  triggerId: `trg-${id}`,
  at,
  human: true,
});

/** 机器人 Trigger 输入 */
const botInput = (id: string, at = '2026-11-29T10:00:00Z'): TicketInput => ({
  id,
  kind: 'trigger',
  triggerId: `trg-${id}`,
  at,
});

describe('受阻后停自动投递', () => {
  it('最新报告 failed 且此后无人发消息 → 受阻', () => {
    const ticket = ticketOf({
      assignments: [
        {
          id: 'A-1',
          state: 'running',
          createdAt: '2026-11-29T10:00:00Z',
          report: { state: 'failed', summary: 'boom', at: '2026-11-29T10:05:00Z' },
        },
      ],
    });
    expect(refusesAutomaticInput(ticket)).toBe(true);
  });

  it('人其后发过消息 → 解除受阻', () => {
    const ticket = ticketOf({
      assignments: [
        {
          id: 'A-1',
          state: 'running',
          createdAt: '2026-11-29T10:00:00Z',
          report: { state: 'failed', summary: 'boom', at: '2026-11-29T10:05:00Z' },
        },
      ],
      inputs: [humanInput('in-1', '2026-11-29T10:10:00Z')],
    });
    expect(refusesAutomaticInput(ticket)).toBe(false);
  });

  it('仅进展报告不算受阻', () => {
    const ticket = ticketOf({
      assignments: [
        {
          id: 'A-1',
          state: 'running',
          createdAt: '2026-11-29T10:00:00Z',
          report: { state: 'progress', summary: '一半', at: '2026-11-29T10:05:00Z' },
        },
      ],
    });
    expect(refusesAutomaticInput(ticket)).toBe(false);
  });

  it('识别自动输入（机器人消息与注记）', () => {
    expect(isAutomaticInput(botInput('b1'))).toBe(true);
    expect(isAutomaticInput({ id: 'n1', kind: 'note', text: '事实', at: 'x' })).toBe(true);
    expect(isAutomaticInput(humanInput('h1'))).toBe(false);
    expect(isAutomaticInput(undefined)).toBe(false);
  });
});

describe('「已读」精确语义', () => {
  it('有 readAt 时刻算已读', () => {
    expect(wasRead({ id: 'i', kind: 'trigger', triggerId: 't', at: 'x', readAt: '2026-11-29T10:01:00Z' })).toBe(true);
  });

  it('readAt 为 null（已投递未入历史）不算已读', () => {
    expect(wasRead({ id: 'i', kind: 'trigger', triggerId: 't', at: 'x', readAt: null })).toBe(false);
  });

  it('无 readAt 字段视为未读', () => {
    expect(wasRead({ id: 'i', kind: 'trigger', triggerId: 't', at: 'x' })).toBe(false);
  });

  it('空字符串 readAt 不算已读', () => {
    expect(wasRead({ id: 'i', kind: 'trigger', triggerId: 't', at: 'x', readAt: '' })).toBe(false);
  });
});

describe('重启后重投计算', () => {
  it('未读的输入需重投', () => {
    const ticket = ticketOf({
      inputs: [humanInput('in-1')],
      undelivered: ['in-1'],
    });
    expect(redeliverableInputs(ticket)).toEqual(['in-1']);
  });

  it('已读的输入不重投（避免模型看到重复）', () => {
    const ticket = ticketOf({
      inputs: [
        {
          id: 'in-1',
          kind: 'trigger',
          triggerId: 'trg-1',
          at: '2026-11-29T10:00:00Z',
          human: true,
          readAt: '2026-11-29T10:01:00Z',
        },
      ],
      undelivered: ['in-1'],
    });
    expect(redeliverableInputs(ticket)).toEqual([]);
  });

  it('受阻的工单不重投自动输入', () => {
    const ticket = ticketOf({
      assignments: [
        {
          id: 'A-1',
          state: 'running',
          createdAt: '2026-11-29T10:00:00Z',
          report: { state: 'blocked', summary: '缺凭据', at: '2026-11-29T10:05:00Z' },
        },
      ],
      inputs: [botInput('b1', '2026-11-29T09:00:00Z')],
      undelivered: ['b1'],
    });
    // info 受阻期间机器人/CI 消息「记录但不投递」，等人或重试解除
    expect(redeliverableInputs(ticket)).toEqual([]);
  });

  it('人发消息解除受阻后，自动输入重新可投', () => {
    const ticket = ticketOf({
      assignments: [
        {
          id: 'A-1',
          state: 'running',
          createdAt: '2026-11-29T10:00:00Z',
          report: { state: 'blocked', summary: '缺凭据', at: '2026-11-29T10:05:00Z' },
        },
      ],
      inputs: [botInput('b1'), humanInput('h1', '2026-11-29T10:10:00Z')],
      undelivered: ['b1', 'h1'],
    });
    const result = redeliverableInputs(ticket);
    expect(result).toContain('h1');
    expect(result).toContain('b1');
  });

  it('找不到对应输入的 id 被跳过', () => {
    const ticket = ticketOf({ inputs: [], undelivered: ['ghost'] });
    expect(redeliverableInputs(ticket)).toEqual([]);
  });
});

describe('重试退避阶梯', () => {
  it('三次退避为 15 / 30 / 60 秒', () => {
    expect(turnRetryDelay(1)).toBe(15_000);
    expect(turnRetryDelay(2)).toBe(30_000);
    expect(turnRetryDelay(3)).toBe(60_000);
  });

  it('超出上限返回 undefined（不再重试）', () => {
    expect(turnRetryDelay(TRANSIENT_TRIES + 1)).toBeUndefined();
    expect(turnRetryDelay(0)).toBeUndefined();
  });
});

describe('重启处置', () => {
  it('执行中被中断 → 带恢复提示重启', () => {
    const ticket = ticketOf({
      assignments: [{ id: 'A-1', state: 'running', createdAt: '2026-11-29T10:00:00Z' }],
    });
    expect(restartDisposition({ ticket, hasUnread: false })).toBe('restart');
    expect(needsRestart(ticket)).toBe(true);
  });

  it('已报 waiting 且无新输入 → 保留会话不重启', () => {
    const ticket = ticketOf({
      assignments: [
        {
          id: 'A-1',
          state: 'running',
          createdAt: '2026-11-29T10:00:00Z',
          report: { state: 'waiting', summary: '等触发', at: '2026-11-29T10:05:00Z' },
        },
      ],
    });
    expect(restartDisposition({ ticket, hasUnread: false })).toBe('keep');
  });

  it('已报 waiting 但有未读输入 → 仍重启（取走新工作）', () => {
    const ticket = ticketOf({
      assignments: [
        {
          id: 'A-1',
          state: 'running',
          createdAt: '2026-11-29T10:00:00Z',
          report: { state: 'waiting', summary: '等触发', at: '2026-11-29T10:05:00Z' },
        },
      ],
      inputs: [humanInput('in-1', '2026-11-29T10:10:00Z')],
      undelivered: ['in-1'],
    });
    expect(restartDisposition({ ticket, hasUnread: true })).toBe('restart');
  });

  it('已结束或派工已结束 → 跳过', () => {
    expect(
      restartDisposition({
        ticket: ticketOf({ ended: { at: 'x', by: 'human', outcome: 'stopped' } }),
        hasUnread: false,
      }),
    ).toBe('skip');
    expect(
      restartDisposition({
        ticket: ticketOf({
          assignments: [{ id: 'A-1', state: 'ended', createdAt: '2026-11-29T10:00:00Z' }],
        }),
        hasUnread: false,
      }),
    ).toBe('skip');
  });

  it('恢复提示要求先核查再动手', () => {
    expect(RESTART_RECOVERY_NOTE).toContain('before continuing');
    expect(RESTART_RECOVERY_NOTE).toContain('Do not repeat an already completed external operation');
  });
});

describe('Source 失败处置', () => {
  it('保留在 Thread 上等下次轮询，不影响已建工单', () => {
    const disposition = sourceFailureDisposition();
    expect(disposition.keepOnThread).toBe(true);
    expect(disposition.affectsTickets).toBe(false);
  });
});
