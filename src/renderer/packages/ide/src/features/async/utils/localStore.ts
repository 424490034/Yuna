/** Async 迁移 — 本地存储包装（统一走 store 包，禁止直接使用 localStorage 全局） */
import store from 'store';

/** 本地存储读取（未写入时返回 undefined；提供默认值时返回默认值或已存值） */
export function readLocal<T = string>(key: string, defaultValue?: T): T | undefined {
  return store.get(key, defaultValue) as T | undefined;
}

/** 本地存储写入 */
export function writeLocal<T>(key: string, value: T): void {
  store.set(key, value);
}

/** 本地存储删除 */
export function removeLocal(key: string): void {
  store.remove(key);
}
