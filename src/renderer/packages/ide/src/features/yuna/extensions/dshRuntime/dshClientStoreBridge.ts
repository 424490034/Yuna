/**
 * dshClientStoreBridge — 官方 `@deepseek-ai/dsh-client-store` 的宿主等价实现（渲染层）。
 *
 * 官方包是 React-free 快照 store 引擎（zustand vanilla + immer + subscribeWithSelector），
 * dsh 生态 client bundle 经模块图 require 它（如发现页 DiscoverController 的 state store）。
 * 宿主模块壳无法解析官方包（不在渲染层依赖树），此处按官方契约（contract.d.ts /
 * index.d.ts）提供等价实现：同样的导出面、同样的方法语义。
 *
 * 契约对齐（官方 types/index.d.ts）：
 *   - createSnapshotStore<T>(init, opts?) → SnapshotStore<T>
 *     { getSnapshot / subscribe / update(immer draft) / set(wholesale) }
 *   - notifySubscribers(listeners, label, ...args)：拷贝派发，单订阅者异常不阻断其余
 *   - shallow：选择器切片浅比较（zustand/shallow 语义）
 *
 * flush 语义：官方 raf 模式把一帧内的更新合并为一次通知；宿主等价实现同步通知
 * （React useSyncExternalStore 自身批量渲染，帧级合并由消费方承担）——persist 选项
 * 在发现页等消费面未启用，缺省不做（官方同为 opt-in）。
 */
import { produce } from 'immer';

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

/** 官方 createSnapshotStore 配置（flush/persist；宿主等价实现按同步 flush 处理） */
export interface SnapshotStoreOptions {
  /** 通知 flush 模式（raf/sync；等价实现恒同步） */
  flush?: 'raf' | 'sync';
  /** 持久化键（opt-in；等价实现缺省不持久化） */
  persist?: { name: string };
}

/** 浅相等（zustand/shallow 语义：一层字段值比较，数组逐位） */
export function shallow<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    if (!Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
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
  void label;
  for (const listener of [...listeners]) {
    try {
      listener(...args);
    } catch {
      // info 官方契约：单回调异常不阻断其余派发
    }
  }
}

/**
 * 创建快照 store（官方 createSnapshotStore 契约）
 *
 * @param init 初始状态
 * @param opts flush/persist 选项（等价实现按同步 flush、不持久化）
 * @returns store 引擎面
 */
export function createSnapshotStore<T>(init: T, opts?: SnapshotStoreOptions): SnapshotStore<T> {
  void opts;
  let state: T = init;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    notifySubscribers(listeners, 'dsh-client-store');
  };
  return {
    getSnapshot: () => state,
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    update(mutator: (draft: T) => void): void {
      // info immer draft 变更：内容不变（produce 返回原引用）时不通知（官方同语义）
      const next = produce(state, mutator);
      if (next !== state) {
        state = next;
        notify();
      }
    },
    set(next: T): void {
      if (next !== state) {
        state = next;
        notify();
      }
    },
  };
}
