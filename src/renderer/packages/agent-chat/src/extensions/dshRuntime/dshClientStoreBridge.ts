/**
 * dshClientStoreBridge — 官方 `@deepseek-ai/dsh-client-store` 的宿主等价实现（渲染层）。
 *
 * 官方包是 React-free 快照 store 引擎（zustand vanilla + immer + subscribeWithSelector +
 * rafFlush 中间件 + 可选持久化 + 开发期冻结），并在引擎之上提供声明式壳：
 * defineStore 把 init/persist/actions 字面量烘焙为 StoreHandle（槽位终端 store seat 的
 * 注册货币）。dsh 生态 client bundle 经模块图 require 它，宿主模块壳无法解析官方包
 * （不在渲染层依赖树），此处按官方契约提供等价实现：同样的导出面、同样的方法语义。
 *
 * 导出契约：
 *   - createSnapshotStore<T>(init, opts?) → SnapshotStore<T>
 *     { getSnapshot / subscribe / update(immer draft) / set(wholesale) }
 *   - notifySubscribers(listeners, label, ...args)：拷贝派发，单订阅者异常不阻断其余
 *   - shallowEqual(a, b)：选择器切片浅比较（Map/Set 按内容，数组按位置）
 *   - defineStore(spec)：StoreSpec → EngineStoreHandle（create 产出 EngineStoreInstance）
 */
import { freeze, produce } from 'immer';
import { Storage } from '../../vendor/renderer/packages/ide/src/utils/storage';

/** 最小可观察快照源（官方 ObservableSnapshot 契约） */
export interface ObservableSnapshot<T> {
  /** 读取当前快照引用 */
  getSnapshot(): T;
  /** 订阅快照失效；返回退订函数 */
  subscribe(fn: () => void): () => void;
}

/** 官方 SnapshotStore 引擎面（bare data face；React hook 由 ui-renderer 合成） */
export interface SnapshotStore<T> extends ObservableSnapshot<T> {
  /** 经 immer draft 变更状态 */
  update(mutator: (draft: T) => void): void;
  /** 整体替换状态 */
  set(next: T): void;
}

/** 官方 createSnapshotStore 配置（flush 模式与可选持久化） */
export interface SnapshotStoreOptions {
  /** 通知 flush 模式（raf 帧合并 / sync 同帧回显） */
  flush?: 'raf' | 'sync';
  /** 持久化键（opt-in；写入 localStorage） */
  persist?: { name: string };
}

/** 动作声明表：纯 immer draft 变换，是 store 的完整写入面 */
export type ActionsDecl<T> = Record<string, (draft: T, ...params: never[]) => void>;

/** 去除 draft 参数的回调形态（组件与 inject 工厂消费面上参数已绑定） */
export type BakedActions<T, A extends ActionsDecl<T>> = {
  [K in keyof A]: A[K] extends (draft: T, ...params: infer P) => void ? (...params: P) => void : never;
};

/** store 声明：初始状态工厂、可选持久化键与动作写入面 */
export interface StoreSpec<T, A extends ActionsDecl<T>> {
  /** 初始状态工厂（每个实例得到独立状态） */
  init: () => T;
  /** 持久化键（框架按作用域后缀） */
  persist?: string;
  /** 动作写入面 */
  actions: A;
}

/** 活动引擎实例：裸快照源 + 已绑定写入面 */
export interface StoreInstance<T, A extends ActionsDecl<T>> {
  /** 已绑定动作表 */
  readonly actions: BakedActions<T, A>;
  /** 读取当前快照 */
  getSnapshot(): T;
  /** 订阅状态变更；返回退订函数 */
  subscribe(fn: () => void): () => void;
  /** 显式清除本实例的持久化值 */
  clearPersisted(): void;
}

/** 引擎实例：契约实例面 + 底层引擎 store（框架/测试面） */
export interface EngineStoreInstance<T, A extends ActionsDecl<T>> extends StoreInstance<T, A> {
  /** 底层快照 store */
  readonly store: SnapshotStore<T>;
}

/** store 句柄：spec + 实例工厂 + 共享身份 */
export interface StoreHandle<T, A extends ActionsDecl<T>> {
  /** 声明面 */
  readonly spec: StoreSpec<T, A>;
  /** 创建活动实例（作用域键用于持久化后缀） */
  create(scopeKey?: string): StoreInstance<T, A>;
}

/** 引擎句柄：create 收窄为引擎实例 */
export interface EngineStoreHandle<T, A extends ActionsDecl<T>> extends StoreHandle<T, A> {
  /** 创建活动引擎实例 */
  create(scopeKey?: string): EngineStoreInstance<T, A>;
}

/** 浅相等（选择器切片语义）：对象按自有可枚举键、Map/Set 按内容、数组按位置 */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  const tag = Object.prototype.toString.call(a);
  if (tag === Object.prototype.toString.call(b)) {
    if (tag === '[object Map]') {
      return mapsEqual(a as ReadonlyMap<unknown, unknown>, b as ReadonlyMap<unknown, unknown>);
    }
    if (tag === '[object Set]') {
      return setsEqual(a as ReadonlySet<unknown>, b as ReadonlySet<unknown>);
    }
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) {
    return false;
  }
  return keys.every(
    (key) => Object.hasOwn(b, key) && Object.is(Reflect.get(a, key), Reflect.get(b, key)),
  );
}

/**
 * Map 内容浅比较
 *
 * @param a 左值
 * @param b 右值
 * @returns 是否同键同值
 */
