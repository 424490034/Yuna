// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotGovernanceCore.test.ts
// info OneBot 群治理纯核心测试：刷屏窗口 / 敏感词替换 / 安静时段判定 / 撤回回显

import {
  createSpamGuard,
  formatRecallEcho,
  isQuietHours,
  maskSensitiveWords,
} from '../onebotGovernanceCore';

// info 构造本地时间戳
function at(year: number, month: number, day: number, hour: number, minute: number): number {
  return new Date(year, month, day, hour, minute).getTime();
}

describe('createSpamGuard', () => {
  it('窗口内达到上限放行，超出上限拦截并给出原因', () => {
    let now = 1000;
    const guard = createSpamGuard({ maxMessages: 3, windowMs: 10_000, now: () => now });
    expect(guard.check('u1', 'group:1').blocked).toBe(false);
    now = 2000;
    expect(guard.check('u1', 'group:1').blocked).toBe(false);
    now = 3000;
    expect(guard.check('u1', 'group:1').blocked).toBe(false);
    now = 4000;
    const verdict = guard.check('u1', 'group:1');
    expect(verdict.blocked).toBe(true);
    expect(verdict.reason).toContain('3');
  });

  it('窗口边界滑出后重新放行', () => {
    let now = 0;
    const guard = createSpamGuard({ maxMessages: 2, windowMs: 1000, now: () => now });
    expect(guard.check('u1', 'c').blocked).toBe(false);
    now = 500;
    expect(guard.check('u1', 'c').blocked).toBe(false);
    now = 900;
    expect(guard.check('u1', 'c').blocked).toBe(true);
    now = 1001;
    expect(guard.check('u1', 'c').blocked).toBe(false);
  });

  it('不同用户与会话互不影响', () => {
    const now = 1000;
    const guard = createSpamGuard({ maxMessages: 1, windowMs: 10_000, now: () => now });
    expect(guard.check('u1', 'group:1').blocked).toBe(false);
    expect(guard.check('u2', 'group:1').blocked).toBe(false);
    expect(guard.check('u1', 'group:2').blocked).toBe(false);
    expect(guard.check('u1', 'group:1').blocked).toBe(true);
  });
});

describe('maskSensitiveWords', () => {
  it('大小写不敏感替换全部命中', () => {
    expect(maskSensitiveWords('Bad word and BAD', ['bad'])).toEqual({
      text: '*** word and ***',
      hit: true,
    });
  });

  it('长词优先避免被短词拆开', () => {
    expect(maskSensitiveWords('坏蛋来了', ['坏', '坏蛋'])).toEqual({
      text: '***来了',
      hit: true,
    });
  });

  it('正则特殊字符按字面匹配', () => {
    expect(maskSensitiveWords('A.B axb', ['a.b'])).toEqual({
      text: '*** axb',
      hit: true,
    });
  });

  it('未命中或词表为空时原样返回', () => {
    expect(maskSensitiveWords('正常文本', ['bad'])).toEqual({ text: '正常文本', hit: false });
    expect(maskSensitiveWords('正常文本', [])).toEqual({ text: '正常文本', hit: false });
  });
});

describe('isQuietHours', () => {
  it('同日区间起点包含、终点不包含', () => {
    const range = { start: '09:00', end: '18:00', weekdaysOnly: false };
    expect(isQuietHours(at(2026, 0, 5, 9, 0), range)).toBe(true);
    expect(isQuietHours(at(2026, 0, 5, 17, 59), range)).toBe(true);
    expect(isQuietHours(at(2026, 0, 5, 18, 0), range)).toBe(false);
    expect(isQuietHours(at(2026, 0, 5, 8, 59), range)).toBe(false);
  });

  it('跨天区间支持午夜前后', () => {
    const range = { start: '23:00', end: '08:00', weekdaysOnly: false };
    expect(isQuietHours(at(2026, 0, 5, 23, 0), range)).toBe(true);
    expect(isQuietHours(at(2026, 0, 6, 2, 30), range)).toBe(true);
    expect(isQuietHours(at(2026, 0, 6, 8, 0), range)).toBe(false);
    expect(isQuietHours(at(2026, 0, 5, 12, 0), range)).toBe(false);
  });

  it('仅工作日时周末不生效', () => {
    const range = { start: '09:00', end: '18:00', weekdaysOnly: true };
    expect(isQuietHours(at(2026, 0, 5, 12, 0), range)).toBe(true);
    expect(isQuietHours(at(2026, 0, 3, 12, 0), range)).toBe(false);
  });

  it('跨天 + 仅工作日按区间起点判定星期', () => {
    const range = { start: '23:00', end: '08:00', weekdaysOnly: true };
    // info 周一 01:00 归属周日 23:00 开始的区间 → 周末不生效
    expect(isQuietHours(at(2026, 0, 5, 1, 0), range)).toBe(false);
    // info 周二 02:30 归属周一 23:00 开始的区间 → 生效
    expect(isQuietHours(at(2026, 0, 6, 2, 30), range)).toBe(true);
    // info 周六 23:30 起点为周六 → 不生效
    expect(isQuietHours(at(2026, 0, 3, 23, 30), range)).toBe(false);
    // info 周日 23:30 起点为周日 → 不生效
    expect(isQuietHours(at(2026, 0, 4, 23, 30), range)).toBe(false);
  });

  it('非法或空区间不生效', () => {
    expect(isQuietHours(at(2026, 0, 5, 12, 0), { start: '25:00', end: '08:00', weekdaysOnly: false })).toBe(false);
    expect(isQuietHours(at(2026, 0, 5, 12, 0), { start: '09:00', end: '09:00', weekdaysOnly: false })).toBe(false);
  });
});

describe('formatRecallEcho', () => {
  it('输出发送者与原文', () => {
    expect(formatRecallEcho({ senderName: 'Alice', text: '原文内容' })).toBe('[撤回] Alice: 原文内容');
  });

  it('缺少发送者时显示未知', () => {
    expect(formatRecallEcho({ senderName: '', text: '原文内容' })).toBe('[撤回] 未知: 原文内容');
  });
});
