/**
 * workspaceFsWatcher — 工作区文件系统监听管理（按根 watch 递归 + 优先车道 + 防抖定向广播）。
 *
 * 渲染层通过 `fs:watchSync` 通道同步当前工作区 folder 集合（请求携带窗口身份）；
 * 本模块按根维护监听，并记录「业主窗口集合」——同一根被多窗口监听时取并集，
 * 任一业主存活即保留监听，业主窗口关闭或切换工作区才解除（避免后调用窗口误关他人监听）；
 * 文件事件按优先级车道聚合：编辑器/Git 热路径优先刷新，后台路径走安静窗口，
 * 持续事件受 1s 最大等待约束（防饥饿）；聚合结果保留具体路径后经
 * broadcastToYunaWindows 定向推送给业主窗口的 `yuna-shell:workspaceFsChanged`。
 * watcher 句柄超限（ENOSPC/EMFILE/ENFILE）时降级为轮询重建 + 整根信号，
 * 冷却期内不重复施压，恢复后补一次整根信号兜底。
 */

import fs from 'node:fs';
import path from 'node:path';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import {
  invalidateWorkspaceFileIndex,
  invalidateWorkspaceFileIndexMany,
} from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';
import { WATCHER_IGNORED_DIR_NAMES } from './workspaceGuardCore';

/** 监听同步条目（渲染层 fs:watchSync 传入的 folder 摘要） */
export type WatchSyncEntry = {
  rootKey: string;
  absPath: string;
  exists?: boolean;
};

/** 单根监听上下文（watcher 实例 + 车道聚合 + 业主窗口集合 + 重建状态） */
type RootWatchContext = {
  watcher: fs.FSWatcher | null;
  rootKey: string;
  /** 监听根绝对路径 */
  abs: string;
  /** 监听该根的窗口集合（空集表示无业主绑定，按全量广播的 legacy 语义） */
  owners: Set<string>;
  /** 热路径待聚合路径（编辑器/Git 优先刷新） */
  hotPending: Set<string>;
  /** 后台待聚合路径（资源/媒体等非热路径） */
  backgroundPending: Set<string>;
  /** 路径超界或缺失文件名：退化为整根失效标记 */
  overflow: boolean;
  hotTimer: NodeJS.Timeout | null;
  quietTimer: NodeJS.Timeout | null;
  deadlineTimer: NodeJS.Timeout | null;
  rebuildTimer: NodeJS.Timeout | null;
  /** 是否处于降级轮询（watcher 不可用） */
  degraded: boolean;
  /** 下一次重建等待（毫秒） */
  nextRetryMs: number;
  /** 最近一次整根信号时间（冷却判断） */
  lastFullSignalAt: number;
};

/** 后台路径安静窗口（聚合连发事件；与编辑器资源管理器 500ms 去抖节奏一致） */
const DEBOUNCE_MS = 500;

/** 编辑器/Git 热路径去抖窗口（优先于后台路径刷新） */
export const HOT_LANE_DEBOUNCE_MS = 100;

/** 单根待聚合路径最大等待（持续事件下强制 flush，防饥饿） */
export const WATCH_MAX_WAIT_MS = 1000;

/** 单根待聚合路径上限（超界回退整根失效，防事件风暴下无界增长） */
export const MAX_WATCH_PENDING_PATHS = 2000;

/** 单次广播携带的变更路径上限（限制 IPC 负载） */
const MAX_BROADCAST_PATHS = 200;

/** 普通异常重建初始等待（毫秒） */
export const WATCH_REBUILD_BASE_MS = 500;

/** 普通异常重建最大等待（毫秒） */
export const WATCH_REBUILD_MAX_MS = 30000;

/** 句柄超限冷却（毫秒）：冷却期内不重试、不重复整根信号 */
export const ENOSPC_COOLDOWN_MS = 15000;

/** 降级轮询补整根信号的最小间隔（毫秒） */
export const DEGRADE_SIGNAL_COOLDOWN_MS = ENOSPC_COOLDOWN_MS;

/** 编辑器/Git 热路径常见可编辑文件扩展名 */
const HOT_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.jsonc', '.md', '.mdx',
  '.css', '.scss', '.less', '.html', '.htm', '.vue', '.svelte', '.py', '.go',
  '.rs', '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.cs', '.rb', '.php',
  '.swift', '.sh', '.bash', '.ps1', '.yml', '.yaml', '.toml', '.ini', '.cfg',
  '.conf', '.sql', '.graphql', '.gql', '.proto', '.xml', '.txt', '.env',
]);

