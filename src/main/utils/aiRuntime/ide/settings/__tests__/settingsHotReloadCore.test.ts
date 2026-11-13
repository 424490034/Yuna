// info 热重载：节流合并、订阅通知、并发补跑与失败保留旧快照
import {
  createSettingsHotReloadCore,
  type SettingsHotReloadScheduler,
  type SettingsHotReloadSnapshot,
} from '../settingsHotReloadCore';
import type { SettingsFileLayers } from '../settingsScopeTypes';

/** 构造空层快照 */
function emptyLayers(): SettingsFileLayers {
  return { user: {}, project: {}, scopes: [] };
}

// info 手动调度器：测试自行触发定时回调，避免真实时钟抖动
interface ManualScheduler {
  // info 注入热重载
  scheduler: SettingsHotReloadScheduler;
  // info 触发全部已排期回调
  fireAll(): Promise<void>;
  // info 当前待触发数量
  pendingCount(): number;
  // info 最近一次排期延迟
  lastDelay(): number | undefined;
}

/** 创建手动调度器 */
function createManualScheduler(): ManualScheduler {
  const pending = new Map<number, { callback: () => void; delay: number }>();
  let sequence = 0;
  let lastDelayValue: number | undefined;
  const scheduler: SettingsHotReloadScheduler = {
    schedule(callback, delay) {
      sequence += 1;
      lastDelayValue = delay;
      pending.set(sequence, { callback, delay });
      return sequence;
    },
    cancel(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    scheduler,
    async fireAll() {
      const entries = [...pending.entries()];
      pending.clear();
      for (const [, entry] of entries) {
        entry.callback();
      }
      await Promise.resolve();
      await Promise.resolve();
    },
    pendingCount() {
      return pending.size;
    },
    lastDelay() {
      return lastDelayValue;
    },
  };
}

// info 构造可控加载器：手动决定何时完成
interface DeferredLoad {
  // info 加载调用次数
  calls(): number;
  // info 完成当前加载
  resolve(layers: SettingsFileLayers): void;
  // info 令当前加载失败
  reject(error: Error): void;
  // info 加载函数
  load(): Promise<SettingsFileLayers>;
}

/** 创建延迟加载器 */
function createDeferredLoad(_initial: SettingsFileLayers): DeferredLoad {
  let callCount = 0;
  let settle: { resolve: (layers: SettingsFileLayers) => void; reject: (error: Error) => void } | null = null;
  return {
    calls: () => callCount,
    resolve(layers) {
      settle?.resolve(layers);
      settle = null;
    },
    reject(error) {
      settle?.reject(error);
      settle = null;
    },
    load() {
      callCount += 1;
      return new Promise<SettingsFileLayers>((resolve, reject) => {
        settle = { resolve, reject };
      });
    },
  };
}

describe('settingsHotReloadCore', () => {
  it('多次变更事件按 debounce 合并为一次加载', async () => {
    const manual = createManualScheduler();
    const deferred = createDeferredLoad(emptyLayers());
    const hot = createSettingsHotReloadCore({ load: deferred.load, debounceMs: 200, scheduler: manual.scheduler });
    hot.notifyChanged();
    hot.notifyChanged();
    hot.notifyChanged();
    expect(manual.pendingCount()).toBe(1);
    expect(manual.lastDelay()).toBe(200);
    await manual.fireAll();
    expect(deferred.calls()).toBe(1);
    hot.dispose();
  });

  it('提交快照后递增 revision 并通知订阅者，退订后不再收到', async () => {
    const manual = createManualScheduler();
    let layers = emptyLayers();
    const hot = createSettingsHotReloadCore({ load: async () => layers, debounceMs: 50, scheduler: manual.scheduler });
    const received: SettingsHotReloadSnapshot[] = [];
    const unsubscribe = hot.subscribe((snapshot) => received.push(snapshot));
    hot.notifyChanged();
    await manual.fireAll();
    layers = { user: { 'a.flag': true }, project: {}, scopes: [] };
    hot.notifyChanged();
    await manual.fireAll();
    expect(received.map((snapshot) => snapshot.revision)).toEqual([1, 2]);
    expect(received[1].layers.user).toEqual({ 'a.flag': true });
    unsubscribe();
    hot.notifyChanged();
    await manual.fireAll();
    expect(received).toHaveLength(2);
    hot.dispose();
  });

  it('并发 reloadNow 共享同一次加载', async () => {
    const manual = createManualScheduler();
    const deferred = createDeferredLoad(emptyLayers());
    const hot = createSettingsHotReloadCore({ load: deferred.load, scheduler: manual.scheduler });
    const first = hot.reloadNow();
    const second = hot.reloadNow();
    expect(deferred.calls()).toBe(1);
    deferred.resolve({ user: { 'a.flag': true }, project: {}, scopes: [] });
    await Promise.all([first, second]);
    expect(hot.current()?.revision).toBe(1);
    expect(hot.revision()).toBe(1);
    hot.dispose();
  });

  it('加载期间再次变更会在当前加载完成后补跑一次', async () => {
    const manual = createManualScheduler();
    const loads: Array<{ resolve: (layers: SettingsFileLayers) => void; reject: (error: Error) => void }> = [];
    let loadCount = 0;
    const hot = createSettingsHotReloadCore({
      load: () => {
        loadCount += 1;
        return new Promise<SettingsFileLayers>((resolve, reject) => {
          loads.push({ resolve, reject });
        });
      },
      debounceMs: 10,
      scheduler: manual.scheduler,
    });
    const pending = hot.reloadNow();
    hot.notifyChanged();
    await manual.fireAll();
    loads[0].resolve({ user: { 'a.flag': true }, project: {}, scopes: [] });
    await Promise.resolve();
    await Promise.resolve();
    expect(loadCount).toBe(2);
    loads[1].resolve({ user: { 'a.flag': false }, project: {}, scopes: [] });
    await pending;
    expect(hot.revision()).toBe(2);
    expect(hot.current()?.layers.user).toEqual({ 'a.flag': false });
    hot.dispose();
  });

  it('加载失败保留上一快照且 revision 不变', async () => {
    const manual = createManualScheduler();
    let shouldFail = false;
    const errors: unknown[] = [];
    const hot = createSettingsHotReloadCore({
      load: async () => {
        if (shouldFail) {
          throw new Error('disk down');
        }
        return { user: { 'a.flag': true }, project: {}, scopes: [] };
      },
      scheduler: manual.scheduler,
      onError: (error) => errors.push(error),
    });
    await hot.reloadNow();
    shouldFail = true;
    await hot.reloadNow();
    expect(hot.revision()).toBe(1);
    expect(hot.current()?.layers.user).toEqual({ 'a.flag': true });
    expect(errors).toHaveLength(1);
    hot.dispose();
  });

  it('dispose 后忽略变更事件与在途结果', async () => {
    const manual = createManualScheduler();
    const deferred = createDeferredLoad(emptyLayers());
    const hot = createSettingsHotReloadCore({ load: deferred.load, scheduler: manual.scheduler });
    const pending = hot.reloadNow();
    hot.dispose();
    deferred.resolve({ user: { 'a.flag': true }, project: {}, scopes: [] });
    await pending;
    hot.notifyChanged();
    expect(manual.pendingCount()).toBe(0);
    expect(hot.current()).toBeUndefined();
  });
});
