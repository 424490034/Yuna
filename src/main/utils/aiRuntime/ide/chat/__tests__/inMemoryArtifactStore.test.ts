// info 内存产物存储单测：编号分配、会话隔离、字节预算淘汰、有效期失效

import { InMemoryArtifactStore, type InMemoryArtifactEntry } from '../inMemoryArtifactStore';

/** 构造内存产物条目 */
function makeEntry(content: string): InMemoryArtifactEntry {
  return {
    content,
    bytes: Buffer.byteLength(content, 'utf8'),
    truncated: false,
    elidedBytes: 0,
  };
}

describe('InMemoryArtifactStore', () => {
  it('编号按会话单调分配且互不干扰', () => {
    const store = new InMemoryArtifactStore();
    expect([store.reserveId('a'), store.reserveId('a'), store.reserveId('b')]).toEqual(['1', '2', '1']);
  });

  it('保存后可读取、列举并按会话隔离', () => {
    const store = new InMemoryArtifactStore();
    store.save({ sessionId: 'a', id: '2', entry: makeEntry('alpha') });
    store.save({ sessionId: 'a', id: '1', entry: makeEntry('beta') });
    store.save({ sessionId: 'b', id: '1', entry: makeEntry('gamma') });

    expect(store.get('a', '2')?.content).toBe('alpha');
    expect(store.listIds('a')).toEqual(['1', '2']);
    expect(store.get('b', '1')?.content).toBe('gamma');
    expect(store.get('a', '1')?.content).toBe('beta');
  });

  it('清空会话后编号重新从 1 开始且条目不可读', () => {
    const store = new InMemoryArtifactStore();
    store.save({ sessionId: 'a', id: '1', entry: makeEntry('alpha') });
    store.clearSession('a');

    expect(store.get('a', '1')).toBeUndefined();
    expect(store.listIds('a')).toEqual([]);
    expect(store.reserveId('a')).toBe('1');
  });

  it('清理前保留代号的在途写入被丢弃', () => {
    const store = new InMemoryArtifactStore();
    const generation = store.generationOf('a');
    store.clearSession('a');

    expect(
      store.save({ sessionId: 'a', id: '1', entry: makeEntry('stale'), generation }),
    ).toBe(false);
    expect(store.get('a', '1')).toBeUndefined();
    expect(store.generationOf('a')).toBe(generation + 1);
  });

  it('总字节预算触发最旧条目淘汰', () => {
    const store = new InMemoryArtifactStore({ maxBytes: 10 });
    store.save({ sessionId: 'a', id: '1', entry: makeEntry('123456') });
    store.save({ sessionId: 'a', id: '2', entry: makeEntry('abcdef') });

    expect(store.get('a', '1')).toBeUndefined();
    expect(store.get('a', '2')?.content).toBe('abcdef');
  });

  it('有效期到期后条目失效', async () => {
    const store = new InMemoryArtifactStore({ ttlMs: 30 });
    store.save({ sessionId: 'a', id: '1', entry: makeEntry('alpha') });
    expect(store.get('a', '1')?.content).toBe('alpha');

    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(store.get('a', '1')).toBeUndefined();
  });
});
