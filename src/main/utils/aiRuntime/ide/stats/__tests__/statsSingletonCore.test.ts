/**
 * @jest-environment node
 */
// info statsSingletonCore 测试：并发初始化只调用一次、失败清缓存可重试

import { createAsyncSingleton } from '../statsSingletonCore';

describe('createAsyncSingleton', () => {
  it('并发三次 get 只调用 factory 一次且结果一致', async () => {
    let calls = 0;
    // info 用 deferred 保证三个 get 都在 factory 完成前进入
    let release: (value: string) => void = () => undefined;
    const deferred = new Promise<string>((resolve) => {
      release = resolve;
    });
    const singleton = createAsyncSingleton(async () => {
      calls += 1;
      return deferred;
    });
    const first = singleton.get();
    const second = singleton.get();
    const third = singleton.get();
    release('ready');
    await expect(Promise.all([first, second, third])).resolves.toEqual([
      'ready',
      'ready',
      'ready',
    ]);
    expect(calls).toBe(1);
  });

  it('factory 失败后清空缓存，下一次可重试成功', async () => {
    let calls = 0;
    const singleton = createAsyncSingleton(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('boom');
      }
      return calls;
    });
    await expect(singleton.get()).rejects.toThrow('boom');
    await expect(singleton.get()).resolves.toBe(2);
    expect(calls).toBe(2);
  });

  it('reset 后可重新初始化', async () => {
    let calls = 0;
    const singleton = createAsyncSingleton(async () => {
      calls += 1;
      return calls;
    });
    await expect(singleton.get()).resolves.toBe(1);
    singleton.reset();
    await expect(singleton.get()).resolves.toBe(2);
  });
});
