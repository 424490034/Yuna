import { useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';

/** 当前焦点编辑器缓冲文本（外部 store，模型仍是真相源，此处仅作读取缓存） */
let value = '';

/** 订阅者集合 */
const listeners = new Set<() => void>();

/** 读取当前缓冲文本 */
function getValue(): string {
  return value;
}

/** 写入缓冲文本并通知订阅者（支持函数式更新；文本未变化时跳过） */
function setValue(next: SetStateAction<string>): void {
  const resolved = typeof next === 'function' ? next(value) : next;
  if (resolved === value) {
    return;
  }
  value = resolved;
  for (const listener of listeners) {
    listener();
  }
}

/** 订阅缓冲文本变化 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 清空缓冲文本（工作区重置/关闭全部文件） */
function resetValue(): void {
  setValue('');
}

/** 缓冲文本读写入口：根组件改用 getter 读取，打字不再触发整树重渲染 */
export const editorValueStore = {
  get: getValue,
  set: setValue as Dispatch<SetStateAction<string>>,
  reset: resetValue,
  subscribe,
};

/** 组件侧订阅缓冲文本（仅在确实需要随文本渲染的局部组件中使用） */
export function useEditorValue(): string {
  return useSyncExternalStore(subscribe, getValue, getValue);
}
