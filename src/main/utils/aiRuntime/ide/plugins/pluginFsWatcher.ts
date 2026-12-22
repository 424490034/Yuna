/**
 * pluginFsWatcher — 插件目录文件监听（递归 watch + 防抖聚合 + 串行 HMR 事务入口）。
 *
 * 口径：
 * 1. 监听用户插件根、已登记项目插件根与当前活跃插件目录；目录内文件事件按 100ms 去抖、
 *    1s 最大等待聚合为批次，交给 pluginHmrTransaction 在 cordis 串行链内执行；
 * 2. 忽略依赖/缓存/临时文件与安装元数据，避免安装元数据写回触发自重载循环；
 * 3. watcher 句柄超限（ENOSPC/EMFILE/ENFILE）时降级重建并补一次全量兜底批次。
 */
import fs from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import { getSharedPluginState } from './sharedPluginState';
import { listCordisActivations } from './cordis/cordisActivation';
import { listPluginActivations } from './pluginRuntimeController';
import { isPluginFsSelfWriteSuppressed } from './pluginFsSelfWrite';
import { runPluginHmrBatchQueued } from './pluginHmrTransaction';

/** 事件去抖窗口（毫秒） */
export const PLUGIN_WATCH_DEBOUNCE_MS = 100;

/** 单根待聚合事件最大等待（毫秒）：持续写入下强制 flush，防饥饿 */
export const PLUGIN_WATCH_MAX_WAIT_MS = 1000;

/** 单根待聚合路径上限（超界退化为全量批次） */
export const MAX_PLUGIN_WATCH_PENDING_PATHS = 2000;

/** 异常重建初始/最大等待（毫秒） */
export const PLUGIN_WATCH_REBUILD_BASE_MS = 500;
export const PLUGIN_WATCH_REBUILD_MAX_MS = 30000;

/** watcher 句柄超限冷却（毫秒） */
export const PLUGIN_WATCH_ENOSPC_COOLDOWN_MS = 15000;

/**
 * 是否启用开发态插件目录自动监听（默认关闭，避免整插件意外重载）
 *
 * @param env 环境变量快照
 * @returns 是否启用
 */
export function isPluginDevHmrEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.YUNA_PLUGIN_DEV_HMR === '1';
}

/** 忽略事件目录段（小写匹配；保留 .omp-plugin/.claude-plugin/.codex-plugin 等清单目录） */
const IGNORED_DIR_SEGMENTS: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.cache',
  'cache',
  'data',
  'coverage',
]);

/** 忽略事件文件名（小写匹配） */
const IGNORED_FILE_NAMES: ReadonlySet<string> = new Set([
  '.yuna-plugin.json',
  'plugin.sig',
]);

/** 插件监听根提供者（由插件管理服务注入，避免反向依赖） */
export interface PluginFsWatcherProviders {
  /** 读取用户插件根 */
  getUserRoot?: () => string;
  /** 读取已登记的项目插件根列表 */
  getProjectRoots?: () => string[];
  /** 扫描缓存失效回调 */
  invalidateScanCache?: () => void;
}

/** 单根监听上下文 */
interface RootWatchContext {
  /** 监听根绝对路径 */
  root: string;
  /** watcher 句柄 */
  watcher: fs.FSWatcher | null;
  /** 本批待处理文件绝对路径 */
  pending: Set<string>;
  /** 路径无法定位或超界：本批退化为全量 */
  overflow: boolean;
  /** 去抖定时器 */
  debounceTimer: NodeJS.Timeout | null;
  /** 最大等待定时器 */
  deadlineTimer: NodeJS.Timeout | null;
  /** 重建定时器 */
  rebuildTimer: NodeJS.Timeout | null;
  /** 是否处于降级重建态 */
  degraded: boolean;
  /** 下一次重建等待（毫秒） */
  nextRetryMs: number;
  /** 最近一次全量兜底时间（冷却判断） */
  lastFullSignalAt: number;
}

/** 跨 chunk 共享监听状态 */
const watcherState = getSharedPluginState('pluginFsWatcher.state', () => ({
  /** 规范化根路径 → 监听上下文 */
  contexts: new Map<string, RootWatchContext>(),
  /** 是否已启动 */
  started: false,
  /** 根/缓存提供者 */
  providers: {} as PluginFsWatcherProviders,
}));

