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
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import {
  applySnapshot,
  applyUnifiedDiff,
  buildPendingPatches,
  buildUnifiedDiff,
  keepSnapshot,
  registerSnapshot,
  type PendingPatchView,
  type SnapshotEntry,
  type SnapshotSession,
} from './agentSnapshotCore';
import { readIdeWorkspaceRoot } from '../../../nodeServer/server/ideAsync/workspaceRpc';

/** 持久化快照形状（threadId → 会话条目） */
interface SnapshotStoreShape {
  sessions: Record<string, SnapshotEntry[]>;
}

/** 快照持久化（electron-store 单键；条目内容随 store 落盘） */
const snapshotStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-agent-snapshots',
});

/** 读取全量快照（缺省兜底） */
function readStore(): SnapshotStoreShape {
  const raw = snapshotStore.get(StoreStorageKey.IdeYunaAgentSnapshots) as
    | Partial<SnapshotStoreShape>
    | undefined;
  return { sessions: raw?.sessions ?? {} };
}

/** 写入全量快照 */
function writeStore(store: SnapshotStoreShape): void {
  snapshotStore.set(
    StoreStorageKey.IdeYunaAgentSnapshots,
    store as unknown as Record<string, unknown>,
  );
}

/** 清空快照存储与内存缓存（IDE 数据目录重置用） */
export function clearIdeAgentSnapshotStore(): void {
  sessionCache.clear();
  snapshotStore.delete(StoreStorageKey.IdeYunaAgentSnapshots);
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

/** 持久化线程登记表 */
function persistSession(threadId: string, session: SnapshotSession): void {
  const store = readStore();
  if (session.entries.length > 0) {
    store.sessions[threadId] = session.entries;
  } else {
    delete store.sessions[threadId];
  }
  writeStore(store);
}

/** 解析 relPath 为工作区内绝对路径（越界返回 null） */
function resolveWorkspaceAbs(relPath: string): { root: string; absPath: string } | null {
  const root = readIdeWorkspaceRoot();
  if (!root) {
    return null;
  }
  const normalized = relPath.replace(/\\/g, '/');
  const abs = path.resolve(root, normalized);
  const rootAbs = path.resolve(root);
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) {
    return null;
  }
  return { root: rootAbs, absPath: abs };
}

/** 读取文件文本（不存在返回 null） */
async function readFileOrNull(absPath: string): Promise<string | null> {
  try {
    return await fs.readFile(absPath, 'utf-8');
  } catch {
    return null;
  }
}

/** 快照登记结果 */
export interface SnapshotRegisterResult {
  ok: boolean;
  error?: string;
}

/**
 * 写文件前登记快照（首写为准）
 * @param threadId 线程 id
 * @param relPath 工作区相对路径
 * @returns 登记结果（无工作区/越界失败）
 */
export async function registerSnapshotBeforeWrite(
  threadId: string,
  relPath: string,
): Promise<SnapshotRegisterResult> {
  const resolved = resolveWorkspaceAbs(relPath);
  if (!resolved) {
    return { ok: false, error: 'no-workspace-or-outside' };
  }
  const previous = await readFileOrNull(resolved.absPath);
  const session = getSession(threadId);
  registerSnapshot(session, relPath, resolved.absPath, previous, previous !== null);
  persistSession(threadId, session);
  return { ok: true };
}

/**
 * agent 轮次收尾：从快照生成 pendingAgentPatches
 * @param threadId 线程 id
 */
export async function buildPendingPatchesForThread(threadId: string): Promise<PendingPatchView[]> {
  const session = getSession(threadId);
  return buildPendingPatches(session.entries, async (entry) =>
    readFileOrNull(entry.absPath),
  );
}

/** shell git 脏状态（对齐 Async captureBashGitDirtyState 形状） */
export interface ShellGitDirtyState {
  /** 仓库根绝对路径（可能位于工作区之外） */
  topLevel: string;
  /** 脏文件条目（repo 相对 + 工作区相对） */
  entries: Array<{ repoRel: string; wsRel: string }>;
  /** 工作区相对路径 → 当前文件内容（不存在为 null） */
  contentByWsPath: Map<string, string | null>;
}