/** 无扩展名但属于编辑器热路径的文件名（小写匹配） */
const HOT_FILE_NAMES: ReadonlySet<string> = new Set([
  'makefile', 'dockerfile', 'license', 'readme', 'changelog',
  '.env', '.gitignore', '.gitattributes', '.npmrc', '.editorconfig',
]);

/** 按根绝对路径索引的监听集合 */
const watchersByAbs = new Map<string, RootWatchContext>();

/** watcher 句柄超限错误（inotify/描述符上限） */
function isWatchLimitError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'ENOSPC' || code === 'EMFILE' || code === 'ENFILE';
}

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

/** 事件路径是否属于编辑器/Git 热路径（源码、配置与文档优先刷新） */
function isWorkspaceHotPath(filename: string): boolean {
  const base = path.basename(filename).toLowerCase();
  if (!base) {
    return false;
  }
  const dot = base.lastIndexOf('.');
  if (dot <= 0) {
    return HOT_FILE_NAMES.has(base);
  }
  return HOT_FILE_EXTENSIONS.has(base.slice(dot));
}

/** 绝对路径折算为相对根的路径（正斜杠；不在根下返回 null） */
function toRelPath(rootAbs: string, targetAbs: string): string | null {
  const rel = path.relative(rootAbs, targetAbs).replace(/\\/g, '/');
  if (!rel || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) {
    return null;
  }
  return rel;
}

/** 推送单根变更（已按 rootKey 聚合；携带变更相对路径供下游定向刷新） */
function broadcastChanged(ctx: RootWatchContext, paths: readonly string[]): void {
  broadcastToYunaWindows(
    'yuna-shell:workspaceFsChanged',
    { rootKey: ctx.rootKey, paths },
    ctx.owners.size > 0 ? { winIds: ctx.owners } : undefined,
  );
}

/** 清理车道定时器（整根失效/降级信号时避免重复 flush） */
function clearLaneTimers(ctx: RootWatchContext): void {
  if (ctx.hotTimer) {
    clearTimeout(ctx.hotTimer);
    ctx.hotTimer = null;
  }
  if (ctx.quietTimer) {
    clearTimeout(ctx.quietTimer);
    ctx.quietTimer = null;
  }
  if (ctx.deadlineTimer) {
    clearTimeout(ctx.deadlineTimer);
    ctx.deadlineTimer = null;
  }
}

/** 两类车道都清空且无整根标记时释放最大等待定时器 */
function releaseIdleDeadline(ctx: RootWatchContext): void {
  if (ctx.overflow || ctx.hotPending.size > 0 || ctx.backgroundPending.size > 0) {
    return;
  }
  if (ctx.deadlineTimer) {
    clearTimeout(ctx.deadlineTimer);
    ctx.deadlineTimer = null;
  }
}

/** 路径级失效并携带相对路径广播（单次聚合内的去重已由 Set 保证） */
function invalidateAndBroadcast(ctx: RootWatchContext, changed: readonly string[]): void {
  if (changed.length === 0) {
    return;
  }
  invalidateWorkspaceFileIndexMany(changed);
  const rels: string[] = [];
  for (const absPath of changed) {
    const rel = toRelPath(ctx.abs, absPath);
    if (rel) {
      rels.push(rel);
    }
    if (rels.length >= MAX_BROADCAST_PATHS) {
      break;
    }
  }
  broadcastChanged(ctx, rels);
}

/** 整根失效：丢弃明细后只广播一次（路径无法定位/超界/降级兜底） */
function flushOverflow(ctx: RootWatchContext): void {
  ctx.overflow = false;
  ctx.hotPending.clear();
  ctx.backgroundPending.clear();
  clearLaneTimers(ctx);
  invalidateWorkspaceFileIndex(ctx.abs);
  broadcastChanged(ctx, []);
}

/** 热路径车道 flush（优先于后台路径） */
function flushHotLane(ctx: RootWatchContext): void {
  if (ctx.overflow) {
    flushOverflow(ctx);
    return;
  }
  if (ctx.hotPending.size === 0) {
    return;
  }
  const changed = [...ctx.hotPending];
  ctx.hotPending.clear();
  invalidateAndBroadcast(ctx, changed);
  releaseIdleDeadline(ctx);
}