/** 判断目标路径是否等于目录或位于目录内部 */
function isSameOrInside(target: string, dir: string): boolean {
  const targetKey = rootKey(target);
  const dirKey = rootKey(dir);
  const prefix = dirKey.endsWith(path.sep) ? dirKey : `${dirKey}${path.sep}`;
  return targetKey === dirKey || targetKey.startsWith(prefix);
}

/** 根路径比较键（Windows 大小写不敏感） */
function rootKey(root: string): string {
  const resolved = path.resolve(root);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 判断 watcher 句柄超限错误 */
function isWatchLimitError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'ENOSPC' || code === 'EMFILE' || code === 'ENFILE';
}

/** 原子写产物后缀模式（pid + uuid 的临时文件/占用回退备份，如 `.yuna-plugin.json.4321.<uuid>.bak`） */
const ATOMIC_ARTIFACT_PATTERN = /\.\d+\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:tmp|bak)$/i;

/** 事件路径是否命中忽略目录/文件（临时文件/元数据写回/依赖缓存） */
function isIgnoredEventPath(filename: string): boolean {
  const normalized = filename.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  const base = (segments[segments.length - 1] ?? '').toLowerCase();
  if (!base) {
    return false;
  }
  if (
    IGNORED_FILE_NAMES.has(base)
    || base.endsWith('.tmp')
    || base.startsWith('.#')
    || ATOMIC_ARTIFACT_PATTERN.test(base)
  ) {
    return true;
  }
  return segments.some((segment) => IGNORED_DIR_SEGMENTS.has(segment.toLowerCase()));
}

/** 清除定时器（flush/关闭时避免重复触发） */
function clearTimers(ctx: RootWatchContext): void {
  if (ctx.debounceTimer) {
    clearTimeout(ctx.debounceTimer);
    ctx.debounceTimer = null;
  }
  if (ctx.deadlineTimer) {
    clearTimeout(ctx.deadlineTimer);
    ctx.deadlineTimer = null;
  }
}

/** 当前全部监听根（传给 HMR 事务判定新增/删除插件目录） */
function listWatchedRoots(): string[] {
  return [...watcherState.contexts.values()].map((ctx) => ctx.root);
}

