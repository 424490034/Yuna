/**
 * agentSnapshotService — IDE agent 文件快照服务（fs 层）
 *
 * 职责：
 * - agent 写文件前的快照登记（原内容持久化到 userData/async-snapshots/<threadId>.json）
 * - 回合结束生成 pendingAgentPatches（done 事件附加）
 * - apply/keep/revert 的磁盘语义（revert 写回原内容或删除新文件）
 *
 * 快照以 threadId 为键全量持久化（简单可靠；单会话文件数有限无需分片）。
 */
import path from 'node:path';
import * as nodeFs from 'node:fs';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { app } from 'electron';
import { aiLogger } from '../../../logger';
// info 快照会话级保留判定（会话数与总体积双上限，淘汰最旧会话）
import { planSnapshotRetention } from './snapshotRetentionCore';
import { decodeTextBuffer, writeTextFileAtomicSync, type TextEncoding } from '../../core/textEncoding';
import {
  applySnapshot,
  applyUnifiedDiff,
  isStalePatchError,
  buildInverseUnifiedDiff,
  buildPendingPatches,
  buildUnifiedDiff,
  keepSnapshot,
  registerSnapshot,
  type PendingPatchView,
  type SnapshotEntry,
  type SnapshotSession,
} from './agentSnapshotCore';
import { readIdeWorkspaceRoot } from '../../../nodeServer/server/ideAsync/workspaceRpc';

/** 持久化快照形状（threadId → 会话条目；v 为结构版本） */
export interface SnapshotStoreShape {
  v?: number;
  sessions: Record<string, SnapshotEntry[]>;
}

/** 快照存储结构版本（结构漂移时读取端清空重建，防旧/损坏结构导致运行时异常） */
const SNAPSHOT_STORE_VERSION = 1;

/** 快照文件路径（与既有 electron-store 文件名一致，兼容旧快照数据） */
function resolveSnapshotStoreFilePath(): string | null {
  try {
    const userData = app.getPath('userData');
    return userData ? path.join(userData, 'ide-yuna-agent-snapshots.json') : null;
  } catch {
    return null;
  }
}

/** 稳定快照存储文件路径（无 Electron 环境的测试回退 null） */
const snapshotStoreFilePath = resolveSnapshotStoreFilePath();

/** 异步合批持久化选项（定时窗口 250ms 合并同批写入；可由测试覆盖） */
const SNAPSHOT_PERSIST_BATCH_MS = 250;

/** 待落盘会话（同一微任务内的多次登记合并为一次异步批次写入） */
const pendingPersist = new Map<string, SnapshotSession>();

/** 内存快照权威副本：启动期异步预载一次，之后运行期不再逐次同步读盘 */
let snapshotStoreCache: SnapshotStoreShape | null = null;

/** 归一化快照存储原始数据（版本校验与缺省结构收口） */
function normalizeSnapshotStoreRaw(raw: unknown): SnapshotStoreShape {
  const parsed = raw as Partial<SnapshotStoreShape> | undefined;
  if (parsed && typeof parsed.v === 'number' && parsed.v !== SNAPSHOT_STORE_VERSION) {
    aiLogger.warn('[agentSnapshot] 快照存储版本不匹配，清空重建');
    return { v: SNAPSHOT_STORE_VERSION, sessions: {} };
  }
  return { v: SNAPSHOT_STORE_VERSION, sessions: parsed?.sessions ?? {} };
}

/** 启动期异步预载快照文件（不占主线程读盘，首次交互前尽量完成） */
async function preloadSnapshotStoreCache(): Promise<void> {
  if (snapshotStoreFilePath === null || snapshotStoreCache !== null) {
    return;
  }
  try {
    const raw = await fs.readFile(snapshotStoreFilePath, 'utf8');
    if (snapshotStoreCache === null) {
      snapshotStoreCache = normalizeSnapshotStoreRaw(JSON.parse(raw) as unknown);
    }
  } catch {
    // 文件不存在/损坏时保持空快照，后续读取按缺省结构兜底
    if (snapshotStoreCache === null) {
      snapshotStoreCache = { v: SNAPSHOT_STORE_VERSION, sessions: {} };
    }
  }
}

// 启动期异步预载（不阻塞主线程；单测环境不发起额外读盘请求，避免干扰 mock 断言）
if (snapshotStoreFilePath !== null && process.env.NODE_ENV !== 'test') {
  void preloadSnapshotStoreCache();
}

/** 读取全量快照（进程内缓存；同步冷读仅在预载未完成的首个调用发生，避免逐次同步读整文件） */
function readStore(): SnapshotStoreShape {
  if (snapshotStoreCache !== null) {
    return snapshotStoreCache;
  }
  if (snapshotStoreFilePath === null) {
    snapshotStoreCache = { v: SNAPSHOT_STORE_VERSION, sessions: {} };
    return snapshotStoreCache;
  }
  try {
    const raw = nodeFs.readFileSync(snapshotStoreFilePath, 'utf8');
    snapshotStoreCache = normalizeSnapshotStoreRaw(JSON.parse(raw) as unknown);
  } catch {
    // info 版本校验/文件缺失/损坏：按缺省空快照兜底
    snapshotStoreCache = { v: SNAPSHOT_STORE_VERSION, sessions: {} };
  }
  return snapshotStoreCache;
}

/**
 * 写入全量快照（带结构版本号）：更新内存权威副本后异步原子落盘。
 * 绕开 electron-store/conf 的同步整文件读写，避免交互期阻塞主进程事件循环
 * （与落盘同目录临时文件 + rename 发布，格式保持 conf 默认的 tab 缩进 JSON）。
 */
