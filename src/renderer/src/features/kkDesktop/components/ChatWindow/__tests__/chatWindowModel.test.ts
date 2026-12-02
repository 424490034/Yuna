/**
 * chatWindowModel 纯函数测试：轮次成对分组与记忆窗口画线切分。
 */
import {
  groupRounds,
  splitHistoryByWindow,
  type ChatRound,
} from '../chatWindowModel';
import type { PetChatMessage } from '../../WhalePet/hooks/petChatModel';

/** 构造消息 */
const message = (ts: number, role: 'user' | 'assistant', text: string): PetChatMessage => ({
  ts,
  role,
  text,
});

describe('groupRounds 轮次成对分组', () => {
  test('同一 ts 的 user/assistant 合并为一轮并保持追加顺序', () => {
    const history = [
      message(1, 'user', '一'),
      message(1, 'assistant', '一答'),
      message(2, 'user', '二'),
      message(2, 'assistant', '二答'),
    ];
    const rounds: ChatRound[] = groupRounds(history);
    expect(rounds.map((round) => round.ts)).toEqual([1, 2]);
    expect(rounds[0].user?.text).toBe('一');
    expect(rounds[0].assistant?.text).toBe('一答');
    expect(rounds[1].assistant?.text).toBe('二答');
  });

  test('缺半轮时只保留存在的一侧', () => {
    const rounds = groupRounds([message(3, 'user', '只有提问')]);
    expect(rounds).toHaveLength(1);
    expect(rounds[0].user?.text).toBe('只有提问');
    expect(rounds[0].assistant).toBeUndefined();
  });

  test('空历史返回空数组', () => {
    expect(groupRounds([])).toEqual([]);
  });
});

describe('splitHistoryByWindow 记忆窗口画线', () => {
  /** 三轮完整历史 */
  const threeRounds = [
    message(1, 'user', 'u1'),
    message(1, 'assistant', 'a1'),
    message(2, 'user', 'u2'),
    message(2, 'assistant', 'a2'),
    message(3, 'user', 'u3'),
    message(3, 'assistant', 'a3'),
  ];

  test('最近 N 轮会带上，更早的不带上', () => {
    const split = splitHistoryByWindow(threeRounds, 2);
    expect(split.dropped.map((item) => item.ts)).toEqual([1, 1]);
    expect(split.carried.map((item) => item.ts)).toEqual([2, 2, 3, 3]);
  });

  test('轮数覆盖全部轮次时全部会带上', () => {
    const split = splitHistoryByWindow(threeRounds, 10);
    expect(split.dropped).toEqual([]);
    expect(split.carried).toHaveLength(6);
  });

  test('轮数为 0 时全部不带上', () => {
    const split = splitHistoryByWindow(threeRounds, 0);
    expect(split.carried).toEqual([]);
    expect(split.dropped).toHaveLength(6);
  });

  test('空历史两段均为空', () => {
    expect(splitHistoryByWindow([], 5)).toEqual({ carried: [], dropped: [] });
  });

  test('无 user 消息的历史整段视为不带上', () => {
    const history = [message(1, 'assistant', 'a1')];
    const split = splitHistoryByWindow(history, 2);
    expect(split.carried).toEqual([]);
    expect(split.dropped).toHaveLength(1);
  });
});
