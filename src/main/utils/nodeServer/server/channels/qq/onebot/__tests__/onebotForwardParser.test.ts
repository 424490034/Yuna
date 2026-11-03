// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotForwardParser.test.ts
// info 合并转发消息展开测试：节点拼接、上限截断、非法输入

import { FORWARD_MAX_CHARS, FORWARD_MAX_NODES, parseForwardNodes } from '../onebotForwardParser';

describe('parseForwardNodes', () => {
  it('非数组输入返回 null', () => {
    expect(parseForwardNodes(null)).toBeNull();
    expect(parseForwardNodes('text')).toBeNull();
    expect(parseForwardNodes({})).toBeNull();
  });

  it('展开节点为「发送者: 内容」拼接', () => {
    const nodes = [
      { sender: 'Alice', content: '第一条' },
      { sender: 'Bob', content: [{ type: 'text', data: { text: '第二条' } }] },
    ];
    const result = parseForwardNodes(nodes);
    expect(result).not.toBeNull();
    expect(result?.text).toContain('Alice: 第一条');
    expect(result?.text).toContain('Bob: 第二条');
    expect(result?.truncated).toBe(false);
    expect(result?.nodeCount).toBe(2);
  });

  it('无发送者时仅输出内容', () => {
    const result = parseForwardNodes([{ content: '匿名消息' }]);
    expect(result?.text).toBe('匿名消息');
  });

  it('超过节点上限截断并标记', () => {
    const nodes = Array.from({ length: FORWARD_MAX_NODES + 10 }, (_, i) => ({ content: `m${i}` }));
    const result = parseForwardNodes(nodes);
    expect(result?.nodeCount).toBe(FORWARD_MAX_NODES);
    expect(result?.truncated).toBe(true);
    expect(result?.text).toContain(`m${FORWARD_MAX_NODES - 1}`);
    expect(result?.text).not.toContain(`m${FORWARD_MAX_NODES}`);
  });

  it('超过字符上限截断并标记', () => {
    const nodes = Array.from({ length: 10 }, () => ({ content: 'x'.repeat(FORWARD_MAX_CHARS / 2) }));
    const result = parseForwardNodes(nodes);
    expect(result?.truncated).toBe(true);
    expect(result?.text.length).toBeLessThanOrEqual(FORWARD_MAX_CHARS + 20);
  });

  it('节点内容为段数组时提取文本', () => {
    const result = parseForwardNodes([
      { content: [{ type: 'text', data: { text: '段内文本' } }] },
    ]);
    expect(result?.text).toContain('段内文本');
  });

  it('兼容 OneBot 真实节点形状（message 段数组 + sender 对象）', () => {
    const result = parseForwardNodes([
      {
        sender: { card: '群名片', nickname: '昵称' },
        message: [
          { type: 'text', data: { text: '真实节点一' } },
          { type: 'image', data: { url: 'http://x/a.png' } },
        ],
      },
      {
        sender: { nickname: '昵称二' },
        message: [{ type: 'text', data: { text: '真实节点二' } }],
      },
    ]);
    expect(result?.text).toContain('群名片: 真实节点一');
    expect(result?.text).toContain('昵称二: 真实节点二');
    expect(result?.nodeCount).toBe(2);
  });

  it('sender 对象缺 card 时回退 nickname', () => {
    const result = parseForwardNodes([
      { sender: { nickname: '只昵称' }, message: [{ type: 'text', data: { text: '内容' } }] },
    ]);
    expect(result?.text).toBe('只昵称: 内容');
  });
});
