/**
 * @jest-environment jsdom
 */
// 客户端快照 store 桥用例：官方导出面（shallowEqual / defineStore / createSnapshotStore / notifySubscribers）。
import {
  createSnapshotStore,
  defineStore,
  notifySubscribers,
  shallowEqual,
  type ActionsDecl,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import { Storage } from '../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/utils/storage';

describe('dshClientStoreBridge', () => {
  it('shallowEqual 按对象自有键、Map/Set 内容与数组位置比较', () => {
    expect(shallowEqual(1, 1)).toBe(true);
    expect(shallowEqual({ a: 1, b: [2] }, { a: 1, b: [2] })).toBe(false);
    expect(shallowEqual({ a: 1, b: 'x' }, { a: 1, b: 'x' })).toBe(true);
    expect(shallowEqual([1, 2], [1, 2])).toBe(true);
    expect(shallowEqual(new Map([['k', 1]]), new Map([['k', 1]]))).toBe(true);
    expect(shallowEqual(new Map([['k', 1]]), new Map([['k', 2]]))).toBe(false);
    expect(shallowEqual(new Set([1, 2]), new Set([2, 1]))).toBe(true);
    expect(shallowEqual(new Set([1, 2]), new Set([1, 3]))).toBe(false);
  });

  it('defineStore 烘焙 init/actions 并隔离实例状态', () => {
    const handle = defineStore({
      init: () => ({ count: 0 }),
      actions: {
        add: (draft) => {
          draft.count += 1;
        },
      } as ActionsDecl<{ count: number }>,
    });
    const first = handle.create();
    const second = handle.create();
    const listener = jest.fn();
    first.subscribe(listener);
    first.actions.add();
    expect(first.getSnapshot()).toEqual({ count: 1 });
    expect(second.getSnapshot()).toEqual({ count: 0 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(handle.spec.init()).toEqual({ count: 0 });
  });

  it('defineStore 持久化按作用域键区分且 clearPersisted 清理', () => {
    const handle = defineStore({
      init: () => ({ value: 0 }),
      persist: 'demo-store',
      actions: {
        bump: (draft) => {
          draft.value += 1;
        },
      },
    });
    const session = handle.create('s1');
    session.actions.bump();
    expect(Storage.get('demo-store.s1')).toBe(JSON.stringify({ value: 1 }));
    const restored = handle.create('s1');
    expect(restored.getSnapshot()).toEqual({ value: 1 });
    restored.clearPersisted();
    expect(Storage.get('demo-store.s1')).toBeUndefined();
  });

  it('createSnapshotStore 的 raf 模式合并同帧多次通知', async () => {
    const store = createSnapshotStore({ n: 0 }, { flush: 'raf' });
    const listener = jest.fn();
    store.subscribe(listener);
    store.update((draft) => {
      draft.n = 1;
    });
    store.update((draft) => {
      draft.n = 2;
    });
    expect(listener).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toEqual({ n: 2 });
  });

  it('notifySubscribers 单订阅者异常不阻断其余派发', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const healthy = jest.fn();
    notifySubscribers(
      [
        () => {
          throw new Error('boom');
        },
        healthy,
      ],
      '[test]',
    );
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
