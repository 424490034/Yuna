/**
 * dshSlotBindings — 官方槽位注入面绑定（渲染层）。
 *
 * 官方语义（dsh-client-ui-renderer bindings）：
 *   - inject face 的 hooks 表里，值是可观察快照源 {getSnapshot, subscribe}，
 *     绑定为 use<Name>(selector, equality) 选择器 hook（useSyncExternalStoreWithSelector）
 *   - keyedHooks 表里，值是按 key 取可观察源的解析函数，绑定为 use<Name>(key[, member], selector, equality)
 *   - 原始 face 的其余键原样透传给组件
 *   - slot 级 inject 的 hooks 函数值是延迟工厂 (standard, hookContext) => hook，由 ContextualEntry 渲染期求值
 */
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/shim/with-selector';

/** 可观察快照源（与官方 HostObservable 同形） */
export interface DshHostObservable<T = unknown> {
  /** 读取当前快照引用 */
  getSnapshot: () => T;
  /** 订阅变更（返回退订函数） */
  subscribe: (listener: () => void) => () => void;
}

/** 选择器函数签名 */
export type DshSelector = (value: unknown) => unknown;

/** 相等比较函数签名 */
export type DshEquality = (a: unknown, b: unknown) => boolean;

/** 选择器 hook 签名（官方 SnapshotSelectorHook） */
export type DshSelectorHook = (selector?: DshSelector, equality?: DshEquality) => unknown;

/** 按键选择器 hook 签名（官方 KeyedSnapshotSelectorHook） */
export type DshKeyedSelectorHook = (
  keyOrSelector?: string | DshSelector,
  second?: string | DshSelector,
  equality?: DshEquality,
) => unknown;

/**
 * 官方标准 hook prop 名（'foo' → 'useFoo'；仅首字母大写，不做驼峰转换）
 *
 * @param name hook 源名
 * @returns 组件 props 上的 hook 名
 */
