/**
 * 会话文件维护（磁盘扫描 → GC 判定 → 续跑规划）
 *
 * 口径：
 * - 只扫描 `<root>/<workspaceKey>/<threadId>.jsonl` 两层结构；
 * - 活跃由调用方注入（有在途写入的线程一律保留）；
 * - 续跑规划与 GC 同源扫描，避免两次遍历；删除前可 dry-run。
 */

import type { Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { parseHeaderLine } from './sessionJsonlCore';
import { resolveSessionGc, type SessionGcResult } from './sessionGcCore';
import { planSessionResume, type ReloadedSessionMeta, type SessionResumePlan } from './sessionReloadCore';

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

/** 维护选项 */
export interface SessionMaintenanceOptions {
  /** 会话存储根 */
  root: string;
  /** 活跃判定 */
  isActive?: (threadId: string) => boolean;
  /** 当前时间 */
  now?: number;
  /** 仅演练 */
  dryRun?: boolean;
  /** 体积阈值 */
  maxSizeBytes?: number;
  /** 年龄阈值 */
  maxAgeMs?: number;
  /** 续跑活跃窗口 */
  resumeWindowMs?: number;
}

/** 维护结论 */
export interface SessionMaintenanceResult {
  /** 扫描结果 */
  scanned: ScannedSessionFile[];
  /** GC 结论 */
  gc: SessionGcResult;
  /** 续跑规划 */
  resume: SessionResumePlan;
  /** 实际删除的线程 id */
  removed: string[];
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

/** 枚举会话文件 */
async function listSessionFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  let workspaces: Dirent[];
  try {
    workspaces = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue;
    const dir = path.join(root, workspace.name);
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(path.join(dir, entry.name));
      }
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
    let header: ReturnType<typeof parseHeaderLine> | undefined;
    try {
      header = parseHeaderLine(await readHeaderLine(file));
    } catch {
      header = undefined;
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
        title: header?.title,
        lastActiveAt: updatedAt,
        sizeBytes: stat.size,
      },
    });
  }
  return scanned;
}

/**
 * 执行会话文件维护
 *
 * @param options 维护选项
 * @returns 维护结论
 */
export async function runSessionMaintenance(
  options: SessionMaintenanceOptions,
): Promise<SessionMaintenanceResult> {
  const now = options.now ?? Date.now();
  const scanned = await scanSessionStore(options.root, options.isActive);

  const gc = resolveSessionGc({
    candidates: scanned.map((item) => ({
      id: item.threadId,
      sizeBytes: item.sizeBytes,
      updatedAt: item.updatedAt,
      active: item.active,
    })),
    ...(options.maxSizeBytes !== undefined ? { maxSizeBytes: options.maxSizeBytes } : {}),
    ...(options.maxAgeMs !== undefined ? { maxAgeMs: options.maxAgeMs } : {}),
    now,
    dryRun: options.dryRun === true,
  });

  const resume = planSessionResume(
    scanned.map((item) => item.meta),
    {
      now,
      ...(options.resumeWindowMs !== undefined ? { windowMs: options.resumeWindowMs } : {}),
    },
  );

  const removed: string[] = [];
  if (options.dryRun !== true) {
    const byId = new Map(scanned.map((item) => [item.threadId, item.file]));
    for (const id of gc.removable) {
      const file = byId.get(id);
      if (!file) continue;
      try {
        await fs.rm(file, { force: true });
        removed.push(id);
      } catch {
        // 删除失败留待下次维护
      }
    }
  }

  return { scanned, gc, resume, removed };
}
