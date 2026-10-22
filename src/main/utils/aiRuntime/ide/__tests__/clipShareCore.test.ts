/**
 * 会话片段分享单测
 */
import { createClipPayload, createClipStore } from '../docs/sessionClipCore';

describe('会话片段载荷', () => {
  const messages = [
    { role: 'user', content: '手机号 13800001111 请记录' },
    { role: 'assistant', content: '已记录' },
  ];

  it('按角色分段并生成唯一编号', () => {
    const payload = createClipPayload(messages, { now: 1000 });
    expect(payload.text).toContain('[用户]');
    expect(payload.text).toContain('[助手]');
    expect(payload.messageCount).toBe(2);
    expect(payload.id.startsWith('clip-')).toBe(true);
    expect(payload.expiresAt).toBeGreaterThan(payload.createdAt);
  });

  it('注入脱敏函数同时作用于标题与正文', () => {
    const payload = createClipPayload(messages, {
      title: '片段 13800001111',
      redact: (text) => text.replace(/1[3-9]\d{9}/g, '***'),
    });
    expect(payload.text).not.toContain('13800001111');
    expect(payload.title).not.toContain('13800001111');
  });

  it('超长内容截断并标记', () => {
    const payload = createClipPayload(messages, { maxChars: 10 });
    expect(payload.truncated).toBe(true);
    expect(payload.text).toContain('已截断');
  });

  it('未超长不标记截断', () => {
    const payload = createClipPayload(messages, { maxChars: 1000 });
    expect(payload.truncated).toBe(false);
  });
});

describe('本地片段库', () => {
  /** 构造样例 */
  const payload = createClipPayload([{ role: 'user', content: '内容' }], { now: 0, ttlMs: 5000 });

  it('写入后可读', () => {
    const store = createClipStore();
    store.put(payload);
    expect(store.get(payload.id, 1000)?.text).toContain('内容');
    expect(store.size()).toBe(1);
  });

  it('过期后不可读并清理', () => {
    const store = createClipStore();
    store.put(payload);
    expect(store.get(payload.id, 6000)).toBeUndefined();
    expect(store.size()).toBe(0);
  });

  it('消费一次后删除', () => {
    const store = createClipStore();
    store.put(payload);
    expect(store.consume(payload.id, 1000)).toBeDefined();
    expect(store.get(payload.id, 1000)).toBeUndefined();
  });

  it('撤销与批量清理', () => {
    const store = createClipStore();
    store.put(payload);
    const second = createClipPayload([{ role: 'user', content: '另一段' }], { now: 0, ttlMs: 100000 });
    store.put(second);
    expect(store.revoke(second.id)).toBe(true);
    expect(store.revoke(second.id)).toBe(false);
    expect(store.size()).toBe(1);
    expect(store.sweep(10000)).toBe(1);
    expect(store.size()).toBe(0);
  });
});