export function standardHookPropName(name: string): string {
  return `use${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * 判断值是否为可观察快照源
 *
 * @param value 候选值
 * @returns 是否可观察
 */
export function isDshObservable(value: unknown): value is DshHostObservable {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<DshHostObservable>;
  return typeof candidate.getSnapshot === 'function' && typeof candidate.subscribe === 'function';
}

/** 恒等选择器（缺省 selector） */
function identitySelector(value: unknown): unknown {
  return value;
}

/** 空快照源（官方 absentSource：缺失注入源时安全返回 undefined） */
const absentSource: DshHostObservable<undefined> = {
  getSnapshot: () => undefined,
  subscribe: () => () => undefined,
};

/** 可观察源 → 选择器 hook 缓存（同一源同一 hook 引用稳定） */
const observableHookCache = new WeakMap<object, DshSelectorHook>();

/**
 * 官方 bindSnapshotSelector：把可观察快照源绑定为稳定选择器 hook
 *
 * @param source 可观察快照源
 * @returns use<Name> 选择器 hook（引用按源缓存）
 */
function bindSnapshotSelector(source: DshHostObservable): DshSelectorHook {
  /** 稳定订阅闭包（透传源订阅，抛错降级为空退订） */
  const subscribe = (listener: () => void): (() => void) => {
    try {
      return source.subscribe(listener);
    } catch {
      return () => undefined;
    }
  };
  /** 稳定快照读取闭包（抛错降级 undefined） */
  const getSnapshot = (): unknown => {
    try {
      return source.getSnapshot();
    } catch {
      return undefined;
    }
  };
  return function useSelector(sel?: DshSelector, eq?: DshEquality): unknown {
    return useSyncExternalStoreWithSelector(
      subscribe,
      getSnapshot,
      undefined,
      sel ?? identitySelector,
      eq,
    );
  };
}

/**
 * 官方 observableHook：按源缓存绑定选择器 hook
 *
 * @param source 可观察快照源（缺失时回落空源）
 * @returns 选择器 hook
 */
export function observableHook(source: DshHostObservable | undefined | null): DshSelectorHook {
  const resolved = isDshObservable(source) ? source : absentSource;
  const key = resolved as object;
  const cached = observableHookCache.get(key);
  if (cached) {
    return cached;
  }
  const hook = bindSnapshotSelector(resolved);
  observableHookCache.set(key, hook);
  return hook;
}

/**
 * 兼容导出：创建可观察源选择器 hook（等价 observableHook）
 *
 * @param source 可观察快照源
 * @returns 选择器 hook
 */
export function createObservableSelectorHook(source: DshHostObservable): DshSelectorHook {
  return observableHook(source);
}

/** 缺省无源 hook（官方 useAbsentSnapshot） */
function useAbsentSnapshot(_selector?: DshSelector, _equality?: DshEquality): unknown {
  return observableHook(absentSource)(() => undefined);
}

/**
 * 官方 maybeObservableHook：源可为空，空源选择器恒返回 undefined
 *
 * @param source 可观察快照源（可为空）
 * @returns 选择器 hook
 */
export function maybeObservableHook(source: DshHostObservable | undefined | null): DshSelectorHook {
  if (source !== undefined && source !== null) {
    return observableHook(source);
  }
  return useAbsentSnapshot;
}

/** 按键 hook 调用参数归一（官方 keyedHookCall） */
interface KeyedHookCall {
  /** 解析键（可为空） */
  key: string | undefined;
  /** 次级成员键（官方双键源） */
  member: string | undefined;
  /** 值选择器 */
  selector: DshSelector | undefined;
  /** 相等比较 */
  equal: DshEquality | undefined;
}

/**
 * 官方 keyedHookCall：按参数形态解析 key/member/selector/equal
 *
 * @param defaultKey 缺省键
 * @param keyOrSelector 第一参（key 或 selector）
 * @param second 第二参（member / selector）
 * @param equal 第三参（相等比较）
 * @returns 归一后的调用参数
 */
function keyedHookCall(
  defaultKey: string | undefined,
  keyOrSelector?: string | DshSelector,
  second?: string | DshSelector,
  equal?: DshEquality,
): KeyedHookCall {
  if (typeof keyOrSelector !== 'string') {
    return { key: defaultKey, member: undefined, selector: keyOrSelector, equal: second as DshEquality | undefined };
  }
  if (typeof second === 'string') {
    return { key: keyOrSelector, member: second, selector: undefined, equal: undefined };
  }
  return { key: keyOrSelector, member: undefined, selector: second, equal };
}

/** 按键源解析函数（官方 KeyedHookSource） */
export type DshKeyedHookSource = (key: string, member?: string) => DshHostObservable | undefined;

/** 按键源 → hook 缓存（源 → (defaultKey → hook)） */
const keyedHookCache = new WeakMap<object, Map<string | symbol, DshKeyedSelectorHook>>();

/** 无缺省键哨兵 */
const NO_DEFAULT_KEY = Symbol('no default key');

/** 无源按键 hook（恒返回 undefined） */
const absentKeyedHook: DshKeyedSelectorHook = (keyOrSelector, second, equal) => {
  const call = keyedHookCall(undefined, keyOrSelector, second, equal);
  return observableHook(absentSource)(call.selector ?? identitySelector, call.equal);
};

/**
 * 官方 keyedObservableHook：把按键解析函数绑定为 use<Name>(key, selector, eq)
 *
 * @param source 按键源解析函数
 * @param defaultKey 缺省键
 * @returns 按键选择器 hook
 */
export function keyedObservableHook(
  source: DshKeyedHookSource | undefined | null,
  defaultKey?: string,
): DshKeyedSelectorHook {
  if (source === undefined || source === null) {
    return absentKeyedHook;
  }
  let hooks = keyedHookCache.get(source as object);
  if (!hooks) {
    hooks = new Map();
    keyedHookCache.set(source as object, hooks);
  }
  const cacheKey: string | symbol = defaultKey ?? NO_DEFAULT_KEY;
  let hook = hooks.get(cacheKey);
  if (!hook) {
    hook = (keyOrSelector, second, equal) => {
      const call = keyedHookCall(defaultKey, keyOrSelector, second, equal);
      let target: DshHostObservable | undefined;
      if (call.key !== undefined) {
        try {
          target = call.member === undefined ? source(call.key) : source(call.key, call.member);
        } catch {
          target = undefined;
        }
      }
      return observableHook(target ?? absentSource)(call.selector ?? identitySelector, call.equal);
    };
    hooks.set(cacheKey, hook);
  }
  return hook;
}

/**
 * 官方 bindInjectSources：把 inject face 的 hooks / keyedHooks 绑成组件 props
 *
 * 若两者均不存在则原样返回 face（官方缓存身份依赖此行为）。
 * hooks 项若为函数（旧兼容/延迟注入）按 (standard, hookContext) 即时求值。
 *
 * @param face inject 工厂返回值
 * @param standard 标准注入面（可选，函数源兼容求值第一参）
 * @param hookContext 钩子上下文（可选，函数源兼容求值第二参）
 * @returns 组件可直接消费的 props
 */
export function bindInjectSources(
  face: Record<string, unknown> | undefined | null,
  standard?: Record<string, unknown>,
  hookContext?: unknown,
): Record<string, unknown> {
  if (!face || typeof face !== 'object') {
    return {};
  }
  const sources = face.hooks as Record<string, unknown> | undefined;
  const keyedSources = face.keyedHooks as Record<string, unknown> | undefined;
  if (sources === undefined && keyedSources === undefined) {
    return face;
  }
  const { hooks: _hooks, keyedHooks: _keyedHooks, ...rest } = face;
  for (const [name, source] of Object.entries(sources ?? {})) {
    if (!name) {
      continue;
    }
    const hookName = standardHookPropName(name);
    if (typeof source === 'function') {
      try {
        rest[hookName] = (source as (std: unknown, ctx: unknown) => unknown)(standard ?? {}, hookContext);
      } catch {
        // info 延迟工厂失败不阻断其余注入面
      }
    } else {
      rest[hookName] = observableHook(source as DshHostObservable | undefined);
    }
  }
  for (const [name, source] of Object.entries(keyedSources ?? {})) {
    if (!name) {
      continue;
    }
    const hookName = standardHookPropName(name);
    rest[hookName] = keyedObservableHook(
      typeof source === 'function' ? (source as DshKeyedHookSource) : undefined,
    );
  }
  return rest;
}

/** slot 级 inject 绑定结果（官方 SlotInjected） */
export interface DshSlotInjected {
  /** 已绑定的非 hook props */
  props: Record<string, unknown>;
  /** 延迟 hook 工厂（render 期 ContextualEntry 求值） */
  slotHookFactories?: Record<string, (standard: Record<string, unknown>, hookContext: unknown) => unknown>;
}

/** slot 级 inject 绑定缓存（官方 slotInjectCache） */
const slotInjectCache = new WeakMap<object, DshSlotInjected>();

/** 空 slot 注入面（官方 EMPTY_SLOT_INJECT） */
const EMPTY_SLOT_INJECT: DshSlotInjected = { props: {} };

/**
 * 官方 cachedSlotInject：slot 级 inject face 绑定（函数 hook 值为延迟工厂）
 *
 * @param face slot 级 inject face
 * @returns 绑定结果（按 face 缓存）
 */
export function cachedSlotInject(face: Record<string, unknown> | undefined | null): DshSlotInjected {
  if (face === undefined || face === null) {
    return EMPTY_SLOT_INJECT;
  }
  const cached = slotInjectCache.get(face);
  if (cached) {
    return cached;
  }
  const definitions = face.hooks as Record<string, unknown> | undefined;
  if (definitions === undefined) {
    const bound: DshSlotInjected = { props: face };
    slotInjectCache.set(face, bound);
    return bound;
  }
  const { hooks: _hooks, ...rest } = face;
  const props: Record<string, unknown> = { ...rest };
  let factories: Record<string, (standard: Record<string, unknown>, hookContext: unknown) => unknown> | undefined;
  for (const [name, definition] of Object.entries(definitions)) {
    const hookName = standardHookPropName(name);
    if (typeof definition === 'function') {
      factories = factories ?? {};
      factories[name] = definition as (standard: Record<string, unknown>, hookContext: unknown) => unknown;
    } else {
      props[hookName] = observableHook(definition as DshHostObservable | undefined);
    }
  }
  const bound: DshSlotInjected = factories === undefined ? { props } : { props, slotHookFactories: factories };
  slotInjectCache.set(face, bound);
  return bound;
}

/**
 * 官方 bindSlotHookFactories：渲染期求值延迟 hook 工厂
 *
 * @param factories 延迟工厂表
 * @param standard 标准注入面
 * @param hookContext 钩子上下文
 * @returns 组件可直接消费的 use<Name> hooks
 */
export function bindSlotHookFactories(
  factories: Record<string, (standard: Record<string, unknown>, hookContext: unknown) => unknown>,
  standard: Record<string, unknown>,
  hookContext: unknown,
): Record<string, unknown> {
  const hooks: Record<string, unknown> = {};
  for (const [name, factory] of Object.entries(factories)) {
    hooks[standardHookPropName(name)] = factory(standard, hookContext);
  }
  return hooks;
}
