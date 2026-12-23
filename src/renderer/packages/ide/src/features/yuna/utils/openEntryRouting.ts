import type { ShellLayoutMode } from '../../../../../agent-chat/src/components/shell/shellLayoutStorage';

/**
 * 打开入口是否按 editor 语义分流：
 * editor 布局 → 打开文件夹/最近文件夹新开独立 editor 窗口；agent 布局 → 当前窗口切换工作区并选中。
 */
export function isEditorOpenEntryLayout(layoutMode: ShellLayoutMode): boolean {
	return layoutMode === 'editor';
}
