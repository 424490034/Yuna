/**
 * 无头渠道历史窗口裁剪纯函数测试：按 user 轮边界截取最近 N 轮。
 */

import { trimHistoryByRounds } from '../headlessHistoryWindow';

/** 构造按角色序列的消息 */
const makeHistory = (roles: string[]) => roles.map((role, index) => ({ role, id: index }));

describe('trimHistoryByRounds', () => {
  it('未指定轮数原样返回全部历史', () => {
    /** 三轮历史 */
    const history = makeHistory(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(trimHistoryByRounds(history, undefined).map((item) => item.id)).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it('按最近 N 轮保留（含本轮起点）', () => {
    /** 三轮历史（每轮 user+assistant，末轮仅 user） */
    const history = makeHistory(['user', 'assistant', 'user', 'assistant', 'user']);
    // info 取最近 1 轮：起点为最后一个 user
    expect(trimHistoryByRounds(history, 1).map((item) => item.id)).toEqual([4]);
    // info 取最近 2 轮：起点为倒数第二个 user
    expect(trimHistoryByRounds(history, 2).map((item) => item.id)).toEqual([2, 3, 4]);
  });

  it('0 轮只保留本轮（最后一个 user 起）', () => {
    /** 两轮历史 */
    const history = makeHistory(['user', 'assistant', 'user']);
    expect(trimHistoryByRounds(history, 0).map((item) => item.id)).toEqual([2]);
  });

  it('轮数超过总轮数返回全量', () => {
    /** 单轮历史 */
    const history = makeHistory(['user', 'assistant']);
    expect(trimHistoryByRounds(history, 99).map((item) => item.id)).toEqual([0, 1]);
  });

  it('负数与非有限值按 0 处理', () => {
    /** 两轮历史 */
    const history = makeHistory(['user', 'assistant', 'user']);
    expect(trimHistoryByRounds(history, -3).map((item) => item.id)).toEqual([2]);
    expect(trimHistoryByRounds(history, Number.NaN).map((item) => item.id)).toEqual([0, 1, 2]);
  });

  it('无 user 消息返回空数组', () => {
    /** 仅助手消息 */
    const history = makeHistory(['assistant', 'assistant']);
    expect(trimHistoryByRounds(history, 2)).toEqual([]);
  });
});
