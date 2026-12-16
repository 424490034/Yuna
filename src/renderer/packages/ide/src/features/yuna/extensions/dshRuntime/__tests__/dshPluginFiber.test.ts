/**
 * dshPluginFiber 用例：async 装配的 await/Promise.all 决议、句柄释放与父作用域级联回收。
 */
import { createDshFiber, runDshEffect } from '../dshPluginFiber';

describe('dshPluginFiber', () => {
  it('async 装配可 await 与 Promise.all，决议结果不带 then 防自吸收', async () => {
    const parentBag: Array<() => unknown> = [];
    const fiber = createDshFiber(async () => {
      await Promise.resolve();
      return () => undefined;
    }, parentBag);
    const resolved = await fiber;
    expect(resolved).not.toBe(fiber);
    expect(typeof resolved.dispose).toBe('function');
    expect(resolved.disposed).toBe(false);
    await Promise.all([fiber]);
    await fiber.dispose();
    expect(fiber.disposed).toBe(true);
  });

  it('子作用域释放级联回收全部 effect 条目', async () => {
    const parentBag: Array<() => unknown> = [];
    const order: string[] = [];
    const parent = createDshFiber((bag) => {
      const child = createDshFiber((childBag) => {
        childBag.push(() => {
          order.push('child-effect');
        });
        return undefined;
      }, bag);
      void child;
      bag.push(() => {
        order.push('parent-effect');
      });
      return undefined;
    }, parentBag);
    await parent;
    await parent.dispose();
    // info 释放按登记逆序：后登记（parent-effect）先执行，先登记的子 fiber 随后级联
    expect(order).toEqual(['parent-effect', 'child-effect']);
  });

  it('同步装配抛错时 await 按原错误 reject', async () => {
    const fiber = createDshFiber(() => {
      throw new Error('boom');
    }, []);
    await expect(fiber.await()).rejects.toThrow('boom');
  });

  it('effect 返回 generator 时逐条收集释放器并逆序执行', async () => {
    const order: string[] = [];
    const disposable = runDshEffect(function * () {
      yield () => {
        order.push('first');
      };
      yield () => {
        order.push('second');
      };
    });
    await disposable();
    expect(order).toEqual(['second', 'first']);
  });
});
