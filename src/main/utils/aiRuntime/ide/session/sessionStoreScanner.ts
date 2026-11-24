/**
 * 会话存储扫描（磁盘文件发现 → 头部元信息）
 *
 * 口径：
 * - 只扫描 `<root>/<workspaceKey>/<threadId>.jsonl` 两层结构；
 * - 符号链接桶按真实路径去重并禁止越出根目录；
 * - 损坏 header 只降级该会话，不影响其余会话列举。
 */

import type { Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { parseHeaderLineSafe } from './sessionJsonlCore';
import { warnDamagedSessionHeader } from './sessionPersistenceWarnCore';
import type { ReloadedSessionMeta } from './sessionReloadCore';

/** 扫描到的会话文件 */
export interface ScannedSessionFile {
  /** 线程 id */
  threadId: string;
  /** 文件绝对路径 */
  file: string;
  /** 文件体积 */
  sizeBytes: number;
  /** 最近修改时间 */
  updatedAt: number;
  /** 是否活跃 */
  active: boolean;
  /** 重启后可读的元信息 */
  meta: ReloadedSessionMeta;
}

/** 读取文件头行（最多 512 字节） */
async function readHeaderLine(file: string): Promise<string> {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(512);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead).toString('utf-8').split('\n')[0] ?? '';
  } finally {
    await handle.close();
  }
}

/** 解析真实路径（不可解析时回落绝对路径解析，供去重键兜底） */
async function realpathOrResolve(target: string): Promise<string> {
  try {
    return await fs.realpath(target);
  } catch {
    return path.resolve(target);
  }
}

/** 判定子路径真实路径是否位于根真实路径内（相等视为不在内） */
function isInsideRoot(rootReal: string, childReal: string): boolean {
  const rel = path.relative(rootReal, childReal);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * 枚举会话文件
 *
 * 符号链接口径：
 * - 桶级（workspaceKey）：目录链接按 realpath 跟随，同一真实目录只扫一次；
 *   真实路径越出根（指向根外）即跳过，防符号链接导致越界列举；
 * - 文件级（转录）：符号链接转录正常发现（不因 isFile 失败漏掉），
 *   同一物理文件经多个路径可达时按 realpath 只保留首个。
 */
async function listSessionFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  let workspaces: Dirent[];
  try {
    workspaces = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return files;
  }
  // 根真实路径：越界判定与去重的基准
  const rootReal = await realpathOrResolve(root);
  // 已扫描桶的真实路径集合（别名桶去重）
  const seenBuckets = new Set<string>();
  // 已接受文件的真实路径集合（别名转录去重）
  const seenFiles = new Set<string>();
  for (const workspace of workspaces) {
    // 目录与目录符号链接均为合法桶；其余类型跳过
    if (!workspace.isDirectory() && !workspace.isSymbolicLink()) continue;
    const dir = path.join(root, workspace.name);
    // 桶真实路径：不可解析（悬空）或越出根即跳过
    let bucketReal: string;
    try {
      bucketReal = await fs.realpath(dir);
    } catch {
      continue;
    }
    if (!isInsideRoot(rootReal, bucketReal)) continue;
    // 同一真实目录已被扫描（桶别名）即跳过
    if (seenBuckets.has(bucketReal)) continue;
    seenBuckets.add(bucketReal);
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      // 普通文件与文件符号链接均为合法转录
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      if (!entry.name.endsWith('.jsonl')) continue;
      const file = path.join(dir, entry.name);
      // 同一物理文件（含符号链接别名）只保留首个路径
      const fileReal = await realpathOrResolve(file);
      if (seenFiles.has(fileReal)) continue;
      seenFiles.add(fileReal);
      files.push(file);
    }
  }
  return files;
}

/**
 * 扫描会话存储
 *
 * @param root 存储根
 * @param isActive 活跃判定
 * @returns 扫描结果
 */
export async function scanSessionStore(
  root: string,
  isActive: (threadId: string) => boolean = () => false,
): Promise<ScannedSessionFile[]> {
  const files = await listSessionFiles(root);
  const scanned: ScannedSessionFile[] = [];
  for (const file of files) {
    let stat: { size: number; mtimeMs: number };
    try {
      stat = await fs.stat(file);
    } catch {
      continue;
    }
    const fallbackId = path.basename(file, '.jsonl');
    let header: ReturnType<typeof parseHeaderLineSafe> | undefined;
    try {
      header = parseHeaderLineSafe(await readHeaderLine(file));
    } catch {
      // info 头部读取失败：该会话按文件名回落，不影响其余会话列举
      header = undefined;
    }
    if (header?.damaged) {
      warnDamagedSessionHeader({ file, reason: 'invalid-header' });
    }
    const threadId = header?.threadId || fallbackId;
    const updatedAt = stat.mtimeMs;
    scanned.push({
      threadId,
      file,
      sizeBytes: stat.size,
      updatedAt,
      active: isActive(threadId),
      meta: {
        sessionId: threadId,
        threadId,
        // info 损坏 header 不提供标题（与解析失败时的缺省口径一致）
        title: header && !header.damaged ? header.title : undefined,
        lastActiveAt: updatedAt,
        sizeBytes: stat.size,
      },
    });
  }
  return scanned;
}