async function writeStore(store: SnapshotStoreShape): Promise<void> {
  snapshotStoreCache = store;
  const payload = {
    v: SNAPSHOT_STORE_VERSION,
    ...store,
  } as unknown as Record<string, unknown>;
  const filePath = resolveSnapshotStoreFilePath();
  if (filePath === null) {
    // 无 Electron userData 环境（纯单测）仅保留内存权威副本，不写盘
    return;
  }
  await persistSnapshotStoreFile(filePath, payload);
}

/**
 * 原子写出快照文件（同目录临时文件 + rename；格式与 conf 默认序列化一致）：
 * 供持久化队列异步调用，也供单测直接验证磁盘格式与原子替换语义。
 */
export async function persistSnapshotStoreFile(
  filePath: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const serialized = JSON.stringify(payload, undefined, '\t');
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    await fs.writeFile(tempPath, serialized, 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.unlink(tempPath);
    } catch {
      // 临时文件清理失败不覆盖原始写入错误
    }
    throw error;
  }
}

/** 清空快照存储与内存缓存（IDE 数据目录重置用） */
export function clearIdeAgentSnapshotStore(): void {
  sessionCache.clear();
  pendingPersist.clear();
  snapshotStoreCache = null;
  if (snapshotPersistTimer !== null) {
    clearTimeout(snapshotPersistTimer);
    snapshotPersistTimer = null;
  }
  const pendingResolvers = snapshotPersistBatchResolvers;
  snapshotPersistBatchResolvers = [];
  for (const resolve of pendingResolvers) {
    resolve();
  }
  if (snapshotStoreFilePath !== null) {
    try {
      nodeFs.unlinkSync(snapshotStoreFilePath);
    } catch {
      // 文件不存在时删除静默跳过
    }
  }
}

/** 快照持久化串行队列：进程退出前 (before-quit) 调用 flushAgentSnapshotService 排空队列 */
let snapshotPersistQueue: Promise<void> = Promise.resolve();
/** 合批定时器（非空表示已安排落盘窗口） */
let snapshotPersistTimer: ReturnType<typeof setTimeout> | null = null;
/** 等待当前待落盘窗口的解析器表（真正落盘后 resolve） */
let snapshotPersistBatchResolvers: Array<() => void> = [];

/** 将当前全部会话快照落盘（一次写入；由定时合批队列调用） */
function persistAgentSnapshotStoreNow(): void {
  // 同步取出本批待落盘数据：落盘期间新到的写入进入下一批，避免窗口边界漏写
  const pending = new Map<string, SnapshotSession>();
  for (const [id, latest] of pendingPersist) {
    pending.set(id, latest);
  }
  pendingPersist.clear();
  const resolvers = snapshotPersistBatchResolvers;
  snapshotPersistBatchResolvers = [];
  if (pending.size === 0) {
    for (const resolve of resolvers) {
      resolve();
    }
    return;
  }
  // 队列串行：上一批落盘未完成时，当前批排队等待；失败时保留最新数据待下次合批重试
  snapshotPersistQueue = snapshotPersistQueue
    .then(async () => {
      const store = readStore();
      for (const [id, latest] of pending) {
        if (latest.entries.length > 0) {
          store.sessions[id] = latest.entries;
        } else {
          delete store.sessions[id];
        }
      }
      applySnapshotRetention(store);
      try {
        await writeStore(store);
      } catch (error) {
        aiLogger.warn(
          `[agentSnapshot] 快照异步落盘失败: ${error instanceof Error ? error.message : String(error)}`,
        );
        // 失败保留回待写队列（不覆盖落盘期间新到的更新版本），下一次合批/flush 重试
        for (const [id, latest] of pending) {
          if (!pendingPersist.has(id)) {
            pendingPersist.set(id, latest);
          }
        }
      }
    })
    .catch((error: unknown) => {
      // 存储引擎外的异常（保留治理/序列化抛出）：告警并保留本批稍后重试，不让队列永久拒绝
      aiLogger.warn(
        `[agentSnapshot] 快照异步落盘异常: ${error instanceof Error ? error.message : String(error)}`,
      );
      for (const [id, latest] of pending) {
        if (!pendingPersist.has(id)) {
          pendingPersist.set(id, latest);
        }
      }
    })
    .finally(() => {
      for (const resolve of resolvers) {
        resolve();
      }
      if (pendingPersist.size > 0) {
        scheduleAgentSnapshotPersist();
      }
    });
}

/** 在异步批次窗口中安排落盘（250ms 窗口合并，避免每次命令结束同步整包写盘） */
function scheduleAgentSnapshotPersist(): void {
  if (snapshotPersistTimer !== null) {
    return;
  }
  // 窗口结束即触发落盘；不阻塞调用方事件循环
  snapshotPersistTimer = setTimeout(() => {
    snapshotPersistTimer = null;
    persistAgentSnapshotStoreNow();
  }, SNAPSHOT_PERSIST_BATCH_MS);
  snapshotPersistTimer.unref?.();
}

/** 等待全部已安排快照落盘完成（测试/退出前使用） */
export async function flushAgentSnapshotService(): Promise<void> {
  if (snapshotPersistTimer !== null) {
    clearTimeout(snapshotPersistTimer);
    snapshotPersistTimer = null;
  }
  persistAgentSnapshotStoreNow();
  await snapshotPersistQueue;
  // 落盘期间新到的写入进入下一批：循环至 pending 清空且队列空闲
  while (pendingPersist.size > 0) {
    persistAgentSnapshotStoreNow();
    await snapshotPersistQueue;
  }
}

/** 会话登记表内存缓存（threadId → session；运行期免反复读 store） */
const sessionCache = new Map<string, SnapshotSession>();

/** 读取线程会话登记表（内存缓存 + store 兜底） */
function getSession(threadId: string): SnapshotSession {
  const cached = sessionCache.get(threadId);
  if (cached) {
    return cached;
  }
  const store = readStore();
  const session = { entries: store.sessions[threadId] ?? [] };
  sessionCache.set(threadId, session);
  return session;
}

