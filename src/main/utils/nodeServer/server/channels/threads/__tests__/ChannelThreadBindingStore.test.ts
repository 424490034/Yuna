// info 渠道线程绑定存储测试：损坏兜底、账号清理、孤儿清理与 LRU 容量

import {
  ChannelThreadBindingStore,
  type ChannelThreadBindingBackend,
} from '../ChannelThreadBindingStore';
import { buildChannelThreadBindingKey } from '../channelThreadCore';
import { MemoryThreadBindingBackend } from './helpers/memoryBackend';

/** 构造一条绑定 */
function makeBinding(
  accountId: string,
  externalChatId: string,
  threadId: string,
  lastActiveAt = 100,
) {
  const key = buildChannelThreadBindingKey('telegram', accountId, externalChatId);
  return {
    key,
    channelType: 'telegram',
    accountId,
    externalChatId,
    threadId,
    yunaWinId: `channel-win:telegram:${accountId}`,
    workspaceRoot: 'D:/work/demo',
    workspaceIdentity: 'folder:d:/work/demo',
    chatKind: 'direct' as const,
    createdAt: lastActiveAt,
    lastActiveAt,
    status: 'active' as const,
  };
}

/** 构造使用内存后端的存储 */
function makeStore(
  backend: ChannelThreadBindingBackend,
  capacity?: number,
): ChannelThreadBindingStore {
  return new ChannelThreadBindingStore({ backend, capacity });
}

describe('ChannelThreadBindingStore 损坏兜底', () => {
  it('后端读取抛错时按空存储处理', () => {
    const backend: ChannelThreadBindingBackend = {
      read: () => {
        throw new Error('store broken');
      },
      write: () => undefined,
    };
    const store = makeStore(backend);
    expect(store.size()).toBe(0);
    expect(store.get('missing')).toBeNull();
  });

  it('不可解析的条目被丢弃，合法条目保留', () => {
    const backend = new MemoryThreadBindingBackend();
    const valid = makeBinding('acc-1', 'chat-1', 'thread-1');
    backend.value = {
      broken: { threadId: 1 },
      [valid.key]: valid,
    };
    const store = makeStore(backend);
    expect(store.size()).toBe(1);
    expect(store.get(valid.key)?.threadId).toBe('thread-1');
  });

  it('非对象存储值整体丢弃', () => {
    const backend = new MemoryThreadBindingBackend();
    backend.value = 'not-an-object';
    expect(makeStore(backend).size()).toBe(0);
  });
});

describe('ChannelThreadBindingStore 账号与孤儿清理', () => {
  it('deleteByAccount 仅清理目标账号', () => {
    const store = makeStore(new MemoryThreadBindingBackend());
    store.upsert(makeBinding('acc-1', 'chat-1', 'thread-1'));
    store.upsert(makeBinding('acc-1', 'chat-2', 'thread-2'));
    store.upsert(makeBinding('acc-2', 'chat-1', 'thread-3'));

    expect(store.deleteByAccount('telegram', 'acc-1')).toBe(2);
    expect(store.size()).toBe(1);
    expect(
      store.getByChat('telegram', 'acc-2', 'chat-1')?.threadId,
    ).toBe('thread-3');
  });

  it('pruneOrphans 删除线程已不存在的绑定', () => {
    const store = makeStore(new MemoryThreadBindingBackend());
    store.upsert(makeBinding('acc-1', 'chat-1', 'thread-1'));
    store.upsert(makeBinding('acc-1', 'chat-2', 'thread-2'));

    expect(store.pruneOrphans(new Set(['thread-1']))).toBe(1);
    expect(store.size()).toBe(1);
    expect(store.getByChat('telegram', 'acc-1', 'chat-1')?.threadId).toBe(
      'thread-1',
    );
  });
});

describe('ChannelThreadBindingStore LRU', () => {
  it('写入超容量时淘汰最久未活跃项', () => {
    const store = makeStore(new MemoryThreadBindingBackend(), 2);
    store.upsert(makeBinding('acc-1', 'chat-1', 'thread-1', 100));
    store.upsert(makeBinding('acc-1', 'chat-2', 'thread-2', 300));
    store.upsert(makeBinding('acc-1', 'chat-3', 'thread-3', 200));

    expect(store.size()).toBe(2);
    expect(store.getByChat('telegram', 'acc-1', 'chat-1')).toBeNull();
    expect(store.getByChat('telegram', 'acc-1', 'chat-2')).not.toBeNull();
    expect(store.getByChat('telegram', 'acc-1', 'chat-3')).not.toBeNull();
  });

  it('touch 刷新活跃时间后可避免被淘汰', () => {
    const store = makeStore(new MemoryThreadBindingBackend(), 2);
    const first = makeBinding('acc-1', 'chat-1', 'thread-1', 100);
    store.upsert(first);
    store.upsert(makeBinding('acc-1', 'chat-2', 'thread-2', 200));
    store.touch(first.key, 400);
    store.upsert(makeBinding('acc-1', 'chat-3', 'thread-3', 300));

    expect(store.getByChat('telegram', 'acc-1', 'chat-1')).not.toBeNull();
    expect(store.getByChat('telegram', 'acc-1', 'chat-2')).toBeNull();
  });
});
