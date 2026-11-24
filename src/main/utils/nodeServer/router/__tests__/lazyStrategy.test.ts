/**
 * @jest-environment node
 */

import {
  createLazyStrategyPattern,
  LazyRouterGroup,
} from '../lazyStrategy';

/** 构造路由枚举键值对 */
const makeEntries = (
  pairs: Array<[string, string]>,
): ReadonlyArray<readonly [string, string]> =>
  pairs.map(([key, url]) => [key, url] as const);

/** 构造按前缀分组的懒加载组 */
const makeGroup = (
  name: string,
  prefix: string,
  load: LazyRouterGroup['load'],
): LazyRouterGroup => ({
  name,
  matchKey: (key) => key.startsWith(prefix),
  load,
});

describe('路由懒加载策略表', () => {
  it('首次命中才加载，且同一组只加载一次', async () => {
    const handler = jest.fn((value: unknown) => ({ handled: value }));
    const load = jest.fn(async () => ({ '/foo': handler }));
    const pattern = createLazyStrategyPattern({
      eager: {},
      groups: [makeGroup('fooGroup', 'Foo', load)],
      urlEntries: makeEntries([['FooQuery', '/foo']]),
    });

    const lazy = pattern['/foo'];
    expect(typeof lazy).toBe('function');
    expect(load).not.toHaveBeenCalled();

    const first = await (lazy as (arg: unknown) => Promise<unknown>)(1);
    const second = await (lazy as (arg: unknown) => Promise<unknown>)(2);

    expect(first).toEqual({ handled: 1 });
    expect(second).toEqual({ handled: 2 });
    expect(load).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('并发首命中共享同一次加载', async () => {
    let resolveLoad: (map: Record<string, unknown>) => void = () => undefined;
    const handler = jest.fn(async (value: unknown) => value);
    const load = jest.fn(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const pattern = createLazyStrategyPattern({
      eager: {},
      groups: [makeGroup('fooGroup', 'Foo', load)],
      urlEntries: makeEntries([['FooQuery', '/foo']]),
    });

    const lazy = pattern['/foo'] as (arg: unknown) => Promise<unknown>;
    const firstTask = lazy('first');
    const secondTask = lazy('second');

    expect(load).toHaveBeenCalledTimes(1);

    resolveLoad({ '/foo': handler });

    await expect(firstTask).resolves.toBe('first');
    await expect(secondTask).resolves.toBe('second');
    expect(load).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('重复注册同名组时保持幂等', async () => {
    const firstLoad = jest.fn(async () => ({ '/foo': () => 'first' }));
    const secondLoad = jest.fn(async () => ({ '/foo': () => 'second' }));
    const pattern = createLazyStrategyPattern({
      eager: {},
      groups: [
        makeGroup('shared', 'Foo', firstLoad),
        makeGroup('shared', 'Foo', secondLoad),
      ],
      urlEntries: makeEntries([['FooQuery', '/foo']]),
    });

    const result = await (pattern['/foo'] as () => Promise<unknown>)();

    expect(result).toBe('first');
    expect(firstLoad).toHaveBeenCalledTimes(1);
    expect(secondLoad).not.toHaveBeenCalled();
  });

  it('未命中返回 undefined，不触发懒加载', async () => {
    const load = jest.fn(async () => ({ '/foo': () => 'foo' }));
    const pattern = createLazyStrategyPattern({
      eager: {},
      groups: [makeGroup('fooGroup', 'Foo', load)],
      urlEntries: makeEntries([['FooQuery', '/foo']]),
    });

    expect(pattern['/unknown']).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it('组内缺少对应处理器时返回 undefined', async () => {
    const load = jest.fn(async () => ({}));
    const pattern = createLazyStrategyPattern({
      eager: {},
      groups: [makeGroup('fooGroup', 'Foo', load)],
      urlEntries: makeEntries([['FooQuery', '/foo']]),
    });

    const result = await (pattern['/foo'] as () => Promise<unknown>)();

    expect(result).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('启动期处理器优先于懒加载组', async () => {
    const eagerHandler = () => 'eager';
    const load = jest.fn(async () => ({ '/foo': () => 'lazy' }));
    const pattern = createLazyStrategyPattern({
      eager: { '/foo': eagerHandler },
      groups: [makeGroup('fooGroup', 'Foo', load)],
      urlEntries: makeEntries([['FooQuery', '/foo']]),
    });

    expect(pattern['/foo']).toBe(eagerHandler);
    expect(load).not.toHaveBeenCalled();
  });

  it('加载失败后可重试且不在失败后缓存', async () => {
    const handler = () => 'ok';
    const load = jest
      .fn<Promise<Record<string, unknown>>, []>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ '/foo': handler });
    const pattern = createLazyStrategyPattern({
      eager: {},
      groups: [makeGroup('fooGroup', 'Foo', load)],
      urlEntries: makeEntries([['FooQuery', '/foo']]),
    });

    const lazy = pattern['/foo'] as () => Promise<unknown>;

    await expect(lazy()).rejects.toThrow('boom');
    await expect(lazy()).resolves.toBe('ok');
    expect(load).toHaveBeenCalledTimes(2);
  });
});
