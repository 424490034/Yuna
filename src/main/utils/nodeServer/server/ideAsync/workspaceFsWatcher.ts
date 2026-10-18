/**
 * workspaceFsWatcher — 工作区文件系统监听管理（按根 watch 递归 + 防抖定向广播）。
 *
 * 渲染层通过 `fs:watchSync` 通道同步当前工作区 folder 集合（请求携带窗口身份）；
 * 本模块按根维护监听，并记录「业主窗口集合」——同一根被多窗口监听时取并集，
 * 任一业主存活即保留监听，业主窗口关闭或切换工作区才解除（避免后调用窗口误关他人监听）；
 * 文件事件按 rootKey 防抖聚合后经 broadcastToYunaWindows 定向推送给业主窗口的
 * `yuna-shell:workspaceFsChanged`，渲染层订阅后刷新资源管理器树
 * （与 VS Code watcher → explorer refetch 语义一致）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import { invalidateWorkspaceFileIndex } from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';
import { WATCHER_IGNORED_DIR_NAMES } from './workspaceGuardCore';

/** 监听同步条目（渲染层 fs:watchSync 传入的 folder 摘要） */
export type WatchSyncEntry = {
  rootKey: string;
  absPath: string;
  exists?: boolean;
};

/** 单根监听上下文（watcher 实例 + 防抖定时器 + 业主窗口集合） */
type RootWatchContext = {
  watcher: fs.FSWatcher;
  rootKey: string;
  debounceTimer: NodeJS.Timeout | null;
  /** 监听该根的窗口集合（空集表示无业主绑定，按全量广播的 legacy 语义） */
  owners: Set<string>;
};

/** 事件防抖窗口（聚合连发事件；与 VS Code explorer 500ms 去抖节奏一致取略低值） */
const DEBOUNCE_MS = 400;

/** 按根绝对路径索引的监听集合 */
const watchersByAbs = new Map<string, RootWatchContext>();

/** 事件路径是否命中忽略目录（filename 任一段命中即忽略，防依赖/工具目录高频事件风暴） */
function isIgnoredEventPath(filename: string | null): boolean {
  if (!filename) {
    return false;
  }
  return filename
    .replace(/\\/g, '/')
    .split('/')
    .some((seg) => WATCHER_IGNORED_DIR_NAMES.has(seg));
}

/** 推送单根变更（已按 rootKey 防抖聚合；有业主时仅定向发给挂了该根的窗口） */
function broadcastChanged(ctx: RootWatchContext): void {
  broadcastToYunaWindows(
    'yuna-shell:workspaceFsChanged',
    { rootKey: ctx.rootKey },
    ctx.owners.size > 0 ? { winIds: ctx.owners } : undefined,
  );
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

/** 为单根建立监听（事件 → 忽略过滤 → 防抖 → 定向广播） */
function openWatcher(entry: WatchSyncEntry, ownerWinId?: string): void {
  const abs = path.normalize(entry.absPath);
  const existing = watchersByAbs.get(abs);
  if (existing) {
    if (ownerWinId) {
      existing.owners.add(ownerWinId);
    }
    return;
  }
  const owners = new Set<string>();
  if (ownerWinId) {
    owners.add(ownerWinId);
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
        // info 文件变更：按根前缀失效工作区文件索引，下次查询重建（增量驱动，避免各自全树重扫）
        invalidateWorkspaceFileIndex(abs);
        broadcastChanged(ctx);
      }, DEBOUNCE_MS);
    });
    ctx = { watcher, rootKey: entry.rootKey, debounceTimer: null, owners };
  } catch {
    // info 目录不可达（权限/被删）时放弃本轮监听，等待下次 watchSync 重建
    return;
  }
  // info watcher 错误（目录被删等）：关闭并移除，等待下次 watchSync 重建
  ctx.watcher.on('error', () => closeWatcher(abs));
  watchersByAbs.set(abs, ctx);
}

/**
 * 同步某窗口的监听集合与 folder 摘要：
 * 新增根建立监听（登记业主）；本窗口不再需要的根解除业主（无其他业主才关闭监听）
 * @param entries 本窗口 folder 摘要
 * @param ownerWinId 调用窗口 id（缺省为无业主的 legacy 全量同步：集合内即全量、缺失即关闭）
 */
export function syncWorkspaceWatchers(
  entries: readonly WatchSyncEntry[],
  ownerWinId?: string,
): void {
  const wanted = new Map<string, WatchSyncEntry>();
  for (const entry of entries) {
    if (entry.exists === false || !entry.absPath) {
      continue;
    }
    wanted.set(path.normalize(entry.absPath), entry);
  }
  for (const abs of [...watchersByAbs.keys()]) {
    if (wanted.has(abs)) {
      continue;
    }
    const ctx = watchersByAbs.get(abs);
    if (!ctx) {
      continue;
    }
    // info 有业主概念：仅解除本窗口对该根的监听，其他窗口仍需要时保留
    if (ownerWinId) {
      ctx.owners.delete(ownerWinId);
      if (ctx.owners.size > 0) {
        continue;
      }
    }
    closeWatcher(abs);
  }
  for (const [abs, entry] of wanted) {
    const existing = watchersByAbs.get(abs);
    if (existing) {
      if (ownerWinId) {
        existing.owners.add(ownerWinId);
      }
      continue;
    }
    openWatcher(entry, ownerWinId);
  }
}

/** 释放某窗口的全部根监听（窗口关闭时调用；该根无其他业主才关闭） */
export function releaseWorkspaceWatchers(ownerWinId: string): void {
  if (!ownerWinId) {
    return;
  }
  for (const abs of [...watchersByAbs.keys()]) {
    const ctx = watchersByAbs.get(abs);
    if (!ctx || !ctx.owners.has(ownerWinId)) {
      continue;
    }
    ctx.owners.delete(ownerWinId);
    if (ctx.owners.size === 0) {
      closeWatcher(abs);
    }
  }
}

/** 清空全部监听（测试与工作区完全卸载场景使用） */
export function closeAllWorkspaceWatchers(): void {
  for (const abs of [...watchersByAbs.keys()]) {
    closeWatcher(abs);
  }
}
