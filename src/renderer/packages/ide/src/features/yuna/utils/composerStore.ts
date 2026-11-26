import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { ComposerSegment } from './composerSegments';

/** 输入片段槽位：主输入框 / 内联重发编辑框 */
export type ComposerSlot = 'main' | 'inline';

/** 宿主作用域：IDE 用默认作用域，嵌入宿主各自独立，避免多面板同时挂载时串草稿 */
export type ComposerScope = string;

/** IDE 窗口默认作用域 */
export const DEFAULT_COMPOSER_SCOPE: ComposerScope = 'ide';

/** 单作用域两槽快照（同一对象内各槽引用独立，仅对应槽写入时替换） */
type ComposerState = {
  main: ComposerSegment[];
  inline: ComposerSegment[];
};

/** 各作用域当前片段快照 */
const states = new Map<ComposerScope, ComposerState>();

/** 各作用域、各槽订阅者集合 */
const listeners = new Map<ComposerScope, Record<ComposerSlot, Set<() => void>>>();

/** 各作用域稳定动作集缓存（引用稳定，可直接作为 setState 使用） */
const scopedActions = new Map<ComposerScope, ComposerScopedActions>();

/** 读取作用域状态（缺省创建空态） */
function stateOf(scope: ComposerScope): ComposerState {
  let state = states.get(scope);
  if (!state) {
    state = { main: [], inline: [] };
    states.set(scope, state);
  }
  return state;
}

/** 读取作用域订阅表（缺省创建） */
function listenersOf(scope: ComposerScope): Record<ComposerSlot, Set<() => void>> {
  let bucket = listeners.get(scope);
  if (!bucket) {
    bucket = { main: new Set(), inline: new Set() };
    listeners.set(scope, bucket);
  }
  return bucket;
}

/** 通知指定作用域指定槽的订阅者 */
function emit(scope: ComposerScope, slot: ComposerSlot): void {
  for (const listener of listenersOf(scope)[slot]) {
    listener();
  }
}

/** 写入指定作用域指定槽片段（支持函数式更新，语义等价 setState） */
function write(scope: ComposerScope, slot: ComposerSlot, value: SetStateAction<ComposerSegment[]>): void {
  const prev = stateOf(scope)[slot];
  const next = typeof value === 'function' ? value(prev) : value;
  if (next === prev) {
    return;
  }
  states.set(scope, { ...stateOf(scope), [slot]: next });
  emit(scope, slot);
}

/** 订阅指定作用域指定槽片段变化 */
function subscribe(scope: ComposerScope, slot: ComposerSlot, listener: () => void): () => void {
  listenersOf(scope)[slot].add(listener);
  return () => {
    listenersOf(scope)[slot].delete(listener);
  };
}

/** 清空指定作用域两槽片段（工作区切换/宿主卸载） */
function resetAll(scope: ComposerScope): void {
  const state = stateOf(scope);
  if (state.main.length === 0 && state.inline.length === 0) {
    return;
  }
  states.set(scope, { main: [], inline: [] });
  emit(scope, 'main');
  emit(scope, 'inline');
}

/** 单作用域动作集 */
export type ComposerScopedActions = {
  /** 读取主输入框片段 */
  getMain: () => ComposerSegment[];
  /** 读取内联重发片段 */
  getInline: () => ComposerSegment[];
  /** 写入主输入框片段（引用稳定） */
  setMain: Dispatch<SetStateAction<ComposerSegment[]>>;
  /** 写入内联重发片段（引用稳定） */
  setInline: Dispatch<SetStateAction<ComposerSegment[]>>;
  /** 订阅主输入框片段 */
  subscribeMain: (listener: () => void) => () => void;
  /** 订阅内联重发片段 */
  subscribeInline: (listener: () => void) => () => void;
  /** 清空两槽 */
  resetAll: () => void;
};

/** 取得某作用域的稳定动作集（同作用域多次调用返回同一对象） */
function actionsFor(scope: ComposerScope): ComposerScopedActions {
  const cached = scopedActions.get(scope);
  if (cached) {
    return cached;
  }
  const actions: ComposerScopedActions = {
    getMain: () => stateOf(scope).main,
    getInline: () => stateOf(scope).inline,
    setMain: ((value: SetStateAction<ComposerSegment[]>) => {
      write(scope, 'main', value);
    }) as Dispatch<SetStateAction<ComposerSegment[]>>,
    setInline: ((value: SetStateAction<ComposerSegment[]>) => {
      write(scope, 'inline', value);
    }) as Dispatch<SetStateAction<ComposerSegment[]>>,
    subscribeMain: (listener: () => void) => subscribe(scope, 'main', listener),
    subscribeInline: (listener: () => void) => subscribe(scope, 'inline', listener),
    resetAll: () => resetAll(scope),
  };
  scopedActions.set(scope, actions);
  return actions;
}

/** 输入片段 store：按宿主作用域隔离，根组件只在事件回调中读取 */
export const composerSegmentsStore = {
  /** 取作用域动作集（IDE 缺省 'ide'） */
  forScope: (scope: ComposerScope = DEFAULT_COMPOSER_SCOPE): ComposerScopedActions => actionsFor(scope),
};

/** IDE 默认作用域的稳定动作集（兼容既有调用点） */
export const composerSegmentsActions: ComposerScopedActions = actionsFor(DEFAULT_COMPOSER_SCOPE);

/** 组件侧订阅输入片段：仅输入区及其派生展示随打字重渲染 */
export function useComposerSegments(
  slot: ComposerSlot,
  scope: ComposerScope = DEFAULT_COMPOSER_SCOPE
): ComposerSegment[] {
  const subscribeSlot = useCallback(
    (listener: () => void) => subscribe(scope, slot, listener),
    [scope, slot]
  );
  const getSnapshot = useCallback(() => stateOf(scope)[slot], [scope, slot]);
  return useSyncExternalStore(subscribeSlot, getSnapshot, getSnapshot);
}
