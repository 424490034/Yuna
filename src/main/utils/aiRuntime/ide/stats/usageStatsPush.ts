/**
 * usageStatsPush — 用量统计变更的主进程推送。
 *
 * 用量数据写入后请求版本递增，节流窗口内的多次写入合并为一次递增；
 * 版本变化经 IPC 广播给全部 IDE 窗口，渲染层据此重取用量数据。
 * 属长响应推送场景，按约定走 Electron IPC。
 */

import { BrowserWindow } from 'electron';
import { LiveVersionThrottle } from './liveVersionThrottle';

/** IPC 推送通道名（渲染层 subscribeUsageStatsChanged 消费；mock 侧同值） */
export const USAGE_STATS_CHANGED_CHANNEL = 'yuna-shell:usageStatsChanged';

/** 推送载荷：单调递增的用量版本号 */
export interface UsageStatsChangedPayload {
  /** 用量数据版本 */
  version: number;
}

/** 目标窗口存活判定（对已销毁窗口发送会抛错） */
function isSendable(window: BrowserWindow): boolean {
  return Boolean(window && !window.isDestroyed() && !window.webContents.isDestroyed());
}

/** 用量版本节流器（单例） */
const usageVersionThrottle = new LiveVersionThrottle();

/** 广播是否已挂接（幂等） */
let attached = false;

/** 把当前版本广播给全部存活窗口（单窗口失败不影响其余） */
function broadcastUsageVersion(version: number): void {
  const payload: UsageStatsChangedPayload = { version };
  for (const window of BrowserWindow.getAllWindows()) {
    if (!isSendable(window)) continue;
    try {
      window.webContents.send(USAGE_STATS_CHANGED_CHANNEL, payload);
    } catch {
      // info 单窗口发送失败（如正在关闭）忽略，不影响其余窗口
    }
  }
}

/** 确保广播已挂接（幂等） */
function ensureAttached(): void {
  if (attached) return;
  attached = true;
  usageVersionThrottle.subscribe(broadcastUsageVersion);
}

/** 读取当前用量数据版本（统计缓存键使用） */
export function readUsageStatsVersion(): number {
  return usageVersionThrottle.version();
}

/**
 * 请求用量版本递增（写入侧调用）。
 * 节流窗口内多次请求合并为一次广播。
 */
export function notifyUsageStatsChanged(): void {
  ensureAttached();
  usageVersionThrottle.request();
}

/** 释放用量版本节流器（退出前清理挂起定时器与订阅者，防退出后残留回调） */
export function disposeUsageStatsPush(): void {
  usageVersionThrottle.dispose();
}