/** 后台车道 flush（安静窗口到期） */
function flushBackgroundLane(ctx: RootWatchContext): void {
  if (ctx.overflow) {
    flushOverflow(ctx);
    return;
  }
  if (ctx.backgroundPending.size === 0) {
    return;
  }
  const changed = [...ctx.backgroundPending];
  ctx.backgroundPending.clear();
  invalidateAndBroadcast(ctx, changed);
  releaseIdleDeadline(ctx);
}

/** 最大等待兜底 flush：热路径先出，后台随后 */
function flushAllLanes(ctx: RootWatchContext): void {
  if (ctx.hotTimer) {
    clearTimeout(ctx.hotTimer);
    ctx.hotTimer = null;
  }
  if (ctx.quietTimer) {
    clearTimeout(ctx.quietTimer);
    ctx.quietTimer = null;
  }
  if (ctx.overflow) {
    flushOverflow(ctx);
    return;
  }
  const changed = [...ctx.hotPending, ...ctx.backgroundPending];
  ctx.hotPending.clear();
  ctx.backgroundPending.clear();
  invalidateAndBroadcast(ctx, changed);
}

/** 安排热路径 flush（连续热事件重置去抖窗口） */
function scheduleHotFlush(ctx: RootWatchContext): void {
  if (ctx.hotTimer) {
    clearTimeout(ctx.hotTimer);
  }
  ctx.hotTimer = setTimeout(() => {
    ctx.hotTimer = null;
    flushHotLane(ctx);
  }, HOT_LANE_DEBOUNCE_MS);
}

/** 安排后台 flush（连续后台事件重置安静窗口） */
function scheduleBackgroundFlush(ctx: RootWatchContext): void {
  if (ctx.quietTimer) {
    clearTimeout(ctx.quietTimer);
  }
  ctx.quietTimer = setTimeout(() => {
    ctx.quietTimer = null;
    flushBackgroundLane(ctx);
  }, DEBOUNCE_MS);
}

/** 确保最大等待定时器存在（从本轮首个待聚合事件起算 1s） */
function ensureDeadline(ctx: RootWatchContext): void {
  if (ctx.deadlineTimer) {
    return;
  }
  ctx.deadlineTimer = setTimeout(() => {
    ctx.deadlineTimer = null;
    flushAllLanes(ctx);
  }, WATCH_MAX_WAIT_MS);
}

/** 整根信号：丢弃明细并失效整根；非强制时受冷却限制 */
function signalFullRoot(ctx: RootWatchContext, force: boolean): void {
  const now = Date.now();
  if (!force && now - ctx.lastFullSignalAt < DEGRADE_SIGNAL_COOLDOWN_MS) {
    return;
  }
  ctx.lastFullSignalAt = now;
  ctx.overflow = false;
  ctx.hotPending.clear();
  ctx.backgroundPending.clear();
  clearLaneTimers(ctx);
  invalidateWorkspaceFileIndex(ctx.abs);
  broadcastChanged(ctx, []);
}

/** 安排一次重建尝试（已有计划时不重复排队） */
function scheduleRebuild(ctx: RootWatchContext, delayMs: number): void {
  if (ctx.rebuildTimer) {
    return;
  }
  ctx.rebuildTimer = setTimeout(() => {
    ctx.rebuildTimer = null;
    attemptRebuild(ctx);
  }, delayMs);
}

/** 尝试重建 watcher；失败按异常类型进入冷却或指数退避 */
function attemptRebuild(ctx: RootWatchContext): void {
  if (watchersByAbs.get(ctx.abs) !== ctx) {
    return;
  }
  const created = attachWatcher(ctx);
  if (created.ok) {
    ctx.degraded = false;
    ctx.nextRetryMs = WATCH_REBUILD_BASE_MS;
    // info 恢复后补一次整根信号，覆盖降级期间可能遗漏的变更
    signalFullRoot(ctx, true);
    return;
  }
  const limit = isWatchLimitError(created.error);
  ctx.nextRetryMs = limit
    ? ENOSPC_COOLDOWN_MS
    : Math.min(Math.max(ctx.nextRetryMs * 2, WATCH_REBUILD_BASE_MS), WATCH_REBUILD_MAX_MS);
  // info 降级期间按冷却补整根信号，避免下游长期陈旧
  signalFullRoot(ctx, false);
  scheduleRebuild(ctx, ctx.nextRetryMs);
}

