/**
 * Monaco 编辑器实例注册表：按编辑器组登记 IStandaloneCodeEditor 实例。
 *
 * 用途：扩展宿主桥（编辑器实例可见性）与活动编辑器投影的实例源。
 * IDE 各组编辑器面板常驻挂载，登记时机为面板 Monaco 挂载回调、
 * 注销时机为面板卸载 effect；路径更新由面板的文档切换链路驱动。
 */

import type { editor as MonacoEditorNS } from 'monaco-editor';

/** 普通编辑器实例登记条目 */
export interface MonacoEditorRegistryEntry {
  /** 所属编辑器组 id */
  groupId: string;
  /** 当前展示的 monacoDocumentPath（file:// 绝对路径串）；diff 态为 modified 侧；非文本文档为 null */
  path: string | null;
  /** Monaco 编辑器实例 */
  editor: MonacoEditorNS.IStandaloneCodeEditor;
}

/** 组 id → 登记条目（模块级注册表，会话生命周期） */
const entries = new Map<string, MonacoEditorRegistryEntry>();

/** 登记/更新（编辑器面板 Monaco 挂载时调用；同组重复登记覆盖旧实例） */
export function registerMonacoEditor(entry: MonacoEditorRegistryEntry): void {
  entries.set(entry.groupId, entry);
}

/** 注销（编辑器面板卸载时调用；未登记时幂等） */
export function unregisterMonacoEditor(groupId: string): void {
  entries.delete(groupId);
}

/** 更新实例当前展示的文档路径（文档切换时调用；未登记时忽略） */
export function updateMonacoEditorPath(groupId: string, path: string | null): void {
  const entry = entries.get(groupId);
  if (!entry) {
    return;
  }
  entries.set(groupId, { ...entry, path });
}

/** 按组查询实例（未登记返回 null） */
export function getMonacoEditor(groupId: string): MonacoEditorNS.IStandaloneCodeEditor | null {
  return entries.get(groupId)?.editor ?? null;
}

/** 全量快照（含路径），供活动编辑器投影与宿主桥消费 */
export function getMonacoEditorSnapshot(): MonacoEditorRegistryEntry[] {
  return [...entries.values()];
}
