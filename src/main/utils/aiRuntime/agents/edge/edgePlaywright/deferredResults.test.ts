// info deferredResults.test：deferred result（挂起执行结果）单测
// info 验证：登记/续等/清理/续等超时/结果复用

import { EdgeDeferredResultStore } from './deferredResults';

describe('EdgeDeferredResultStore', () => {
  jest.useFakeTimers();

  afterEach(() => {
    jest.clearAllTimers();
  });

  test('createDeferredResult 生成带 id 与 promise 的结果引用', async () => {
    const store = new EdgeDeferredResultStore();
    const deferred = store.createDeferredResult();
    expect(deferred.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof deferred.promise.then).toBe('function');
  });

  test('waitForDeferredResult 在 promise settle 后返回结果', async () => {
    const store = new EdgeDeferredResultStore();
    const deferred = store.createDeferredResult();
    const pending = store.waitForDeferredResult(deferred.id, 5000);
    deferred.resolve('payload');
    await expect(pending).resolves.toBe('payload');
    // 结果被消费后从存储移除
    expect(store.has(deferred.id)).toBe(false);
  });

  test('waitForDeferredResult 在超时后抛出错误并移除条目', async () => {
    const store = new EdgeDeferredResultStore();
    const deferred = store.createDeferredResult();
    const pending = store.waitForDeferredResult(deferred.id, 100).catch((err) => err);
    jest.advanceTimersByTime(200);
    const error = await pending;
    expect(error).toBeInstanceOf(Error);
    expect(store.has(deferred.id)).toBe(false);
  });

  test('未知 id 抛错', async () => {
    const store = new EdgeDeferredResultStore();
    await expect(store.waitForDeferredResult('missing', 100)).rejects.toThrow(/No deferred result/);
  });

  test('5 分钟清理定时器自动移除过期条目', async () => {
    const store = new EdgeDeferredResultStore();
    const deferred = store.createDeferredResult();
    expect(store.has(deferred.id)).toBe(true);
    // 推进 5 分钟 + 缓冲，触发清理
    jest.advanceTimersByTime(5 * 60 * 1000 + 100);
    expect(store.has(deferred.id)).toBe(false);
  });
});