/** watcher 异常：关闭句柄、整根信号兜底并进入冷却重建（不抛出） */
function handleWatcherFailure(ctx: RootWatchContext, error: unknown): void {
  if (watchersByAbs.get(ctx.abs) !== ctx) {
    return;
  }
  // info 同一 watcher 连续抛错时只处理首次，避免重复重建与整根信号
  if (!ctx.watcher && ctx.degraded) {
    return;
  }
  if (ctx.watcher) {
    try {
      ctx.watcher.close();
    } catch {
      // info 已关闭/失效的 watcher close 异常静默（目录被删等竞态）
    }
    ctx.watcher = null;
  }
  ctx.degraded = true;
  ctx.nextRetryMs = isWatchLimitError(error) ? ENOSPC_COOLDOWN_MS : WATCH_REBUILD_BASE_MS;
  signalFullRoot(ctx, true);
  scheduleRebuild(ctx, ctx.nextRetryMs);
}

/** 创建并挂载 watcher（不处理失败策略，由调用方决定重试/降级） */
function attachWatcher(ctx: RootWatchContext): { ok: true } | { ok: false; error: unknown } {
  try {
    const watcher = fs.watch(ctx.abs, { recursive: true }, (_event, filename) => {
      handleFsEvent(ctx, filename);
    });
    watcher.on('error', (error: unknown) => handleWatcherFailure(ctx, error));
    ctx.watcher = watcher;
    ctx.degraded = false;
    return { ok: true };
  } catch (error: unknown) {
    return { ok: false, error };
  }
}

/** 处理一次文件系统事件：忽略过滤 → 车道归类 → 有界聚合 → 定时 flush */
function handleFsEvent(ctx: RootWatchContext, filename: string | null): void {
  if (watchersByAbs.get(ctx.abs) !== ctx || !ctx.watcher) {
    return;
  }
  if (ctx.overflow) {
    return;
  }
  if (!filename) {
    // info 缺失文件名的平台事件：无法定位子树，标记整根失效
    ctx.overflow = true;
    ctx.hotPending.clear();
    ctx.backgroundPending.clear();
    scheduleHotFlush(ctx);
    return;
  }
  if (isIgnoredEventPath(filename)) {
    return;
  }
  const target = path.normalize(path.join(ctx.abs, filename));
  if (isWorkspaceHotPath(filename)) {
    // info 热路径升级：同路径若在后台车道则移除，避免重复失效
    ctx.backgroundPending.delete(target);
    ctx.hotPending.add(target);
    scheduleHotFlush(ctx);
  } else if (!ctx.hotPending.has(target)) {
    ctx.backgroundPending.add(target);
    scheduleBackgroundFlush(ctx);
  }
  if (ctx.hotPending.size + ctx.backgroundPending.size > MAX_WATCH_PENDING_PATHS) {
    // info 超出聚合上限：丢弃明细，退化为整根失效（仍只广播一次）
    ctx.overflow = true;
    ctx.hotPending.clear();
    ctx.backgroundPending.clear();
    scheduleHotFlush(ctx);
    return;
  }
  ensureDeadline(ctx);
}

/** 关闭并移除单根监听 */
function closeWatcher(abs: string): void {
  const ctx = watchersByAbs.get(abs);
  if (!ctx) {
    return;
  }
  watchersByAbs.delete(abs);
  clearLaneTimers(ctx);
  if (ctx.rebuildTimer) {
    clearTimeout(ctx.rebuildTimer);
    ctx.rebuildTimer = null;
  }
  if (ctx.watcher) {
    try {
      ctx.watcher.close();
    } catch {
      // info 已关闭/失效的 watcher close 异常静默（目录被删等竞态）
    }
    ctx.watcher = null;
  }
}

/** 为单根建立监听（事件 → 忽略过滤 → 车道聚合 → 定向广播） */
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
  const ctx: RootWatchContext = {
    watcher: null,
    rootKey: entry.rootKey,
    abs,
    owners,
    hotPending: new Set(),
    backgroundPending: new Set(),
    overflow: false,
    hotTimer: null,
    quietTimer: null,
    deadlineTimer: null,
    rebuildTimer: null,
    degraded: false,
    nextRetryMs: WATCH_REBUILD_BASE_MS,
    lastFullSignalAt: 0,
  };
  // info 先登记上下文再创建 watcher：创建失败时保留上下文供轮询重建
  watchersByAbs.set(abs, ctx);
  const created = attachWatcher(ctx);
  if (!created.ok) {
    handleWatcherFailure(ctx, created.error);
  }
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