function mapsEqual(a: ReadonlyMap<unknown, unknown>, b: ReadonlyMap<unknown, unknown>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const [key, value] of a) {
    if (!b.has(key) || !Object.is(value, b.get(key))) {
      return false;
    }
  }
  return true;
}

/**
 * Set 内容浅比较
 *
 * @param a 左值
 * @param b 右值
 * @returns 是否同成员
 */
function setsEqual(a: ReadonlySet<unknown>, b: ReadonlySet<unknown>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const value of a) {
    if (!b.has(value)) {
      return false;
    }
  }
  return true;
}

/** 通知观察者集合（拷贝派发；单回调异常不阻断其余——官方 notifySubscribers 契约） */
export function notifySubscribers<Args extends readonly unknown[]>(
  listeners: Iterable<(...args: Args) => void>,
  label: string,
  ...args: Args
): void {
  for (const listener of [...listeners]) {
    try {
      listener(...args);
    } catch (error) {
      console.error(`${label} subscriber failed:`, error);
    }
  }
}

/**
 * 帧级批量通知：一帧内的多次变更合并为一次派发
 *
 * @param notify 合并后的通知回调
 * @returns 触发一次变更的调度函数
 */
function rafBatch(notify: () => void): () => void {
  const schedule: (fn: () => void) => void =
    typeof requestAnimationFrame === 'function'
      ? (fn) => {
        requestAnimationFrame(() => {
          fn();
        });
      }
      : (fn) => {
        queueMicrotask(fn);
      };
  let scheduled = false;
  return () => {
    if (scheduled) {
      return;
    }
    scheduled = true;
    schedule(() => {
      scheduled = false;
      notify();
    });
  };
}

/**
 * 开发期深度冻结整体替换的状态（生产环境不冻结）
 *
 * @param value 待冻结状态
 * @returns 冻结后的状态
 */
function devFreeze<T>(value: T): T {
  if (process.env.NODE_ENV === 'production') {
    return value;
  }
  return freeze(value, true);
}

/**
 * 挂载 localStorage 持久化（无 localStorage 或读写失败时仅禁用持久化）
 *
 * @param store 目标 store
 * @param name 持久化键
 */
function attachPersistence<T>(store: SnapshotStore<T>, name: string): void {
  try {
    const raw = Storage.get<unknown>(name);
    if (typeof raw === 'string' && raw.length > 0) {
      store.set(devFreeze(JSON.parse(raw) as T));
    }
  } catch (error) {
    console.error(`snapshot store '${name}' rehydration failed:`, error);
  }
  store.subscribe(() => {
    try {
      Storage.set(name, JSON.stringify(store.getSnapshot()));
    } catch (error) {
      console.error(`snapshot store '${name}' persistence failed:`, error);
    }
  });
}

/**
 * 创建快照 store（官方 createSnapshotStore 契约）
 *
 * @param init 初始状态
 * @param opts flush 模式与可选持久化
 * @returns store 引擎面
 */
export function createSnapshotStore<T>(init: T, opts?: SnapshotStoreOptions): SnapshotStore<T> {
  let state: T = init;
  const store: SnapshotStore<T> = {
    getSnapshot: () => state,
    subscribe: (fn: () => void): (() => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    update(mutator: (draft: T) => void): void {
      const next = produce(state, mutator);
      if (next !== state) {
        state = next;
        notify();
      }
    },
    set(next: T): void {
      const frozen = devFreeze(next);
      if (frozen !== state) {
        state = frozen;
        notify();
      }
    },
  };
  /** 订阅者集合 */
  const listeners = new Set<() => void>();
  const syncNotify = (): void => {
    notifySubscribers(listeners, '[client-store]');
  };
  const batchNotify = opts?.flush === 'raf' ? rafBatch(syncNotify) : syncNotify;
  const notify = (): void => {
    if (opts?.flush === 'raf') {
      batchNotify();
      return;
    }
    syncNotify();
  };
  if (opts?.persist) {
    attachPersistence(store, opts.persist.name);
  }
  return store;
}

/**
 * 声明 store：初始状态、可选持久化与完整写入面烘焙为句柄
 *
 * @param decl store 声明
 * @returns 引擎句柄
 */
export function defineStore<T, A extends ActionsDecl<T>>(
  decl: StoreSpec<T, A> & { actions: A & ActionsDecl<T> },
): EngineStoreHandle<T, A> {
  return {
    spec: decl,
    create(scopeKey?: string): EngineStoreInstance<T, A> {
      const persistKey =
        decl.persist === undefined
          ? undefined
          : scopeKey === undefined
            ? decl.persist
            : `${decl.persist}.${scopeKey}`;
      const store = createSnapshotStore<T>(
        decl.init(),
        persistKey !== undefined ? { persist: { name: persistKey } } : undefined,
      );
      const actions: Record<string, (...params: never[]) => void> = {};
      for (const key of Object.keys(decl.actions)) {
        const mutate = decl.actions[key] as (draft: T, ...params: never[]) => void;
        actions[key] = (...params: never[]) => {
          store.update((draft) => {
            mutate(draft, ...params);
          });
        };
      }
      return {
        actions: actions as BakedActions<T, A>,
        getSnapshot: () => store.getSnapshot(),
        subscribe: (fn) => store.subscribe(fn),
        store,
        clearPersisted: (): void => {
          if (persistKey === undefined) {
            return;
          }
          try {
            Storage.remove(persistKey);
          } catch {
            // info 存储不可用（隐私模式/配额）只跳过清理，不阻断释放
          }
        },
      };
    },
  };
}