/** 交出本批变更（空批次且非全量兜底时忽略） */
function flushContext(ctx: RootWatchContext): void {
  clearTimers(ctx);
  const files = [...ctx.pending];
  const overflow = ctx.overflow;
  ctx.pending.clear();
  ctx.overflow = false;
  if (files.length === 0 && !overflow) {
    return;
  }
  const providers = watcherState.providers;
  void runPluginHmrBatchQueued(files, {
    overflow,
    roots: listWatchedRoots(),
    ...(providers.invalidateScanCache ? { invalidateScanCache: providers.invalidateScanCache } : {}),
  }).catch((error: unknown) => {
    aiLogger.warn(
      `[ide-plugin] HMR 批次执行异常: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
}

/** 安排去抖 flush（连续事件重置 100ms 窗口） */
function scheduleFlush(ctx: RootWatchContext): void {
  if (ctx.debounceTimer) {
    clearTimeout(ctx.debounceTimer);
  }
  ctx.debounceTimer = setTimeout(() => {
    ctx.debounceTimer = null;
    flushContext(ctx);
  }, PLUGIN_WATCH_DEBOUNCE_MS);
}

/** 确保最大等待定时器存在（从本轮首个事件起 1s 强制 flush） */
function ensureDeadline(ctx: RootWatchContext): void {
  if (ctx.deadlineTimer) {
    return;
  }
  ctx.deadlineTimer = setTimeout(() => {
    ctx.deadlineTimer = null;
    flushContext(ctx);
  }, PLUGIN_WATCH_MAX_WAIT_MS);
}

/**
 * 监听异常后的诊断记录（不再触发全量插件重载）
 *
 * @param ctx 单根监听上下文
 * @param force 是否来自强制降级路径（仅用于日志区分）
 */
function signalFullRoot(ctx: RootWatchContext, force: boolean): void {
  ctx.lastFullSignalAt = Date.now();
  ctx.pending.clear();
  ctx.overflow = false;
  aiLogger.warn(
    `[ide-plugin] 插件目录监听异常已隔离 ${ctx.root}（${force ? 'rebuild' : 'cooldown'}），不触发自动重载`,
  );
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

/** 创建并挂载 watcher（不处理失败策略） */
function attachWatcher(ctx: RootWatchContext): { ok: true } | { ok: false; error: unknown } {
  try {
    const watcher = fs.watch(ctx.root, { recursive: true }, (_event, filename) => {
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

/** 尝试重建 watcher；失败按异常类型进入冷却或指数退避 */
function attemptRebuild(ctx: RootWatchContext): void {
  if (watcherState.contexts.get(rootKey(ctx.root)) !== ctx) {
    return;
  }
  const created = attachWatcher(ctx);
  if (created.ok) {
    ctx.degraded = false;
    ctx.nextRetryMs = PLUGIN_WATCH_REBUILD_BASE_MS;
    // info 恢复后补一次全量批次，覆盖降级期间可能遗漏的变更
    signalFullRoot(ctx, true);
    return;
  }
  const limit = isWatchLimitError(created.error);
  ctx.nextRetryMs = limit
    ? PLUGIN_WATCH_ENOSPC_COOLDOWN_MS
    : Math.min(Math.max(ctx.nextRetryMs * 2, PLUGIN_WATCH_REBUILD_BASE_MS), PLUGIN_WATCH_REBUILD_MAX_MS);
  signalFullRoot(ctx, false);
  scheduleRebuild(ctx, ctx.nextRetryMs);
}

/** watcher 异常：关闭句柄、补全量批次并进入冷却重建 */
function handleWatcherFailure(ctx: RootWatchContext, error: unknown): void {
  if (watcherState.contexts.get(rootKey(ctx.root)) !== ctx) {
    return;
  }
  if (!ctx.watcher && ctx.degraded) {
    return;
  }
  if (ctx.watcher) {
    try {
      ctx.watcher.close();
    } catch {
      // info 已关闭/失效的 watcher close 异常静默
    }
    ctx.watcher = null;
  }
  ctx.degraded = true;
  ctx.nextRetryMs = isWatchLimitError(error)
    ? PLUGIN_WATCH_ENOSPC_COOLDOWN_MS
    : PLUGIN_WATCH_REBUILD_BASE_MS;
  aiLogger.warn(
    `[ide-plugin] 插件目录监听异常 ${ctx.root}: ${error instanceof Error ? error.message : String(error)}`,
  );
  signalFullRoot(ctx, true);
  scheduleRebuild(ctx, ctx.nextRetryMs);
}

/** 处理一次文件系统事件：忽略过滤 → 有界聚合 → 去抖/最大等待 flush */
function handleFsEvent(ctx: RootWatchContext, filename: string | null): void {
  if (watcherState.contexts.get(rootKey(ctx.root)) !== ctx || !ctx.watcher) {
    return;
  }
  if (!filename) {
    // info 缺失文件名的平台事件无法定位子树，记录诊断但不触发任何插件重载
    aiLogger.warn(`[ide-plugin] 插件目录监听事件缺少文件名，已忽略 ${ctx.root}`);
    return;
  }
  if (isIgnoredEventPath(filename)) {
    return;
  }
  const target = path.normalize(path.join(ctx.root, filename));
  // info 宿主刚写回的文件（行级开关/配置改写）已走显式重载，短窗口内忽略对应事件
  if (isPluginFsSelfWriteSuppressed(target)) {
    return;
  }
  // info Windows 递归监听会为子文件写入附带父目录 change 事件；已存在目录自身不作为 HMR 变更
  try {
    if (fs.statSync(target).isDirectory()) {
      return;
    }
  } catch {
    // info 目标不存在（删除/重命名原名）时继续按变更路径处理
  }
  ctx.pending.add(target);
  if (ctx.pending.size > MAX_PLUGIN_WATCH_PENDING_PATHS) {
    // info 单批路径超限只丢弃本批，不升级为全部活跃插件重载
    aiLogger.warn(`[ide-plugin] 插件目录监听单批路径超限，已丢弃本批 ${ctx.root}`);
    ctx.pending.clear();
    ctx.overflow = false;
    return;
  }
  scheduleFlush(ctx);
  ensureDeadline(ctx);
}

/** 关闭并移除单根监听 */
function closeRoot(root: string): void {
  const key = rootKey(root);
  const ctx = watcherState.contexts.get(key);
  if (!ctx) {
    return;
  }
  watcherState.contexts.delete(key);
  clearTimers(ctx);
  if (ctx.rebuildTimer) {
    clearTimeout(ctx.rebuildTimer);
    ctx.rebuildTimer = null;
  }
  if (ctx.watcher) {
    try {
      ctx.watcher.close();
    } catch {
      // info 已关闭/失效的 watcher close 异常静默
    }
    ctx.watcher = null;
  }
}

/** 为单根建立监听 */
function openRoot(root: string): void {
  const normalized = path.normalize(path.resolve(root));
  const key = rootKey(normalized);
  if (watcherState.contexts.has(key)) {
    return;
  }
  const ctx: RootWatchContext = {
    root: normalized,
    watcher: null,
    pending: new Set<string>(),
    overflow: false,
    debounceTimer: null,
    deadlineTimer: null,
    rebuildTimer: null,
    degraded: false,
    nextRetryMs: PLUGIN_WATCH_REBUILD_BASE_MS,
    lastFullSignalAt: 0,
  };
  // info 先登记上下文再创建 watcher：创建失败时保留上下文供重建
  watcherState.contexts.set(key, ctx);
  const created = attachWatcher(ctx);
  if (!created.ok) {
    handleWatcherFailure(ctx, created.error);
  }
}

/** 目录存在且为目录时才建立递归监听（不存在的根等待后续刷新补建） */
function isExistingDirectory(dir: string): boolean {
  try {
    return fs.existsSync(dir) && fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 配置监听根提供者（由插件管理服务初始化调用）
 *
 * @param providers 根/缓存提供者
 */
export function configurePluginFsWatcherProviders(providers: PluginFsWatcherProviders): void {
  watcherState.providers = { ...watcherState.providers, ...providers };
}

/** 收集当前应监听的根（用户根 + 项目根 + 活跃插件目录；去重且仅保留存在目录） */
function collectWatchRoots(): string[] {
  const providers = watcherState.providers;
  const raw: string[] = [];
  try {
    const userRoot = providers.getUserRoot?.();
    if (userRoot) {
      raw.push(userRoot);
    }
  } catch {
    // info provider 异常不影响其他根
  }
  try {
    raw.push(...(providers.getProjectRoots?.() ?? []));
  } catch {
    // info provider 异常不影响其他根
  }
  try {
    for (const record of listPluginActivations()) {
      raw.push(record.installDir);
    }
  } catch {
    // info 激活表读取异常不影响其他根
  }
  try {
    for (const record of listCordisActivations()) {
      raw.push(record.installDir);
    }
  } catch {
    // info cordis 激活表读取异常不影响其他根
  }
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const item of raw) {
    if (!item) {
      continue;
    }
    const resolved = path.normalize(path.resolve(item));
    const key = rootKey(resolved);
    if (seen.has(key) || !isExistingDirectory(resolved)) {
      continue;
    }
    seen.add(key);
    candidates.push(resolved);
  }
  // info 去掉被其他监听根包含的子目录：避免同一文件事件在父根与子根各触发一次批次
  return candidates.filter(
    (candidate) =>
      !candidates.some((other) => rootKey(other) !== rootKey(candidate) && isSameOrInside(candidate, other)),
  );
}

/**
 * 同步监听的根集合：关闭已移除根，为新根建立递归监听
 *
 * @param roots 期望监听的根路径列表
 */
export function syncPluginFsWatcherRoots(roots: readonly string[]): void {
  const wanted = new Map<string, string>();
  for (const root of roots) {
    if (!root || !isExistingDirectory(root)) {
      continue;
    }
    const resolved = path.normalize(path.resolve(root));
    wanted.set(rootKey(resolved), resolved);
  }
  for (const key of [...watcherState.contexts.keys()]) {
    if (!wanted.has(key)) {
      closeRoot(key);
    }
  }
  for (const root of wanted.values()) {
    openRoot(root);
  }
}

/**
 * 按当前提供者与活跃插件刷新监听根（未启动时为空操作）
 */
export function refreshPluginFsWatcherRoots(): void {
  if (!watcherState.started) {
    return;
  }
  syncPluginFsWatcherRoots(collectWatchRoots());
}

/**
 * 启动插件目录监听（幂等；已启动时仅刷新根集合）
 */
export function ensurePluginFsWatcherStarted(): void {
  if (watcherState.started) {
    refreshPluginFsWatcherRoots();
    return;
  }
  watcherState.started = true;
  refreshPluginFsWatcherRoots();
}

/**
 * 是否已启动（诊断/测试用）
 *
 * @returns 启动状态
 */
export function isPluginFsWatcherStarted(): boolean {
  return watcherState.started;
}

/** 关闭全部插件目录监听并复位启动状态（应用退出/测试用） */
export function closeAllPluginFsWatchers(): void {
  for (const key of [...watcherState.contexts.keys()]) {
    closeRoot(key);
  }
  watcherState.started = false;
}
