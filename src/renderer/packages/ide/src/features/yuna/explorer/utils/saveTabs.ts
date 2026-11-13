/**
 * saveTabs — 批量保存指定标签（「保存全部」链路）：
 * 逐 tab 写盘 → 登记保存版本号 → 刷新磁盘基线 → 清脏标与草稿；
 * 全部结束后刷新一次 git 状态。写盘失败保持该 tab 的脏态，不中断其余 tab 的保存。
 */

import type { EditorTab } from '../../components/editor/EditorTabBar';
import { setEditorDiskBaseline } from '../../utils/editorDiskBaseline';

/** 批量保存回调集（由挂载层注入；写盘通道与既有单 tab 保存一致） */
export type SaveTabsCallbacks = {
	/** tab 内容成功落盘后的登记回调（记录保存版本号，撤销回存点自动清脏） */
	onTabSaved?: (tabId: string) => void;
	/** 保存后刷新 git 状态（全部 tab 写完调用一次） */
	refreshGit?: () => void | Promise<unknown>;
};

/** 批量保存结果：成功/失败 tab 数（失败保持脏态等待重试） */
export type SaveTabsResult = { saved: number; failed: number };

/**
 * 批量保存传入标签（调用方先用 pickSavableTabs 过滤；本函数只负责写盘链）。
 * @param shell 主进程通道（缺省直接返回空结果）
 * @param tabs 待保存标签列表
 * @param resolveContent 内容真相源解析（优先共享模型缓冲，回退草稿/编辑器缓冲）
 * @param callbacks 保存版本登记与 git 刷新回调
 */
export async function saveTabs(
	shell: NonNullable<Window['yunaShell']> | undefined,
	tabs: readonly EditorTab[],
	resolveContent: (tab: EditorTab) => string,
	callbacks?: SaveTabsCallbacks
): Promise<SaveTabsResult> {
	/** 结果计数（无通道或无待保存项直接返回空结果） */
	let saved = 0;
	/** 写盘失败计数 */
	let failed = 0;
	if (!shell || tabs.length === 0) {
		return { saved, failed };
	}
	for (const tab of tabs) {
		// info 逐 tab 写盘：内容真相源由调用方解析（分组布局读共享模型缓冲）
		const r = (await shell.invoke('fs:writeFile', tab.filePath.trim(), resolveContent(tab), '', {
			rootKey: tab.rootKey,
		})) as {
			ok?: boolean;
			error?: string;
		};
		// info 写盘失败保持 dirty 状态并计数，不中断其余 tab 的保存
		if (r?.ok === false) {
			// eslint-disable-next-line no-console
			console.error('[ide] 批量保存写盘失败:', tab.filePath, r.error ?? 'unknown');
			failed += 1;
			continue;
		}
		callbacks?.onTabSaved?.(tab.id);
		// info 保存后的磁盘内容成为新的对账基线
		setEditorDiskBaseline(tab.id, resolveContent(tab));
		saved += 1;
	}
	if (saved > 0) {
		await callbacks?.refreshGit?.();
	}
	return { saved, failed };
}
