/**
 * 知识库索引任务进度广播：把 JobManager 的进度变化推送到全部窗口。
 * 渲染层订阅后按知识库/知识项过滤并合帧刷新，替代 1.5s/2s 定时轮询。
 */

import { BrowserWindow } from 'electron';
import { IpcMainKey } from '../../../../consts';
import { jobManager, type JobProgress } from './JobManager';

/** 广播是否已挂接（幂等） */
let attached = false;
/** 取消订阅句柄（销毁时清理） */
let unsubscribe: (() => void) | null = null;

/** 窗口是否仍可接收消息（已销毁窗口发送会抛错） */
function isSendable(window: BrowserWindow): boolean {
	return Boolean(window && !window.isDestroyed() && !window.webContents.isDestroyed());
}

/** 把一次进度变化广播到全部存活窗口（单窗口失败不影响其余） */
function broadcastProgress(progress: JobProgress): void {
	for (const window of BrowserWindow.getAllWindows()) {
		if (!isSendable(window)) {
			continue;
		}
		try {
			window.webContents.send(IpcMainKey.KnowledgeProgressChanged, progress);
		} catch {
			// info 单窗口发送失败（如正在关闭）忽略
		}
	}
}

/** 挂接 JobManager 进度事件到窗口广播（重复调用幂等） */
export function initKnowledgeProgressBroadcast(): void {
	if (attached) {
		return;
	}
	attached = true;
	unsubscribe = jobManager.onProgress(broadcastProgress);
}

/** 解除挂接（退出前清理，防退出后残留监听） */
export function disposeKnowledgeProgressBroadcast(): void {
	if (unsubscribe) {
		unsubscribe();
		unsubscribe = null;
	}
	attached = false;
}
