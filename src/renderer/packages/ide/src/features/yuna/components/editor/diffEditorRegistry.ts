/**
 * diffEditorRegistry：groupId → Monaco DiffEditor 实例注册表（模块级会话单例）。
 * 各组常驻 EditorPane 挂载 diff 视图时登记，标题栏上一处/下一处更改导航与
 * 可访问差异查看器（含全局键位）经此路由到目标组的 diff 实例。
 */

import type { editor as MonacoEditorNS } from 'monaco-editor';

/** 组 id → diff 编辑器实例 */
const registry = new Map<string, MonacoEditorNS.IStandaloneDiffEditor>();

/** 登记（覆盖同组旧实例） */
export function registerDiffEditorInstance(groupId: string, editor: MonacoEditorNS.IStandaloneDiffEditor): void {
	registry.set(groupId, editor);
}

/** 注销（diff 关闭或面板卸载时调用；组未登记时静默） */
export function unregisterDiffEditorInstance(groupId: string): void {
	registry.delete(groupId);
}

/** 取目标组 diff 实例（未登记返回 null） */
export function getDiffEditorInstance(groupId: string): MonacoEditorNS.IStandaloneDiffEditor | null {
	return registry.get(groupId) ?? null;
}

/** 清空全部登记（测试与极端重置用） */
export function clearDiffEditorRegistry(): void {
	registry.clear();
}
