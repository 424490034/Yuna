// info 通知与中继单测：状态型合并、事件型不合并、notice 不唤醒、提问立即转发、变更路径精确

import {
  changedPaths,
  followupRelay,
  noticeMessage,
  promptsNotice,
  receiptNotice,
  reportRelay,
  resultRelay,
  settingsNotice,
  subscriptionNotice,
  ticketEndedNotice,
  triggerRequeuedNotice,
} from './noticesCore';
import type { Ticket } from './ticketCore';
import type { WorkerReport } from './assignmentsPart';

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

describe('通知合并键', () => {
  it('提示词通知用固定键（同键覆盖）', () => {
    expect(promptsNotice(1)[0]).toBe('prompts');
    expect(promptsNotice(2)[0]).toBe('prompts');
  });

  it('设置通知按键分块（同块覆盖，不同块不冲突）', () => {
    expect(settingsNotice('eval', 1, ['mode'])[0]).toBe('settings:eval');
    expect(settingsNotice('eval', 2, [])[0]).toBe('settings:eval');
    expect(settingsNotice('execution', 3, [])[0]).toBe('settings:execution');
  });

  it('订阅通知按 Thread 覆盖', () => {
    expect(subscriptionNotice('github:pr:a/b:1', 'T-1')[0]).toBe('subscription:github:pr:a/b:1');
  });

  it('事件型通知每次都是唯一键（不合并）', () => {
    const first = receiptNotice({ a: 1 }, 'first');
    const second = receiptNotice({ a: 2 }, 'second');
    expect(first[0]).not.toBe(second[0]);
    expect(first[0].startsWith('receipt:')).toBe(true);
  });

  it('工单结束通知每次独立，不会被后续覆盖', () => {
    const ended = ticketEndedNotice(ticketOf({ ended: { at: 'x', by: 'human', outcome: 'stopped' } }), 'T-1', 'stopped', 'Human asked to stop');
    const ended2 = ticketEndedNotice(undefined, 'T-2', 'dropped', 'dropped');
    expect(ended[0]).not.toBe(ended2[0]);
    expect(ended[2]).toContain('T-1');
  });

  it('Trigger 重排队通知带 Thread 与原因', () => {
    const notice = triggerRequeuedNotice('trg-1', 'github:pr:a/b:1', 'source access changed');
    expect(notice[0].startsWith('receipt:')).toBe(true);
    expect(notice[1]).toEqual({ trigger_requeued: 'trg-1', thread: 'github:pr:a/b:1' });
    expect(notice[2]).toContain('source access changed');
  });
});

describe('变更路径计算', () => {
  it('精确到叶子路径', () => {
    expect(changedPaths({ eval: { mode: 'auto' }, x: 1 }, { eval: { mode: 'observe' }, x: 1 })).toEqual([
      'eval.mode',
    ]);
  });

  it('同值返回空列表', () => {
    expect(changedPaths({ a: 1 }, { a: 1 })).toEqual([]);
  });

  it('类型变化时整条路径算变更', () => {
    expect(changedPaths({ a: 1 }, { a: '1' })).toEqual(['a']);
  });

  it('新增键整体算作一次变更（一侧缺失即整条路径）', () => {
    // info 一侧缺失时无法继续拆分，按整条路径报告，路径仍可直接定位到该键
    expect(changedPaths({}, { rules: [{ enabled: true }] })).toEqual(['rules']);
  });

  it('已有对象内新增叶子键时精确到叶子', () => {
    expect(changedPaths({ rules: [{ enabled: true }] }, { rules: [{ enabled: true, name: 'x' }] })).toEqual([
      'rules.0.name',
    ]);
  });

  it('变更超过 20 条时截断', () => {
    const before: Record<string, number> = {};
    const after: Record<string, number> = {};
    for (let i = 0; i < 40; i += 1) {
      before[`k${i}`] = 0;
      after[`k${i}`] = 1;
    }
    expect(changedPaths(before, after)).toHaveLength(20);
  });
});

describe('relay 与 notice 的唤醒差异', () => {
  it('notice 不唤醒（channel 为 notice）', () => {
    expect(noticeMessage(promptsNotice(3)).channel).toBe('notice');
  });

  it('人的跟进唤醒主会话', () => {
    const message = followupRelay('T-1', 'github:pr:a/b:1', '请再改一下');
    expect(message.channel).toBe('relay');
    expect(message.text).toContain('请再改一下');
  });

  it('结果就绪唤醒主会话', () => {
    expect(resultRelay('T-1', '已改好').channel).toBe('relay');
  });

  it('relay 用唯一 id，连续两次不合并', () => {
    const first = followupRelay('T-1', 'x', 'a');
    const second = followupRelay('T-1', 'x', 'a');
    expect(first.id).not.toBe(second.id);
  });
});

describe('报告转发规则', () => {
  it('普通进展不外发', () => {
    const report: WorkerReport = { state: 'progress', summary: '做了一半' };
    expect(reportRelay(ticketOf(), report)).toBeUndefined();
  });

  it('提问立即转发', () => {
    const ticket = ticketOf({
      attention: { id: 'at-1', question: '按钮间距用 8px 还是 12px' },
    });
    const report: WorkerReport = { state: 'blocked', summary: '需要确认样式' };
    const message = reportRelay(ticket, report);
    expect(message?.channel).toBe('relay');
    expect(message?.text).toContain('按钮间距用 8px 还是 12px');
  });

  it('ready 报告转发', () => {
    const message = reportRelay(ticketOf(), { state: 'ready', summary: '改好了' });
    expect(message?.text).toContain('reported ready');
  });

  it('failed 报告转发', () => {
    const message = reportRelay(ticketOf(), { state: 'failed', summary: '构建失败' });
    expect(message?.text).toContain('reported failed');
    expect(message?.text).toContain('构建失败');
  });
});
