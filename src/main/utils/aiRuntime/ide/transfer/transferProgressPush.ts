/**
 * 文件导入进度推送（主进程 → 渲染层）。
 *
 * 大文件分片复制期间按百分比节流广播，渲染层据此展示导入进度；
 * 属长响应推送场景，按约定走 Electron IPC。
 */

import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';

/** 推送通道名（渲染层 subscribeWorkspaceTransferProgress 消费） */
export const WORKSPACE_TRANSFER_PROGRESS_CHANNEL = 'yuna-shell:workspaceTransferProgress';

/** 推送载荷 */
export interface WorkspaceTransferProgressPayload {
  /** 本次传输 id */
  id: string;
  /** 文件名 */
  name: string;
  /** 已确认字节 */
  copiedBytes: number;
  /** 总字节 */
  totalBytes: number;
  /** 百分比（0~100） */
  percent: number;
  /** 阶段：复制 / 校验 / 完成 */
  phase: 'copy' | 'verify' | 'done';
}

/** 广播进度到全部 IDE 窗口（单窗口失败不影响其余） */
export function pushWorkspaceTransferProgress(payload: WorkspaceTransferProgressPayload): void {
  broadcastToYunaWindows(WORKSPACE_TRANSFER_PROGRESS_CHANNEL, payload);
}
