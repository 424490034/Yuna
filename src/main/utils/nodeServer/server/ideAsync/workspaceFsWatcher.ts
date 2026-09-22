/**
 * workspaceFsWatcher — 工作区文件系统监听管理（按根 watch 递归 + 防抖广播）。
 *
 * 渲染层通过 `fs:watchSync` 通道同步当前工作区 folder 集合；
 * 本模块维护监听集合（新增 watch / 失效 close），文件事件按 rootKey
 * 防抖聚合后经 broadcastToYunaWindows 推送 `yuna-shell:workspaceFsChanged`，
 * 渲染层订阅后刷新资源管理器树（与 VS Code watcher → explorer refetch 语义一致）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import { IGNORED_DIR_NAMES } from './workspaceGuardCore';

/** 监听同步条目（渲染层 fs:watchSync 传入的 folder 摘要） */
export type WatchSyncEntry = {
  rootKey: string;
  absPath: string;
  exists?: boolean;
};

/** 单根监听上下文（watcher 实例 + 防抖定时器） */
type RootWatchContext = {
  watcher: fs.FSWatcher;
  rootKey: string;
  debounceTimer: NodeJS.Timeout | null;
};

/** 事件防抖窗口（聚合连发事件；与 VS Code explorer 500ms 去抖节奏一致取略低值） */
const DEBOUNCE_MS = 400;

/** 按根绝对路径索引的监听集合 */
const watchersByAbs = new Map<string, RootWatchContext>();

/** 事件路径是否命中忽略目录（filename 任一段命中即忽略，防 node_modules 高频事件风暴） */
function isIgnoredEventPath(filename: string | null): boolean {
  if (!filename) {
    return false;
  }
  return filename
    .replace(/\\/g, '/')
    .split('/')
    .some((seg) => IGNORED_DIR_NAMES.has(seg));
}

/** 推送单根变更（已按 rootKey 防抖聚合） */
function broadcastChanged(ctx: RootWatchContext): void {
  broadcastToYunaWindows('yuna-shell:workspaceFsChanged', { rootKey: ctx.rootKey });
}

/** 关闭并移除单根监听 */
function closeWatcher(abs: string): void {
  const ctx = watchersByAbs.get(abs);
  if (!ctx) {
    return;
  }
  watchersByAbs.delete(abs);
  if (ctx.debounceTimer) {
    clearTimeout(ctx.debounceTimer);
  }
  try {
    ctx.watcher.close();
  } catch {
    // info 已关闭/失效的 watcher close 异常静默（目录被删等竞态）
  }
}

/** 为单根建立监听（事件 → 忽略过滤 → 防抖 → 广播） */
function openWatcher(entry: WatchSyncEntry): void {
  const abs = path.normalize(entry.absPath);
  if (watchersByAbs.has(abs)) {
    return;
  }
  let ctx: RootWatchContext;
  try {
    const watcher = fs.watch(abs, { recursive: true }, (_event, filename) => {
      if (isIgnoredEventPath(filename)) {
        return;
      }
      if (ctx.debounceTimer) {
        clearTimeout(ctx.debounceTimer);
      }
      ctx.debounceTimer = setTimeout(() => {
        ctx.debounceTimer = null;
        broadcastChanged(ctx);
      }, DEBOUNCE_MS);
    });
    ctx = { watcher, rootKey: entry.rootKey, debounceTimer: null };
  } catch {
    // info 目录不可达（权限/被删）时放弃本轮监听，等待下次 watchSync 重建
    return;
  }
  // info watcher 错误（目录被删等）：关闭并移除，等待下次 watchSync 重建
  ctx.watcher.on('error', () => closeWatcher(abs));
  watchersByAbs.set(abs, ctx);
}

/**
 * 同步后的监听集合与当前 folder 摘要：
 * 新增根建立监听；absPath 消失（切工作区/移除参考项目/失联）的根关闭监听
 */
export function syncWorkspaceWatchers(entries: readonly WatchSyncEntry[]): void {
  const wanted = new Map<string, WatchSyncEntry>();
  for (const entry of entries) {
    if (entry.exists === false || !entry.absPath) {
      continue;
    }
    wanted.set(path.normalize(entry.absPath), entry);
  }
  for (const abs of [...watchersByAbs.keys()]) {
    if (!wanted.has(abs)) {
      closeWatcher(abs);
    }
  }
  for (const [abs, entry] of wanted) {
    if (!watchersByAbs.has(abs)) {
      openWatcher(entry);
    }
  }
}

/** 清空全部监听（测试与工作区完全卸载场景使用） */
export function closeAllWorkspaceWatchers(): void {
  for (const abs of [...watchersByAbs.keys()]) {
    closeWatcher(abs);
  }
}
