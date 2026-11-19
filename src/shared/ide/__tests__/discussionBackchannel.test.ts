/**
 * discussionBackchannel 单元测试（task 8：让位词表）
 *
 * @jest-environment node
 *
 * 覆盖简报要求：命中（嗯/好的/对对/行8/嗯。）与不命中（完整句子/空串/超 4 字）
 */

import { BACKCHANNEL_WORDS, isBackchannel } from '../discussionBackchannel';

describe('isBackchannel', () => {
  it('命中：词表内短应答与标点/空白变体', () => {
    expect(isBackchannel('嗯')).toBe(true);
    expect(isBackchannel('好的')).toBe(true);
    expect(isBackchannel('对对')).toBe(true);
    expect(isBackchannel('行8')).toBe(true);
    expect(isBackchannel('嗯。')).toBe(true);
    expect(isBackchannel('  嗯嗯 ')).toBe(true);
    expect(isBackchannel('哎！')).toBe(true);
  });

  it('不命中：完整句子/空串/超 4 字', () => {
    expect(isBackchannel('')).toBe(false);
    expect(isBackchannel('   ')).toBe(false);
    expect(isBackchannel('我觉得这个方案可以再讨论一下')).toBe(false);
    expect(isBackchannel('好的好的好的好的好的')).toBe(false);
    expect(isBackchannel('嗯，我认为导出逻辑应该走队列')).toBe(false);
  });

  it('词表导出非空且单项均命中', () => {
    expect(BACKCHANNEL_WORDS.length).toBeGreaterThan(0);
    for (const word of BACKCHANNEL_WORDS) {
      expect(isBackchannel(word)).toBe(true);
    }
  });
});
