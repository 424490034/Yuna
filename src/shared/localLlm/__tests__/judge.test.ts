/**
 * 评审模型纯逻辑测试：消息、解析、胜负换算与合并。
 */
import {
  agreement,
  cleanJob,
  cleanVerdict,
  clipForJudge,
  combineOrders,
  judgeMessages,
  parseJudgeAnswer,
  winnerOf,
} from '../judge';

describe('judge', () => {
  it('截取超长回答与构造消息', () => {
    expect(clipForJudge('short')).toBe('short');
    const long = 'x'.repeat(20000);
    expect(clipForJudge(long).length).toBeLessThan(20000);
    const messages = judgeMessages('task', 'a', 'b', '');
    expect(messages).toHaveLength(2);
    expect(messages[1].content).toContain('<task>');
  });

  it('解析评审回答', () => {
    expect(parseJudgeAnswer('<think>x</think>{"winner":"1","reason":"better"}')).toEqual({
      pick: '1',
      reason: 'better',
    });
    expect(parseJudgeAnswer('winner is response 2')).toEqual({
      pick: '2',
      reason: 'winner is response 2'.replace(/winner\W{0,4}(?:is\s+)?(?:response[\s_]*)?(1|2|tie|a|b)\b/i, '').replace(/\s+/g, ' ').trim(),
    });
    expect(parseJudgeAnswer('nothing here')).toBeNull();
  });

  it('胜负换算、合并与校验', () => {
    expect(winnerOf('1', false)).toBe('a');
    expect(winnerOf('1', true)).toBe('b');
    expect(winnerOf('tie', true)).toBe('tie');
    expect(combineOrders({ winner: 'a', reason: 'x' }, { winner: 'a', reason: 'y' })).toMatchObject({
      winner: 'a',
      consistent: true,
    });
    expect(combineOrders({ winner: 'a', reason: 'x' }, { winner: 'b', reason: 'y' })).toMatchObject({
      winner: 'tie',
      consistent: false,
    });
    expect(cleanVerdict({ winner: 'a', reason: 'r', model: 'm', at: 't' })).toEqual({
      winner: 'a',
      reason: 'r',
      model: 'm',
      at: 't',
    });
    expect(cleanVerdict({ winner: 'x' })).toBeNull();
    expect(agreement([{ vote: 'a', judge: { winner: 'a', reason: '', model: '', at: '' } }, { vote: 'skip', judge: null }])).toEqual({ both: 1, agree: 1 });
    expect(() => cleanJob({ source: 'wbench', sourceId: 'r1', modelId: 'm', items: [] })).toThrow();
    expect(cleanJob({ source: 'wbench', sourceId: 'r1', modelId: 'm', items: [{ key: 'k', task: 't', a: '1', b: '2' }] }).items).toHaveLength(1);
  });
});
