// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotForwardFetch.test.ts
// info 合并转发远程拉取测试：真实回包形状、多 id 拼接、动作失败降级

import { FORWARD_FETCH_FAILED_HINT, fetchForwardText } from '../onebotForwardFetch';

describe('fetchForwardText', () => {
  it('调用 get_forward_msg 并展开 messages[].message 段数组 + sender 对象', async () => {
    const sendAction = jest.fn(async () => ({
      messages: [
        {
          sender: { card: '群名片', nickname: '昵称' },
          message: [{ type: 'text', data: { text: '第一条' } }],
        },
        {
          sender: { nickname: '昵称二' },
          message: [{ type: 'text', data: { text: '第二条' } }],
        },
      ],
    }));
    const text = await fetchForwardText(['fid-1'], { sendAction });
    expect(sendAction).toHaveBeenCalledWith('get_forward_msg', { id: 'fid-1' });
    expect(text).toContain('群名片: 第一条');
    expect(text).toContain('昵称二: 第二条');
  });

  it('支持回包 data 直接为节点数组', async () => {
    const sendAction = jest.fn(async () => [
      { sender: 'Alice', message: [{ type: 'text', data: { text: '数组回包' } }] },
    ]);
    const text = await fetchForwardText(['fid-2'], { sendAction });
    expect(text).toBe('Alice: 数组回包');
  });

  it('多个 forward id 分段拉取并拼接', async () => {
    const sendAction = jest.fn(async (_action: string, params: Record<string, unknown>) => ({
      messages:
        params.id === 'a'
          ? [{ content: '甲' }]
          : [{ content: '乙' }],
    }));
    const text = await fetchForwardText(['a', 'b'], { sendAction });
    expect(text).toBe('甲\n乙');
  });

  it('动作失败降级为提示文本并回调错误', async () => {
    const sendAction = jest.fn(async () => {
      throw new Error('retcode=-1');
    });
    const onError = jest.fn();
    const text = await fetchForwardText(['fid-3'], { sendAction, onError });
    expect(text).toBe(FORWARD_FETCH_FAILED_HINT);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('回包结构非法时降级为提示文本', async () => {
    const sendAction = jest.fn(async () => ({ messages: 'not-array' }));
    const text = await fetchForwardText(['fid-4'], { sendAction });
    expect(text).toBe(FORWARD_FETCH_FAILED_HINT);
  });
});
