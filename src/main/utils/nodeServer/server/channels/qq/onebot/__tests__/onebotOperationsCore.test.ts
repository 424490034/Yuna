/**
 * onebotOperationsCore 测试：命令解析、签到、骰子、运势与接龙。
 */

import {
  addTodo,
  applyChainStep,
  applyCheckin,
  buildLeaderboard,
  completeTodo,
  createEmptyOperationsState,
  createPoll,
  parseOperationsCommand,
  parsePollArgs,
  parseTodoArgs,
  removeTodo,
  rollDice,
  rollFortune,
  summarizePoll,
  votePoll,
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

describe('投票与待办', () => {
  it('解析投票主题与选项', () => {
    expect(parsePollArgs('周末去哪 | 爬山 | 看电影')).toEqual({
      title: '周末去哪',
      options: ['爬山', '看电影'],
    });
    expect(parsePollArgs('只有主题')).toBeNull();
  });

  it('创建投票并统计票数', () => {
    const state = createEmptyOperationsState();
    const poll = createPoll(state, {
      chatId: 'group:1',
      title: '周末去哪',
      options: ['爬山', '看电影'],
      userId: 'u1',
      now: 1000,
      id: 'p1',
    });
    expect(votePoll(state, { chatId: 'group:1', userId: 'u1', optionIndex: 1 })).toMatchObject({
      ok: true,
      option: 1,
    });
    expect(votePoll(state, { chatId: 'group:1', userId: 'u2', optionIndex: 2 })).toMatchObject({
      ok: true,
      option: 2,
    });
    expect(votePoll(state, { chatId: 'group:1', userId: 'u3', optionIndex: 3 })).toEqual({
      ok: false,
      reason: 'invalid-option',
    });
    expect(summarizePoll(poll)).toEqual([
      { index: 1, text: '爬山', count: 1 },
      { index: 2, text: '看电影', count: 1 },
    ]);
  });

  it('待办添加、完成与删除', () => {
    const state = createEmptyOperationsState();
    const item = addTodo(state, {
      chatId: 'group:1',
      text: '写周报',
      userId: 'u1',
      now: 1000,
      id: 't1',
    });
    expect(item.done).toBe(false);
    expect(completeTodo(state, 'group:1', 1)?.done).toBe(true);
    expect(completeTodo(state, 'group:1', 9)).toBeNull();
    expect(removeTodo(state, 'group:1', 1)?.id).toBe('t1');
    expect(state.todos['group:1']).toHaveLength(0);
  });

  it('活跃榜按积分排序且仅统计当前会话', () => {
    const state = createEmptyOperationsState();
    state.points['group:1:u1'] = 10;
    state.points['group:1:u2'] = 30;
    state.points['group:2:u3'] = 99;
    expect(buildLeaderboard(state, 'group:1')).toEqual([
      { userId: 'u2', points: 30 },
      { userId: 'u1', points: 10 },
    ]);
  });

  it('解析待办子命令', () => {
    expect(parseTodoArgs('')).toEqual({ action: 'list' });
    expect(parseTodoArgs('添加 写周报')).toEqual({ action: 'add', text: '写周报' });
    expect(parseTodoArgs('完成 2')).toEqual({ action: 'done', index: 2 });
    expect(parseTodoArgs('删除 1')).toEqual({ action: 'remove', index: 1 });
    expect(parseTodoArgs('未知 1')).toBeNull();
  });
});
