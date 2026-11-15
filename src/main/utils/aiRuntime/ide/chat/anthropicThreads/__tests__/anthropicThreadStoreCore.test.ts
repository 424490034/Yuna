/**
 * @jest-environment node
 */
// info anthropicThreadStoreCore 单元测试 — 持久化往返、损坏丢弃与过期淘汰

import {
  buildElectronThreadStoreOptions,
  createAnthropicThreadChainStore,
  createMemoryThreadStateBackend,
  parseAnthropicThreadChain,
  resolveAnthropicThreadStoreDir,
} from '../anthropicThreadStoreCore';
import type { AnthropicThreadChain } from '../anthropicThreadTypes';

/** 构造带锚点的会话链 */
function chainWithAnchor(messageId: string, storedAt: number): AnthropicThreadChain {
  return {
    refusedContinues: 0,
    disabled: false,
    anchor: {
      messageId,
      messages: [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: [{ type: 'text', text: 'A' }] },
      ],
      fingerprint: { model: 'claude', fallbacks: false, betas: '' },
      storedAt,
    },
  };
}

describe('anthropicThreadStoreCore', () => {
  it('写入后可完整读回', () => {
    const backend = createMemoryThreadStateBackend();
    const store = createAnthropicThreadChainStore({ backend });
    const chain = chainWithAnchor('msg_1', 1000);
    store.write('t1', chain);
    expect(store.read('t1')).toEqual(chain);
  });

  it('损坏状态被丢弃并返回 undefined', () => {
    const backend = createMemoryThreadStateBackend({
      badTop: 'garbage',
      badAnchor: { disabled: false, refusedContinues: 0, anchor: { messageId: 1 } },
    });
    const store = createAnthropicThreadChainStore({ backend });
    expect(store.read('badTop')).toBeUndefined();
    expect(store.read('badAnchor')).toBeUndefined();
    expect(backend.read('badTop')).toBeUndefined();
    expect(backend.read('badAnchor')).toBeUndefined();
    expect(parseAnthropicThreadChain(null)).toBeUndefined();
  });

  it('写入时淘汰超过保留时长的旧链', () => {
    const backend = createMemoryThreadStateBackend();
    const now = 30 * 24 * 60 * 60 * 1000;
    const store = createAnthropicThreadChainStore({ backend, now: () => now });
    backend.write('old', chainWithAnchor('msg_old', now - 25 * 60 * 60 * 1000));
    store.write('fresh', chainWithAnchor('msg_new', now));
    const snapshot = backend.snapshot();
    expect(snapshot.old).toBeUndefined();
    expect(snapshot.fresh).toBeDefined();
  });

  it('注入目录优先：electron-store 选项使用显式 cwd 且不回落 cwd', () => {
    const storeDir = '/tmp/yuna-thread-store-injected';
    expect(buildElectronThreadStoreOptions(storeDir)).toEqual({
      name: 'yuna-anthropic-threads',
      cwd: storeDir,
    });
    expect(buildElectronThreadStoreOptions(undefined)).toEqual({
      name: 'yuna-anthropic-threads',
    });
  });

  it('存储目录解析：专用变量优先于 userData，未注入返回 undefined', () => {
    expect(
      resolveAnthropicThreadStoreDir({
        YUNA_ANTHROPIC_THREAD_STORE_DIR: '/dedicated',
        YUNA_USER_DATA_DIR: '/user-data',
      }),
    ).toBe('/dedicated');
    expect(resolveAnthropicThreadStoreDir({ YUNA_USER_DATA_DIR: '/user-data' })).toBe(
      '/user-data',
    );
    expect(resolveAnthropicThreadStoreDir({})).toBeUndefined();
  });
});
