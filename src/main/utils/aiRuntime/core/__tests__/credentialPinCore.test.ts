/**
 * credentialPinCore 测试 — 会话钉账户（钉住→恢复选同账户 / 失效解钉回退 / 旧会话兼容 / 开关位）
 */
import { createAuthPool } from '../authPoolCore';
import {
  createInMemoryCredentialPinStore,
  getPinnedAccount,
  pinServedAccount,
  resolveWithCredentialPin,
  unpinServedAccount,
} from '../credentialPinCore';

/** 构造双账户健康池（A 先注册，B 后注册且最近成功时间更新） */
function createTwoAccountPool(): ReturnType<typeof createAuthPool> {
  const pool = createAuthPool();
  pool.register({ id: 'acct-a', providerId: 'anthropic' });
  pool.register({ id: 'acct-b', providerId: 'anthropic' });
  return pool;
}

/** 钉住→恢复选同账户 */
describe('resolveWithCredentialPin · 钉住恢复', () => {
  it('钉住账户健康时亲和命中同账户，钉记录保持', () => {
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-a', 1000);
    pool.markSuccess('acct-b', 2000);
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-a', 3000);
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-1' });
    expect(result.selection.accountId).toBe('acct-a');
    expect(result.pinnedAccountId).toBe('acct-a');
    expect(result.unpinned).toBe(false);
    expect(getPinnedAccount(store, 'thread-1')).toBe('acct-a');
  });

  it('钉住后即使其他账户更新成功时间仍优先钉账户（跨重启粘性）', () => {
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-b', 5000);
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-a', 1000);
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-1' });
    expect(result.selection.accountId).toBe('acct-a');
  });
});

/** 账户失效解钉回退 */
describe('resolveWithCredentialPin · 失效解钉', () => {
  it('钉住账户进入冷却时解钉并回退健康账户', () => {
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-a', 1000);
    pool.markSuccess('acct-b', 2000);
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-a', 3000);
    // info acct-a 失败进入冷却
    pool.markFailure('acct-a', 4000);
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-1', now: 4500 });
    expect(result.selection.accountId).toBe('acct-b');
    expect(result.unpinned).toBe(true);
    expect(result.pinnedAccountId).toBeUndefined();
    // info 解钉后钉记录清除
    expect(getPinnedAccount(store, 'thread-1')).toBeUndefined();
  });

  it('钉住账户被移出池时经查询接口快速解钉回退', () => {
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-b', 1000);
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-gone', 2000);
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-1' });
    expect(result.selection.accountId).toBe('acct-b');
    expect(result.unpinned).toBe(true);
    expect(getPinnedAccount(store, 'thread-1')).toBeUndefined();
  });

  it('解钉回退后按池规则重选（降级语义透传）', () => {
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-a', 1000);
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-a', 2000);
    pool.markFailure('acct-a', 3000);
    pool.markFailure('acct-b', 3500);
    // info 双账户均冷却：池降级选最早解冻账户，解钉结论透传降级标注
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-1', now: 4000 });
    expect(result.selection.degraded).toBe(true);
    expect(result.unpinned).toBe(true);
  });
});

/** 旧会话无账户字段兼容 */
describe('resolveWithCredentialPin · 旧会话兼容', () => {
  it('无钉记录时走现状池选择路径，不写钉记录', () => {
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-b', 1000);
    const store = createInMemoryCredentialPinStore();
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-legacy' });
    expect(result.selection.accountId).toBe('acct-b');
    expect(result.pinnedAccountId).toBeUndefined();
    expect(result.unpinned).toBe(false);
    expect(getPinnedAccount(store, 'thread-legacy')).toBeUndefined();
  });

  it('存储读取异常按无钉记录兼容（不抛出）', () => {
    const pool = createTwoAccountPool();
    // info 模拟损坏的持久化适配器：load 抛错按未钉处理
    const brokenStore = {
      load: () => {
        throw new Error('corrupted');
      },
      save: () => undefined,
    };
    const result = resolveWithCredentialPin({ pool, store: brokenStore, threadId: 'thread-x' });
    expect(result.unpinned).toBe(false);
    expect(result.selection.message).toBe(pool.select({}).message);
  });
});

/** 禁用开关位 */
describe('credentialPin · 禁用开关', () => {
  const ENV_NAME = 'YUAN_DISABLE_CREDENTIAL_PIN';

  afterEach(() => {
    delete process.env[ENV_NAME];
  });

  it('开关关闭时忽略钉记录，行为与现状池选择一致', () => {
    process.env[ENV_NAME] = '1';
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-b', 5000);
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-a', 1000);
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-1' });
    expect(result.selection.accountId).toBe('acct-b');
    expect(result.pinnedAccountId).toBeUndefined();
    expect(result.unpinned).toBe(false);
  });

  it('开关关闭时钉住写入为空操作', () => {
    process.env[ENV_NAME] = 'true';
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-a', 1000);
    expect(getPinnedAccount(store, 'thread-1')).toBeUndefined();
  });

  it('显式 enabled 入参优先于环境变量', () => {
    process.env[ENV_NAME] = '1';
    const pool = createTwoAccountPool();
    pool.markSuccess('acct-a', 1000);
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 'thread-1', 'acct-a', 2000);
    const result = resolveWithCredentialPin({ pool, store, threadId: 'thread-1', enabled: true });
    expect(result.selection.accountId).toBe('acct-a');
  });
});

/** 钉存储基础行为 */
describe('createInMemoryCredentialPinStore', () => {
  it('save 后 load 读回，save undefined 清除', () => {
    const store = createInMemoryCredentialPinStore();
    store.save('t1', { accountId: 'acct-a', pinnedAt: 100 });
    expect(store.load('t1')).toEqual({ accountId: 'acct-a', pinnedAt: 100 });
    store.save('t1', undefined);
    expect(store.load('t1')).toBeUndefined();
  });

  it('unpinServedAccount 清除钉记录', () => {
    const store = createInMemoryCredentialPinStore();
    pinServedAccount(store, 't1', 'acct-a', 100);
    unpinServedAccount(store, 't1');
    expect(getPinnedAccount(store, 't1')).toBeUndefined();
  });
});
