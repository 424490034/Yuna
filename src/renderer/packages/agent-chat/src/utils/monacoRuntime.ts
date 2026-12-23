/**
 * Monaco 运行时延迟访问器：壳体模块在 Monaco 尚未加载时也能安全读取 markers/订阅。
 * 真实运行时由 monacoSetup 求值后登记；未加载时返回空数据与空订阅。
 */

import type * as Monaco from 'monaco-editor';
import type { RawProblemMarker } from './problemsCore';

/** 已加载的 Monaco 命名空间（未加载为 null） */
let runtime: typeof Monaco | null = null;

/** 运行时登记监听（用于 markers hook 在 Monaco 后加载时重新订阅） */
const runtimeListeners = new Set<() => void>();

/** 登记 Monaco 运行时（monacoSetup 求值后调用） */
export function setMonacoRuntime(next: typeof Monaco): void {
  runtime = next;
  for (const listener of runtimeListeners) {
    listener();
  }
}

/** 读取 Monaco 运行时（未加载返回 null） */
export function getMonacoRuntime(): typeof Monaco | null {
  return runtime;
}

/** 订阅运行时加载事件（立即返回取消函数） */
export function subscribeMonacoRuntime(listener: () => void): () => void {
  runtimeListeners.add(listener);
  return () => {
    runtimeListeners.delete(listener);
  };
}

/** 读取全部模型 markers（未加载返回空数组） */
export function readMonacoMarkers(): RawProblemMarker[] {
  if (!runtime) {
    return [];
  }
  return runtime.editor.getModelMarkers({}) as unknown as RawProblemMarker[];
}

/** 订阅 markers 变化（未加载返回空订阅；加载后由调用方重新订阅） */
export function onDidChangeMonacoMarkers(listener: () => void): { dispose: () => void } {
  if (!runtime) {
    return { dispose: () => undefined };
  }
  const subscription = runtime.editor.onDidChangeMarkers(() => listener());
  return { dispose: () => subscription.dispose() };
}
