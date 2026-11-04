/**
 * onebotOperationsCore 测试：命令解析、签到、骰子、运势与接龙。
 */

import {
  applyChainStep,
  applyCheckin,
  createEmptyOperationsState,
  parseOperationsCommand,
  rollDice,
  rollFortune,
} from '../onebotOperationsCore';

describe('parseOperationsCommand', () => {
  it('解析中文命令与参数', () => {
    expect(parseOperationsCommand('/签到')).toEqual({ item: 'checkin', args: '' });
    expect(parseOperationsCommand('/骰子 20')).toEqual({ item: 'dice', args: '20' });
    expect(parseOperationsCommand('/接龙 一心一意')).toEqual({
      item: 'idiom',
      args: '一心一意',
    });
  });

  it('非命令或未知命令返回 null', () => {
    expect(parseOperationsCommand('签到')).toBeNull();
    expect(parseOperationsCommand('/不存在')).toBeNull();
  });
});

describe('applyCheckin', () => {
  it('首次签到累加积分与连续天数', () => {
    const state = createEmptyOperationsState();
    const result = applyCheckin(state, {
      key: 'group:1:u1',
      today: '2026-11-04',
      yesterday: '2026-11-03',
      random: () => 0,
    });
    expect(result).toEqual({ ok: true, points: 6, streak: 1 });
    expect(state.points['group:1:u1']).toBe(6);
    expect(state.checkins['group:1:u1']).toEqual({
      date: '2026-11-04',
      streak: 1,
    });
  });

  it('同日重复签到不重复加分', () => {
    const state = createEmptyOperationsState();
    state.checkins['group:1:u1'] = { date: '2026-11-04', streak: 3 };
    const result = applyCheckin(state, {
      key: 'group:1:u1',
      today: '2026-11-04',
      yesterday: '2026-11-03',
      random: () => 0,
    });
    expect(result).toEqual({ ok: false, reason: 'already', streak: 3 });
    expect(state.points['group:1:u1']).toBeUndefined();
  });

  it('连续签到累加天数并叠加奖励', () => {
    const state = createEmptyOperationsState();
    state.checkins['group:1:u1'] = { date: '2026-11-03', streak: 2 };
    const result = applyCheckin(state, {
      key: 'group:1:u1',
      today: '2026-11-04',
      yesterday: '2026-11-03',
      random: () => 0.5,
    });
    expect(result).toEqual({ ok: true, points: 11, streak: 3 });
  });
});

describe('rollDice 与 rollFortune', () => {
  it('骰子范围受面数限制', () => {
    expect(rollDice(6, () => 0)).toBe(1);
    expect(rollDice(6, () => 0.999)).toBe(6);
    expect(rollDice(1, () => 0.5)).toBe(2);
    expect(rollDice(999, () => 0.999)).toBe(100);
  });

  it('运势按随机源稳定返回', () => {
    expect(rollFortune(() => 0).level).toBe('大吉');
    expect(rollFortune(() => 0.999).level).toBe('小凶');
  });
});

describe('applyChainStep', () => {
  it('首次接龙建立词尾', () => {
    const state = createEmptyOperationsState();
    const result = applyChainStep(state, {
      chatId: 'group:1',
      userId: 'u1',
      word: '一心一意',
      now: 1000,
    });
    expect(result).toEqual({ ok: true, started: true, lastWord: '一心一意' });
  });

  it('接龙必须匹配上一条词尾', () => {
    const state = createEmptyOperationsState();
    applyChainStep(state, {
      chatId: 'group:1',
      userId: 'u1',
      word: '一心一意',
      now: 1000,
    });
    const bad = applyChainStep(state, {
      chatId: 'group:1',
      userId: 'u2',
      word: '三心二意',
      now: 2000,
    });
    expect(bad).toEqual({ ok: false, reason: 'mismatch', expected: '意' });
    const good = applyChainStep(state, {
      chatId: 'group:1',
      userId: 'u2',
      word: '意气风发',
      now: 3000,
    });
    expect(good).toEqual({ ok: true, started: false, lastWord: '意气风发' });
  });

  it('超时后重新开始', () => {
    const state = createEmptyOperationsState();
    applyChainStep(state, {
      chatId: 'group:1',
      userId: 'u1',
      word: '一心一意',
      now: 1000,
    });
    const restarted = applyChainStep(state, {
      chatId: 'group:1',
      userId: 'u2',
      word: '新开始',
      now: 1000 + 11 * 60 * 1000,
    });
    expect(restarted).toEqual({ ok: true, started: true, lastWord: '新开始' });
  });
});