/**
 * repo 相对路径 → 工作区相对路径（对齐 Async gitService.workspaceRelativeFromRepoRelative）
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
  // info 用 path.relative 结果判界（对齐 Async isPathInsideRoot）：startsWith 字符串判界在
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

/**
 * 捕获 shell git 脏状态（非 git 仓库/命令失败返回 null，快照钩子静默跳过）
 * rename/copy 条目在 -z 下占两段且顺序反转（新路径在前），两个路径均产出条目（对齐 Async）
 * 全程异步（对齐 Async execFileAsync）：同步 git 子进程在大仓库会冻结主进程事件循环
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
      ['-c', 'core.quotepath=false', 'status', '--porcelain=v1', '-z'],
      { cwd: root, encoding: 'utf-8', timeout: 3000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
    );
    // info -z 以 NUL 分段；rename/copy 占两段（新路径在前），两段均产出条目
    const segments = output.split('\0');
    const repoRels: string[] = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.length < 4 || seg[2] !== ' ') {
        continue;
      }
      const xy = seg.slice(0, 2);
      repoRels.push(decodeGitPorcelainPath(seg.slice(3)));
      if (xy.includes('R') || xy.includes('C')) {
        const origin = segments[i + 1];
        if (origin) {
          repoRels.push(decodeGitPorcelainPath(origin));
        }
        i += 1;
      }
    }
    const entries: Array<{ repoRel: string; wsRel: string }> = [];
    const contentByWsPath = new Map<string, string | null>();
    for (const repoRel of repoRels) {
      if (!repoRel) {
        continue;
      }
      const wsRel = workspaceRelativeFromRepoRelative(repoRel, root, topLevel);
      if (!wsRel || contentByWsPath.has(wsRel)) {
        continue;
      }
      entries.push({ repoRel, wsRel });
      let content: string | null = null;
      try {
        content = await fs.readFile(path.resolve(root, wsRel), 'utf-8');
      } catch {
        content = null;
      }
      contentByWsPath.set(wsRel, content);
    }
    return { topLevel, entries, contentByWsPath };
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

/**
 * shell 命令前后脏状态对账：仅对内容实际变化的文件登记快照（对齐 Async recordBashWorkspaceSnapshots）
 * 命令前已 dirty → 以命令前内容为基线；命令后新 dirty → 以 HEAD 版本为基线；内容无变化跳过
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
  let changed = false;
  for (const entry of orderedEntries) {
    const previousContent = beforeState?.contentByWsPath.has(entry.wsRel)
      ? (beforeState.contentByWsPath.get(entry.wsRel) ?? null)
      : await readGitHeadTextOrNull(gitTopLevel, entry.repoRel);
    let nextContent: string | null = null;
    try {
      nextContent = await fs.readFile(path.resolve(root, entry.wsRel), 'utf-8');
    } catch {
      nextContent = null;
    }
    if ((previousContent ?? null) === (nextContent ?? null)) {
      continue;
    }
    const resolved = resolveWorkspaceAbs(entry.wsRel);
    if (!resolved) {
      continue;
    }
    registerSnapshot(session, entry.wsRel, resolved.absPath, previousContent, previousContent !== null);
    changed = true;
  }
  // info 有实际登记时一次性落库（避免循环内每条全量序列化写盘）
  if (changed) {
    persistSession(threadId, session);
  }
}

/**
 * 应用 diff chunk 到文件（渲染层 agent:applyDiffChunk）
 * 语义：以快照原内容为基准应用 chunk → 写入目标文件 → 条目出 pending
 * @param threadId 线程 id
 * @param relPath 相对路径
 * @param chunk unified diff 文本
 */
export async function applyChunkToWorkspace(
  threadId: string,
  relPath: string,
  chunk: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = getSession(threadId);
  const entry = session.entries.find(
    (e) => e.relPath === relPath.replace(/\\/g, '/'),
  );
  if (!entry) {
    return { ok: false, error: 'snapshot-not-found' };
  }
  const applied = applyUnifiedDiff(entry.previousContent, chunk);
  if (!applied.ok || applied.content === undefined) {
    return { ok: false, error: applied.error ?? 'apply-failed' };
  }
  try {
    // info 全删补丁（agent/命令删除文件的审阅卡）：应用语义为删除文件而非残留空文件，
    // 与 agent 实际变更保持一致；revert 仍可经 revertFileToSnapshot 恢复原内容
    if (
      applied.content === '' &&
      entry.previousExists &&
      entry.previousContent
    ) {
      await fs.rm(entry.absPath, { force: true });
    } else {
      await fs.mkdir(path.dirname(entry.absPath), { recursive: true });
      await fs.writeFile(entry.absPath, applied.content, 'utf-8');
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  applySnapshot(session, entry.relPath);
  persistSession(threadId, session);
  return { ok: true };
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
      await fs.mkdir(path.dirname(entry.absPath), { recursive: true });
      await fs.writeFile(entry.absPath, entry.previousContent, 'utf-8');
    } else {
      // info 本轮新建的文件：回滚=删除
      await fs.rm(entry.absPath, { force: true });
    }
  } catch (err) {
    return { ok: false, reverted: false, error: err instanceof Error ? err.message : String(err) };
  }
  applySnapshot(session, normalized);
  persistSession(threadId, session);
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
  for (const entry of [...session.entries]) {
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
  persistSession(threadId, session);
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
 * 种子快照（渲染层 agent:seedFileSnapshot：手动登记一份已知原内容）
 */
export async function seedSnapshot(
  threadId: string,
  relPath: string,
  content: string | null,
): Promise<{ ok: boolean; seeded?: boolean; error?: string }> {
  const resolved = resolveWorkspaceAbs(relPath);
  if (!resolved) {
    return { ok: false, error: 'no-workspace-or-outside' };
  }
  const session = getSession(threadId);
  registerSnapshot(session, relPath, resolved.absPath, content, content !== null);
  persistSession(threadId, session);
  return { ok: true, seeded: true };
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