/**
 * 持久化线程登记表（批量合并 + 返回即落盘）：
 * 同一微任务内的多个线程/多次登记合并成一次 store 写，避免并行工具写触发写盘风暴；
 * 返回的 promise 在写盘完成后 resolve，写前快照仍保持「登记即持久」语义。
 */
function persistSession(threadId: string, session: SnapshotSession): Promise<void> {
  pendingPersist.set(threadId, session);
  // 异步合批：登记即写内存缓存；定时窗口后统一落盘（不阻塞命令/工具结果返回）
  scheduleAgentSnapshotPersist();
  return new Promise<void>((resolve) => {
    snapshotPersistBatchResolvers.push(resolve);
  });
}

/** 按会话数/总体积上限淘汰最旧快照会话（写盘前执行；已结算条目由 keepSnapshot 清除） */
function applySnapshotRetention(store: SnapshotStoreShape): void {
  const views: Record<string, { createdAt: number; bytes: number }> = {};
  for (const [threadId, entries] of Object.entries(store.sessions)) {
    let bytes = 0;
    let createdAt = Number.MAX_SAFE_INTEGER;
    for (const entry of entries) {
      bytes += (entry.previousContent?.length ?? 0) * 2;
      if (entry.createdAt < createdAt) {
        createdAt = entry.createdAt;
      }
    }
    views[threadId] = { createdAt, bytes };
  }
  const plan = planSnapshotRetention(views);
  if (plan.evictSessions.length === 0) {
    return;
  }
  for (const evict of plan.evictSessions) {
    delete store.sessions[evict];
    sessionCache.delete(evict);
  }
  aiLogger.info(
    `[agentSnapshot] 快照保留淘汰: evicted=${plan.evictSessions.length}, sessions=${Object.keys(store.sessions).length}`,
  );
}

/**
 * 解析 relPath 为工作区内绝对路径（越界返回 null）
 * @param relPath 工作区相对路径
 * @param root 所属工作区根（缺省回落全局「上次工作区」；窗口/线程级调用应显式传入）
 */
function resolveWorkspaceAbs(
  relPath: string,
  root?: string,
): { root: string; absPath: string } | null {
  const effectiveRoot = root ?? readIdeWorkspaceRoot();
  if (!effectiveRoot) {
    return null;
  }
  const normalized = relPath.replace(/\\/g, '/');
  const abs = path.resolve(effectiveRoot, normalized);
  const rootAbs = path.resolve(effectiveRoot);
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) {
    return null;
  }
  return { root: rootAbs, absPath: abs };
}

/**
 * 读取文件文本（不存在返回 null；编码嗅探解码——GBK/UTF-16 基线不再以 utf-8 硬解出乱码）
 */
async function readFileOrNull(absPath: string): Promise<string | null> {
  try {
    const buf = await fs.readFile(absPath);
    return decodeTextBuffer(buf).text;
  } catch {
    return null;
  }
}

/** done 事件一次性生成/下发的全部 pending patches 字符预算：超预算截断后续补丁，防重载荷卡住渲染线程 */
const PENDING_PATCHES_TOTAL_CHARS = 400_000;

/** 快照登记结果 */
export interface SnapshotRegisterResult {
  ok: boolean;
  error?: string;
}

/**
 * 写文件前登记快照（首写为准；登记时嗅探编码供回滚写回保留）
 * @param threadId 线程 id
 * @param relPath 工作区相对路径
 * @param root 所属工作区根（缺省回落全局「上次工作区」）
 * @returns 登记结果（无工作区/越界失败）
 */
