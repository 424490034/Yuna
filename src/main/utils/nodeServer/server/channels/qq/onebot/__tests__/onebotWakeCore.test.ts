/**
 * onebotWakeCore 测试：唤醒评分、缓冲窗口与上下文拼接。
 */

import {
  OneBotWakeBuffer,
  decideOneBotWake,
  scoreOneBotWake,
  withBufferedContext,
} from '../onebotWakeCore';

describe('decideOneBotWake', () => {
  it('低价值短消息进入缓冲', () => {
    const decision = decideOneBotWake({
      text: '哈哈',
      isGroup: true,
      mentioned: false,
      isReply: false,
      threshold: 40,
    });
    expect(decision.wake).toBe(false);
    expect(decision.reason).toBe('buffer');
  });

  it('@ 机器人直接唤醒', () => {
    const decision = decideOneBotWake({
      text: '在吗',
      isGroup: true,
      mentioned: true,
      isReply: false,
      threshold: 40,
    });
    expect(decision.wake).toBe(true);
    expect(decision.reason).toBe('mention');
  });

  it('提问直接唤醒', () => {
    const decision = decideOneBotWake({
      text: '这个怎么配置？',
      isGroup: true,
      mentioned: false,
      isReply: false,
      threshold: 40,
    });
    expect(decision.wake).toBe(true);
    expect(decision.reason).toBe('question');
  });

  it('私聊直接唤醒', () => {
    const decision = decideOneBotWake({
      text: '你好',
      isGroup: false,
      mentioned: false,
      isReply: false,
      threshold: 40,
    });
    expect(decision.wake).toBe(true);
    expect(decision.reason).toBe('private');
  });

  it('长消息叠加关键词后达到阈值唤醒', () => {
    const text = '帮我总结一下最近的报错和错误日志，谢谢';
    const score = scoreOneBotWake({
      text,
      isGroup: true,
      mentioned: false,
      isReply: false,
      threshold: 40,
    });
    expect(score).toBeGreaterThanOrEqual(40);
    const decision = decideOneBotWake({
      text,
      isGroup: true,
      mentioned: false,
      isReply: false,
      threshold: 40,
    });
    expect(decision.wake).toBe(true);
    expect(decision.reason).toBe('score');
  });
});

describe('OneBotWakeBuffer', () => {
  it('按会话隔离并取出后清空', () => {
    const buffer = new OneBotWakeBuffer();
    buffer.push('group:1', {
      userId: '1',
      senderName: '甲',
      text: '第一条',
      receivedAt: 1000,
    });
    buffer.push('group:2', {
      userId: '2',
      senderName: '乙',
      text: '第二条',
      receivedAt: 1000,
    });
    const first = buffer.take('group:1', 1000);
    expect(first).toHaveLength(1);
    expect(first[0]?.text).toBe('第一条');
    expect(buffer.take('group:1', 1000)).toHaveLength(0);
    expect(buffer.take('group:2', 1000)).toHaveLength(1);
  });

  it('过期条目被丢弃', () => {
    const buffer = new OneBotWakeBuffer(20, 1000);
    buffer.push('group:1', {
      userId: '1',
      senderName: '甲',
      text: '旧消息',
      receivedAt: 1000,
    });
    expect(buffer.take('group:1', 5000)).toHaveLength(0);
  });

  it('超出上限时丢弃最旧条目', () => {
    const buffer = new OneBotWakeBuffer(2, 60_000);
    for (let index = 0; index < 3; index += 1) {
      buffer.push('group:1', {
        userId: String(index),
        senderName: `用户${index}`,
        text: `消息${index}`,
        receivedAt: 1000,
      });
    }
    const entries = buffer.take('group:1', 1000);
    expect(entries.map((entry) => entry.text)).toEqual(['消息1', '消息2']);
  });
});

describe('withBufferedContext', () => {
  it('拼接近期消息与当前消息', () => {
    const text = withBufferedContext('当前问题', [
      {
        userId: '1',
        senderName: '甲',
        text: '前情提要',
        receivedAt: 1000,
      },
    ]);
    expect(text).toContain('[近期未处理群消息]');
    expect(text).toContain('甲: 前情提要');
    expect(text).toContain('[当前消息]');
    expect(text).toContain('当前问题');
  });

  it('无缓冲时原样返回', () => {
    expect(withBufferedContext('原文', [])).toBe('原文');
  });
});
