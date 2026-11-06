/**
 * Monaco 活动模型注册表：以 EditorPane 的 path 字符串为键登记活动模型。
 * 壳体在 Monaco 尚未加载时不直接 import monaco，也能按 tab 查询/释放共享模型。
 */

import type { editor as MonacoEditorNS } from 'monaco-editor';

/** path 字符串 → 活动模型 */
const models = new Map<string, MonacoEditorNS.ITextModel>();

/** 登记某路径对应的活动模型（挂载/模型切换时覆盖） */
export function registerMonacoLiveModel(path: string, model: MonacoEditorNS.ITextModel | null): void {
  if (!path) {
    return;
  }
  if (model) {
    models.set(path, model);
  } else {
    models.delete(path);
  }
}

/** 按路径取活动模型（未登记返回 null） */
export function getMonacoLiveModel(path: string): MonacoEditorNS.ITextModel | null {
  return models.get(path) ?? null;
}

/** 释放并移除某路径的活动模型 */
export function disposeMonacoLiveModel(path: string): void {
  const model = models.get(path);
  if (!model) {
    return;
  }
  models.delete(path);
  model.dispose();
}

/** 清空注册表（工作区切换等场景） */
export function clearMonacoLiveModels(): void {
  models.clear();
}