export async function registerSnapshotBeforeWrite(
  threadId: string,
  relPath: string,
  root?: string,
): Promise<SnapshotRegisterResult> {
  const resolved = resolveWorkspaceAbs(relPath, root);
  if (!resolved) {
    return { ok: false, error: 'no-workspace-or-outside' };
  }
  let previous: string | null = null;
  let encoding: string | undefined;
  try {
    const buf = await fs.readFile(resolved.absPath);
    const decoded = decodeTextBuffer(buf);
    previous = decoded.text;
    encoding = decoded.encoding;
  } catch (err) {
    // 仅 ENOENT（文件真不存在）按新建登记；其余读取失败（占用/权限/IO 抖动）拒绝写入，
    // 防止「读取失败误判为不存在 → 写入成功 → 回滚误删真实文件」
    const code = (err as { code?: unknown }).code;
    if (code !== 'ENOENT') {
      return {
        ok: false,
        error: `snapshot-baseline-read-failed: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    previous = null;
  }
  const session = getSession(threadId);
  registerSnapshot(session, relPath, resolved.absPath, previous, previous !== null, encoding);
  await persistSession(threadId, session);
  return { ok: true };
}

/**
 * agent 轮次收尾：从快照生成 pendingAgentPatches
 * @param threadId 线程 id
 */
export async function buildPendingPatchesForThread(threadId: string): Promise<PendingPatchView[]> {
  const session = getSession(threadId);
  // 补丁生成是 O(文件数 × LCS) 的同步计算：超过预算的会话不再为全部文件同时生成 diff（保留限于上限内，防 done 事件载荷过大）
  const entries = session.entries;
  const budget = PENDING_PATCHES_TOTAL_CHARS;
  const patches = await buildPendingPatches(entries, async (entry) =>
    readFileOrNull(entry.absPath),
    { totalCharsBudget: budget },
  );
  return patches;
}

/** shell git 脏状态 */
export interface ShellGitDirtyState {
  /** 仓库根绝对路径（可能位于工作区之外） */
  topLevel: string;
  /** 脏文件条目（repo 相对 + 工作区相对） */
  entries: Array<{ repoRel: string; wsRel: string }>;
  /** 工作区相对路径 → 当前文件内容（不存在为 null；编码嗅探解码域） */
  contentByWsPath: Map<string, string | null>;
  /** 工作区相对路径 → 嗅探到的文件编码（登记快照写回用） */
  encodingByWsPath: Map<string, TextEncoding>;
}

/**
 * repo 相对路径 → 工作区相对路径
 * 工作区为 repo 子目录时仍有效；越出工作区返回 null
 */
function workspaceRelativeFromRepoRelative(
  repoRelPath: string,
  workspaceRoot: string,
  gitTopLevel: string,
): string | null {
  const norm = repoRelPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const full = path.resolve(gitTopLevel, norm);
  const rel = path.relative(path.resolve(workspaceRoot), full);
  // info 用 path.relative 结果判界：startsWith 字符串判界在
  // info Windows 盘符/目录大小写不一致时整批误判越界，快照静默失效
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return rel.split(path.sep).join('/');
}

/** porcelain -z 路径段解码（-z 无引号转义，仅分隔符归一） */
function decodeGitPorcelainPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\/+/, '');
}

/** promisify 的 execFile（git 子进程异步执行，不阻塞主进程事件循环） */
const execFileAsync = promisify(execFile);

/** 快照对账的单文件大小上限（超过即跳过：二进制/构建产物等大文件不进快照，避免主线程解码与整包持久化失控） */
export const MAX_SHELL_SNAPSHOT_FILE_BYTES = 1024 * 1024;

/** 快照对账的单次脏文件登记上限（超限截断，防止超大脏集拖垮主进程） */
export const MAX_SHELL_SNAPSHOT_FILES = 2000;

/** 不进入 shell 快照的生成/依赖目录（按路径段匹配） */
const SHELL_SNAPSHOT_SKIPPED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  'coverage',
  'release',
  '.next',
  '.turbo',
  '.cache',
]);

/** 不进入 shell 快照的二进制/资源扩展名 */
const SHELL_SNAPSHOT_SKIPPED_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tiff',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.zip', '.gz', '.tar', '.7z', '.rar', '.jar', '.exe', '.dll', '.so', '.dylib', '.node', '.wasm',
  '.mp3', '.mp4', '.wav', '.ogg', '.webm', '.pdf', '.docx', '.xlsx', '.pptx',
  '.sqlite', '.db', '.lock', '.log', '.map',
]);

/** 不进入 shell 快照的锁文件/生成清单文件名（小写比较） */
const SHELL_SNAPSHOT_SKIPPED_NAMES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
]);

/**
 * 判断路径是否进入 shell 快照对账：
 * 排除生成/依赖目录与二进制/资源扩展名（按有界保留原则，减少无意义大文件读取与快照膨胀）。
 */
export function shouldSnapshotShellPath(wsRel: string): boolean {
  const normalized = wsRel.replace(/\\/g, '/');
  const segments = normalized.split('/');
  for (const segment of segments) {
    if (SHELL_SNAPSHOT_SKIPPED_DIRS.has(segment)) {
      return false;
    }
  }
  const baseName = segments[segments.length - 1]?.toLowerCase() ?? '';
  if (SHELL_SNAPSHOT_SKIPPED_NAMES.has(baseName)) {
    return false;
  }
  const dot = normalized.lastIndexOf('.');
  if (dot >= 0) {
    const ext = normalized.slice(dot).toLowerCase();
    if (SHELL_SNAPSHOT_SKIPPED_EXTS.has(ext)) {
      return false;
    }
  }
  return true;
}

/**
 * 捕获 shell git 脏状态（非 git 仓库/命令失败返回 null，快照钩子静默跳过）
 * -uall 逐条枚举未跟踪文件（不折叠目录）；rename/copy 条目在 -z 下占两段且顺序反转（新路径在前），两个路径均产出条目
 * 全程异步：同步 git 子进程在大仓库会冻结主进程事件循环
 */
export async function captureShellGitState(root?: string): Promise<ShellGitDirtyState | null> {
  if (!root) {
    return null;
  }
  try {
    const { stdout: topLevelOut } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=false', 'rev-parse', '--show-toplevel'],
      { cwd: root, encoding: 'utf-8', timeout: 3000, windowsHide: true, maxBuffer: 1024 * 1024 },
    );
    const topLevel = path.resolve(topLevelOut.trim());
    const { stdout: output } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=false', 'status', '--porcelain=v1', '-z', '-uall'],
      { cwd: root, encoding: 'utf-8', timeout: 3000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
    );
    // info -uall 逐条枚举未跟踪文件（不再折叠为目录条目）；-z 以 NUL 分段；rename/copy 占两段（新路径在前）
    const segments = output.split('\0');
    const repoRels: string[] = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.length < 4 || seg[2] !== ' ') {
        continue;
      }
      const xy = seg.slice(0, 2);
      // 目录结尾带 / 的记录为嵌套仓库/目录条目，不产出文件条目
      const decoded = decodeGitPorcelainPath(seg.slice(3));
      if (!decoded || decoded.endsWith('/')) {
        continue;
      }
      repoRels.push(decoded);
      if (xy.includes('R') || xy.includes('C')) {
        const origin = segments[i + 1];
        if (origin) {
          const decodedOrigin = decodeGitPorcelainPath(origin);
          if (decodedOrigin && !decodedOrigin.endsWith('/')) {
            repoRels.push(decodedOrigin);
          }
        }
        i += 1;
      }
    }
    const entries: Array<{ repoRel: string; wsRel: string }> = [];
    const contentByWsPath = new Map<string, string | null>();
    const encodingByWsPath = new Map<string, TextEncoding>();
    for (const repoRel of repoRels) {
      if (!repoRel) {
        continue;
      }
      const wsRel = workspaceRelativeFromRepoRelative(repoRel, root, topLevel);
      if (!wsRel || contentByWsPath.has(wsRel)) {
        continue;
      }
      // info 只纳入参与审阅的文本文件：跳过依赖/生成目录、二进制资源与超大文件，避免无意义读取与快照膨胀
      if (!shouldSnapshotShellPath(wsRel)) {
        continue;
      }
      if (entries.length >= MAX_SHELL_SNAPSHOT_FILES) {
        aiLogger.warn(
          `[agentSnapshot] shell 脏文件超过 ${MAX_SHELL_SNAPSHOT_FILES}，已截断后续快照对账`,
        );
        break;
      }
      const absPath = path.resolve(root, wsRel);
      let content: string | null = null;
      let encoding: TextEncoding | undefined;
      try {
        // info 超过单文件上限的大文件不进入快照（保持单文件解码与快照开销有界）
        const stat = await fs.stat(absPath);
        if (stat.size > MAX_SHELL_SNAPSHOT_FILE_BYTES) {
          continue;
        }
        // info 编码嗅探解码（GBK 脏文件基线不再以 utf-8 硬解出乱码）
        const buf = await fs.readFile(absPath);
        const decoded = decodeTextBuffer(buf);
        content = decoded.text;
        encoding = decoded.encoding;
      } catch {
        content = null;
      }
      entries.push({ repoRel, wsRel });
      contentByWsPath.set(wsRel, content);
      if (encoding) {
        encodingByWsPath.set(wsRel, encoding);
      }
    }
    return { topLevel, entries, contentByWsPath, encodingByWsPath };
  } catch {
    return null;
  }
}

/** 读取 HEAD 版本文本（不存在/命令失败/含 NUL 二进制返回 null；异步防阻塞事件循环） */
async function readGitHeadTextOrNull(
  gitTopLevel: string,
  repoRel: string,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=false', 'show', `HEAD:${repoRel}`],
      { cwd: gitTopLevel, encoding: 'utf-8', timeout: 3000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
    );
    return stdout.includes('\u0000') ? null : stdout;
  } catch {
    return null;
  }
}

/** 路径归属比对键（Windows 盘符/路径不区分大小写；统一斜杠分隔） */
function pathClaimKey(absPath: string): string {
  const normalized = absPath.replace(/\\/g, '/');
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * 收集其他线程已登记的绝对路径集合（shell 对账归属排除用）
 * 并行会话的文件工具写前登记是同步先行的：文件内容变化前登记必已在场，
 * 本集合即「该文件已被并行会话认领」的判据；多工作区同仓场景按绝对路径比对，不按相对路径
 * @param threadId 当前线程 id（自身条目不计入）
 */
function collectOtherSessionClaimedAbsPaths(threadId: string): Set<string> {
  const claimed = new Set<string>();
  const collect = (entries: SnapshotEntry[]): void => {
    for (const entry of entries) {
      claimed.add(pathClaimKey(entry.absPath));
    }
  };
  for (const [otherThreadId, session] of sessionCache) {
    if (otherThreadId !== threadId) {
      collect(session.entries);
    }
  }
  // info store 兜底：上轮运行遗留的其他线程登记（未进内存缓存的线程）同样视为认领
  const store = readStore();
  for (const [otherThreadId, entries] of Object.entries(store.sessions)) {
    if (otherThreadId === threadId || sessionCache.has(otherThreadId)) {
      continue;
    }
    collect(entries);
  }
  return claimed;
}

/**
 * shell 命令前后脏状态对账：仅对内容实际变化且未被其他会话认领的文件登记快照
 * 命令前已 dirty → 以命令前内容为基线；命令后新 dirty → 以 HEAD 版本为基线；内容无变化跳过
 * 已被其他线程登记的文件归属那个会话的审阅队列，本会话跳过（防并行会话在途改动混入本会话审阅/回退范围）
 * 全程异步；登记批量落库（persistSession 移出循环，大脏集不再逐条全量写盘）
 * @param threadId 线程 id
 * @param root 工作区绝对路径
 * @param beforeState 命令执行前捕获（可为 null）
 * @param afterState 命令执行后捕获（可为 null）
 */
export async function recordShellWorkspaceSnapshots(
  threadId: string,
  root: string,
  beforeState: ShellGitDirtyState | null,
  afterState: ShellGitDirtyState | null,
): Promise<void> {
  const gitTopLevel = afterState?.topLevel ?? beforeState?.topLevel;
  if (!gitTopLevel) {
    return;
  }
  // info 合并条目（after 优先 before 补充，按 wsRel 去重保持顺序）
  const orderedEntries: Array<{ repoRel: string; wsRel: string }> = [];
  const seen = new Set<string>();
  for (const entry of [...(afterState?.entries ?? []), ...(beforeState?.entries ?? [])]) {
    if (seen.has(entry.wsRel)) {
      continue;
    }
    seen.add(entry.wsRel);
    orderedEntries.push(entry);
  }
  const session = getSession(threadId);
  // info 归属排除集：其他线程已登记的文件归并行会话审阅（空脏集不查表）
  const claimedByOtherSessions =
    orderedEntries.length > 0 ? collectOtherSessionClaimedAbsPaths(threadId) : new Set<string>();
  let changed = false;
  for (const entry of orderedEntries) {
    const previousContent = beforeState?.contentByWsPath.has(entry.wsRel)
      ? (beforeState.contentByWsPath.get(entry.wsRel) ?? null)
      : await readGitHeadTextOrNull(gitTopLevel, entry.repoRel);
    let nextContent: string | null = null;
    let encoding: TextEncoding | undefined = afterState?.encodingByWsPath.get(entry.wsRel);
    // info 复用命令后已读 buffer：脏集内容映射已有该文件时不再重复读盘
    if (afterState?.contentByWsPath.has(entry.wsRel)) {
      nextContent = afterState.contentByWsPath.get(entry.wsRel) ?? null;
    } else {
      try {
        // info 编码嗅探解码（对比域与基线一致，GBK 文件不再因解码差异误登记）
        const buf = await fs.readFile(path.resolve(root, entry.wsRel));
        const decoded = decodeTextBuffer(buf);
        nextContent = decoded.text;
        encoding = decoded.encoding;
      } catch {
        nextContent = null;
      }
    }
    if ((previousContent ?? null) === (nextContent ?? null)) {
      continue;
    }
    // info 按本线程工作区根解析（root 为调用方传入的线程根，不读全局「上次工作区」）
    const resolved = resolveWorkspaceAbs(entry.wsRel, root);
    if (!resolved) {
      continue;
    }
    // info 已被其他会话认领：并行会话文件工具写前已同步登记，本会话对账跳过不重复认领
    if (claimedByOtherSessions.has(pathClaimKey(resolved.absPath))) {
      continue;
    }
    registerSnapshot(
      session,
      entry.wsRel,
      resolved.absPath,
      previousContent,
      previousContent !== null,
      encoding ?? beforeState?.encodingByWsPath.get(entry.wsRel),
    );
    changed = true;
  }
  // info 有实际登记时一次性落库（避免循环内每条全量序列化写盘）
  if (changed) {
    await persistSession(threadId, session);
  }
}

/**
 * 无快照磁盘应用兜底（审阅卡在场但快照已清理的场景，如 keep/revert 后残留补丁）：
 * 以当前磁盘内容为基准应用补丁并写盘；补丁与磁盘不匹配（过期）时视同已应用放行，
 * 环境/IO 类错误仍诚实报错，不静默假成功
 * @param relPath 相对路径（从 chunk 头解析）
 * @param chunk unified diff 文本
 */
async function applyChunkToDiskFallback(
  relPath: string,
  chunk: string,
  root?: string,
): Promise<{ ok: boolean; error?: string }> {
  const resolved = resolveWorkspaceAbs(relPath, root);
  if (!resolved) {
    return { ok: false, error: 'no-workspace-or-outside' };
  }
  let diskText: string | null = null;
  let diskEncoding: TextEncoding | undefined;
  try {
    const buf = await fs.readFile(resolved.absPath);
    const decoded = decodeTextBuffer(buf);
    diskText = decoded.text;
    diskEncoding = decoded.encoding;
  } catch {
    diskText = null;
  }
  const applied = applyUnifiedDiff(diskText ?? '', chunk);
  if (!applied.ok || applied.content === undefined) {
    const err = applied.error ?? 'apply-failed';
    // info 过期补丁（无快照兜底路径）：补丁上下文与磁盘不匹配，视同已应用放行不阻塞面板
    if (isStalePatchError(err)) {
      return { ok: true };
    }
    return { ok: false, error: err };
  }
  // info 新文件补丁（--- /dev/null 头）+ 磁盘已存在：插顶式 hunk 会把新增行重复前置污染文件——
  // info 磁盘内容与补丁新增行一致 → 幂等成功；不一致 → 诚实报错，不写盘
  if (diskText !== null && /^---\s+\/dev\/null\s*$/m.test(chunk)) {
    const addedLines = chunk
      .split('\n')
      .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
      .map((l) => l.slice(1));
    const stripTrailingNl = (s: string): string => s.replace(/\n+$/, '');
    if (stripTrailingNl(diskText) === stripTrailingNl(addedLines.join('\n'))) {
      return { ok: true };
    }
    // info 新文件补丁 + 磁盘已存在不同内容：属过期（补丁与现状不匹配），视同已应用放行
    return { ok: true };
  }
  // info 幂等：磁盘已等于应用结果（变更已在盘上），不动盘直接成功
  if (diskText !== null && diskText === applied.content) {
    return { ok: true };
  }
  try {
    if (applied.content === '' && diskText === null) {
      // info 全删补丁 + 文件本不存在：删除语义（与快照路径一致，rm force 静默）
      await fs.rm(resolved.absPath, { force: true });
      return { ok: true };
    }
    await fs.mkdir(path.dirname(resolved.absPath), { recursive: true });
    writeTextFileAtomicSync(resolved.absPath, applied.content, diskEncoding ?? 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * 应用 diff chunk 到文件（渲染层 agent:applyDiffChunk / acceptFileHunk）
 * 语义：以快照原内容为基准应用 chunk → 写入目标文件 → 条目出 pending
 * accept 竞态守卫（register.ts accept 状态机）：应用前读磁盘当前内容——
 * 已等于预期结果（幂等接受）→ 不动盘只清除；仍等于基线（用户未动）→ 正常写入；
 * 两者皆非（审阅期文件被改动）或补丁上下文过期 → 视同已应用放行（不覆盖磁盘、清除 pending）；
 * 快照条目缺失（keep/revert 清理后残留补丁）→ 回退无快照磁盘应用
 * @param threadId 线程 id
 * @param relPath 相对路径
 * @param chunk unified diff 文本
 */
export async function applyChunkToWorkspace(
  threadId: string,
  relPath: string,
  chunk: string,
  root?: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = getSession(threadId);
  const entry = session.entries.find(
    (e) => e.relPath === relPath.replace(/\\/g, '/'),
  );
  if (!entry) {
    return applyChunkToDiskFallback(relPath, chunk, root);
  }
  const applied = applyUnifiedDiff(entry.previousContent, chunk);
  if (!applied.ok || applied.content === undefined) {
    const err = applied.error ?? 'apply-failed';
    // info 过期补丁（上下文/基线与文件当前状态不匹配）：agent 变更已在盘上或已被用户改写，
    // info 视同已应用放行并清除 pending，不再阻塞审阅面板
    if (isStalePatchError(err)) {
      applySnapshot(session, entry.relPath);
      await persistSession(threadId, session);
      return { ok: true };
    }
    return { ok: false, error: err };
  }
  // info accept 竞态守卫：磁盘内容分派（幂等接受 / 冲突保留 / 正常应用）
  let diskText: string | null = null;
  let diskEncoding: TextEncoding | undefined;
  try {
    const diskBuf = await fs.readFile(entry.absPath);
    const decoded = decodeTextBuffer(diskBuf);
    diskText = decoded.text;
    diskEncoding = decoded.encoding;
  } catch {
    diskText = null;
  }
  if (diskText !== null && diskText === applied.content) {
    applySnapshot(session, entry.relPath);
    await persistSession(threadId, session);
    return { ok: true };
  }
  const baseline = entry.previousContent ?? '';
  if (diskText !== null && diskText !== baseline) {
    // info 基线漂移（审阅期文件被改动）：属过期，保留磁盘现状不覆盖，清除 pending 放行
    applySnapshot(session, entry.relPath);
    await persistSession(threadId, session);
    return { ok: true };
  }
  // info 全删补丁（agent/命令删除文件的审阅卡）：应用语义为删除文件而非残留空文件；
  // 但磁盘文件仍在（agent 只是清空内容）→ 写空串，不 rm（删除与清空是两种变更）
  const isDeletion =
    applied.content === '' && !diskText && entry.previousExists && entry.previousContent;
  try {
    if (isDeletion) {
      await fs.rm(entry.absPath, { force: true });
    } else {
      await fs.mkdir(path.dirname(entry.absPath), { recursive: true });
      writeTextFileAtomicSync(
        entry.absPath,
        applied.content,
        entry.encoding ?? diskEncoding ?? 'utf8',
      );
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  applySnapshot(session, entry.relPath);
  await persistSession(threadId, session);
  return { ok: true };
}

/**
 * 单 hunk 接受（register.ts accept 状态机）：接受=确认保留的基线推进，从不写磁盘。
 * 磁盘已含全部变更（git diff 驱动审阅的常态）时逐 hunk 推进基线即可——写盘会把后续
 * hunk 的磁盘内容覆盖掉，随后逐个接受必然冲突；磁盘内容推进到与基线一致时清除条目。
 * @param threadId 线程 id
 * @param relPath 相对路径
 * @param chunk unified diff 文本（单个 hunk）
 */
export async function acceptFileHunkInWorkspace(
  threadId: string,
  relPath: string,
  chunk: string,
): Promise<{ ok: boolean; cleared?: boolean; error?: string }> {
  const session = getSession(threadId);
  const normalized = relPath.replace(/\\/g, '/');
  const entry = session.entries.find((e) => e.relPath === normalized);
  if (!entry) {
    return { ok: false, error: 'snapshot-not-found' };
  }
  const next = applyUnifiedDiff(entry.previousContent, chunk);
  if (!next.ok || next.content === undefined) {
    return { ok: false, error: next.error ?? 'apply-failed' };
  }
  let diskText: string | null = null;
  try {
    diskText = decodeTextBuffer(await fs.readFile(entry.absPath)).text;
  } catch {
    diskText = null;
  }
  if (diskText !== null && diskText === next.content) {
    // info 磁盘与推进后基线一致：全部变更已确认保留，清除条目（cleared 语义）
    applySnapshot(session, entry.relPath);
    await persistSession(threadId, session);
    return { ok: true, cleared: true };
  }
  // info 仅推进快照基线（nextBaseline），磁盘不动
  entry.previousContent = next.content;
  entry.previousExists = next.content !== null;
  await persistSession(threadId, session);
  return { ok: true, cleared: false };
}

/**
 * 单 hunk 撤销：逆补丁作用于当前磁盘内容（register.ts revert 状态机）
 * 成功后内容回到登记前原内容 → 条目清除；否则保留 pending（文件还残留其他变更）
 * @param threadId 线程 id
 * @param relPath 相对路径
 * @param inverseChunk 逆补丁（buildInverseUnifiedDiff 产出）
 */
export async function revertFileHunkInWorkspace(
  threadId: string,
  relPath: string,
  inverseChunk: string,
): Promise<{ ok: boolean; cleared?: boolean; error?: string }> {
  const session = getSession(threadId);
  const normalized = relPath.replace(/\\/g, '/');
  const entry = session.entries.find((e) => e.relPath === normalized);
  if (!entry) {
    return { ok: false, error: 'snapshot-not-found' };
  }
  let diskText: string | null = null;
  let diskEncoding: TextEncoding | undefined;
  try {
    const diskBuf = await fs.readFile(entry.absPath);
    const decoded = decodeTextBuffer(diskBuf);
    diskText = decoded.text;
    diskEncoding = decoded.encoding;
  } catch {
    diskText = null;
  }
  if (diskText === null) {
    // info 新建文件已被手动删除：磁盘状态即登记前状态（不存在），按撤销成功清除条目
    if (!entry.previousExists) {
      applySnapshot(session, entry.relPath);
      await persistSession(threadId, session);
      return { ok: true, cleared: true };
    }
    return { ok: false, error: 'file-not-found' };
  }
  const applied = applyUnifiedDiff(diskText, inverseChunk);
  if (!applied.ok || applied.content === undefined) {
    return { ok: false, error: applied.error ?? 'revert-failed' };
  }
  try {
    writeTextFileAtomicSync(
      entry.absPath,
      applied.content,
      entry.encoding ?? diskEncoding ?? 'utf8',
    );
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  // info 逆补丁结果回到登记前原内容 → 条目使命完成；新建文件回退到空 → 删除文件
  const cleared = (entry.previousContent ?? '') === applied.content;
  if (cleared) {
    if (!entry.previousExists && applied.content === '') {
      await fs.rm(entry.absPath, { force: true });
    }
    applySnapshot(session, entry.relPath);
    await persistSession(threadId, session);
  }
  return { ok: true, cleared };
}

/**
 * 回滚文件到快照原内容（渲染层 agent:revertFile / agent:revertLastTurn 单文件步骤）
 * @returns 是否实际回滚（无快照返回 reverted=false）
 */
export async function revertFileToSnapshot(
  threadId: string,
  relPath: string,
): Promise<{ ok: boolean; reverted: boolean; error?: string }> {
  const session = getSession(threadId);
  const normalized = relPath.replace(/\\/g, '/');
  const entry = session.entries.find((e) => e.relPath === normalized);
  if (!entry) {
    return { ok: true, reverted: false };
  }
  try {
    if (entry.previousExists && entry.previousContent !== null) {
      // info 按登记时嗅探的编码写回（GBK/UTF-16 文件撤销后不再被 utf-8 写坏）
      await fs.mkdir(path.dirname(entry.absPath), { recursive: true });
      writeTextFileAtomicSync(
        entry.absPath,
        entry.previousContent,
        entry.encoding ?? 'utf8',
      );
    } else {
      // info 本轮新建的文件：回滚=删除
      await fs.rm(entry.absPath, { force: true });
    }
  } catch (err) {
    return { ok: false, reverted: false, error: err instanceof Error ? err.message : String(err) };
  }
  applySnapshot(session, normalized);
  await persistSession(threadId, session);
  return { ok: true, reverted: true };
}

/**
 * 回滚整轮：全部条目依次写回原内容
 * @returns 实际回滚的文件数
 */
export async function revertAllToSnapshot(threadId: string): Promise<{
  ok: boolean;
  reverted: number;
  error?: string;
}> {
  const session = getSession(threadId);
  let reverted = 0;
  // info 逆序写回（Array.from(...).reverse()）：目录级联新建场景先删深层再删浅层
  for (const entry of [...session.entries].reverse()) {
    const r = await revertFileToSnapshot(threadId, entry.relPath);
    if (r.ok && r.reverted) {
      reverted += 1;
    } else if (!r.ok) {
      return { ok: false, reverted, error: r.error };
    }
  }
  return { ok: true, reverted };
}

/**
 * keep 语义：变更保留、快照清除（单文件或全部）
 */
export async function keepSnapshots(
  threadId: string,
  relPath?: string,
): Promise<void> {
  const session = getSession(threadId);
  if (relPath) {
    keepSnapshot(session, relPath);
  } else {
    session.entries = [];
  }
  await persistSession(threadId, session);
}

/**
 * 查询线程是否有可回滚快照（渲染层 agent:hasSnapshots）
 */
export function listSnapshotPaths(threadId: string): string[] {
  return getSession(threadId).entries.map((e) => e.relPath);
}

/**
 * 读取快照原内容（渲染层 agent:getFileSnapshot）
 */
export function getSnapshotPreviousContent(
  threadId: string,
  relPath: string,
): { hasSnapshot: boolean; previousContent: string | null } {
  const normalized = relPath.replace(/\\/g, '/');
  const entry = getSession(threadId).entries.find((e) => e.relPath === normalized);
  if (!entry) {
    return { hasSnapshot: false, previousContent: null };
  }
  return { hasSnapshot: true, previousContent: entry.previousContent };
}

/**
 * 种子快照（渲染层 agent:seedFileSnapshot：登记已知原内容）
 * 带 diff 时：逆补丁还原「变更前基线」作为 previousContent——
 * 直接拿当前内容当基线会让 revert 变成静默 no-op、accept 状态机基线错误。
 * 新文件（diff 头 --- /dev/null 或 new file mode）基线记 null；
 * 逆推失败返回 ok:false（不污染快照：错误基线会让 revert/accept 静默出错）。
 */
export async function seedSnapshot(
  threadId: string,
  relPath: string,
  content: string | null,
  diff?: string,
  root?: string,
): Promise<{ ok: boolean; seeded?: boolean; previousLength?: number; error?: string }> {
  const resolved = resolveWorkspaceAbs(relPath, root);
  if (!resolved) {
    return { ok: false, error: 'no-workspace-or-outside' };
  }
  let baseline = content;
  if (typeof diff === 'string' && diff.trim() && content !== null) {
    // info 新文件检测：/dev/null 头 + git new file mode 头（双口径）
    const isNewFile =
      /^---\s+\/dev\/null$/m.test(diff) || /^new file mode\s/m.test(diff);
    if (isNewFile) {
      baseline = null;
    } else {
      const inverse = buildInverseUnifiedDiff(diff);
      const reverted = applyUnifiedDiff(content, inverse);
      if (reverted.ok && reverted.content !== undefined) {
        baseline = reverted.content;
      } else {
        // info 逆推失败返回 ok:false（'apply-failed'/'reverse-failed'）：静默回落会把
        // 当前内容登记为基线，revert 变 no-op、accept 基线错误——不污染快照，渲染层提示重试
        aiLogger.warn(
          `[ide-agent] 种子快照逆推基线失败（拒绝登记）: ${relPath}: ${reverted.error ?? 'apply-failed'}`,
        );
        return {
          ok: false,
          error: reverted.error ?? 'apply-failed',
        };
      }
    }
  }
  const session = getSession(threadId);
  registerSnapshot(session, relPath, resolved.absPath, baseline, baseline !== null);
  await persistSession(threadId, session);
  return { ok: true, seeded: true, previousLength: baseline?.length ?? 0 };
}

/** 导出 diff 生成（ideChatService 的 patch_file 工具用） */
export { buildUnifiedDiff };

/** 清空线程快照（threads:delete 联动清理） */
export function clearThreadSnapshots(threadId: string): void {
  sessionCache.delete(threadId);
  const store = readStore();
  delete store.sessions[threadId];
  writeStore(store);
  aiLogger.info(`[ide-agent] 线程快照已清理: threadId=${threadId}`);
}
