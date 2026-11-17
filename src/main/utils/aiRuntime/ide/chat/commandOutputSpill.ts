/**
 * commandOutputSpill — 命令输出溢出落盘（会话内 artifact 编号 + 超限头尾采样）。
 * 长输出（构建/测试日志）超出返回预算时头部被截断丢弃，模型拿不到早期错误上下文；
 * 本模块把完整输出同步落盘到工作区日志目录，超阈值保留并提示路径（模型可 read/grep），
 * 未超阈值即删（不堆积）。文件位于工作区内保证模型读取白名单可达。
 *
 * 落盘文件名采用会话内单调编号 `<id>.<type>.log`：编号由扫描既有文件求 max + 1 得到，
 * 恢复（resume）不会覆盖旧文件。单文件超过 16MiB 上限时保留头窗口加滚动尾部，
 * 中间以截断提示连接，裁剪字节数经 elidedBytes 上报。
 */

import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as nodePath from 'node:path';
import {
  DEFAULT_ARTIFACT_CAPPING,
  createArtifactIdAllocator,
  parseArtifactFileName,
  readCappedArtifactFile,
  sanitizeArtifactToolType,
  type ArtifactIdAllocator,
} from './artifactOverflowCore';
import { createInMemoryShellSpillWriter } from './inMemoryArtifactSpill';

/** 溢出判定阈值（字节）：与返回文本截断预算（COMMAND_MAX_OUTPUT_CHARS=100k）一致，字节口径略保守 */
export const SHELL_SPILL_THRESHOLD_BYTES = 100_000;

/** 日志目录（工作区相对路径；.yuna 为工作区元数据目录，不进 git 快照） */
export const SHELL_SPILL_REL_DIR = '.yuna/shell-output';

/** 历史日志保留上限（个）+ 有效期（毫秒），finalize 时顺带清理 */
const SHELL_SPILL_KEEP_COUNT = 50;
const SHELL_SPILL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 溢出落盘写入器（懒创建：首个 chunk 到达才建文件，短输出零落盘开销） */
export interface ShellOutputSpillWriter {
  /** 追加原始字节块（stdout/stderr 合并按到达顺序） */
  append(chunk: Buffer): void;
  /** 结束写入并判定：超阈值保留返回 spilled=true；未超删除文件 */
  finalize(): {
    spilled: boolean;
    logRelPath: string;
    totalBytes: number;
    elidedBytes: number;
    /** true 表示产物保存在内存而非落盘 */
    inMemory?: boolean;
  };
}

/** 每个工作区日志目录共享一个编号分配器（进程内缓存，避免每次新建重复扫描目录） */
const allocatorByDir = new Map<string, ArtifactIdAllocator>();

/** 取（或创建）指定目录的编号分配器 */
function allocatorForDir(dir: string): ArtifactIdAllocator {
  let allocator = allocatorByDir.get(dir);
  if (!allocator) {
    allocator = createArtifactIdAllocator(dir);
    allocatorByDir.set(dir, allocator);
  }
  return allocator;
}

/**
 * 创建溢出写入器：有工作区时落盘（格式不变）；无工作区但会话已知时写内存产物，
 * 由 artifact://<编号> 回读；两者都缺失时返回 null（调用方跳过保留）。
 */
export function createShellOutputSpillWriter(
  workspaceRoot: string | undefined,
  sessionId?: string,
): ShellOutputSpillWriter | null {
  if (!workspaceRoot) {
    if (!sessionId) {
      return null;
    }
    return createInMemoryShellSpillWriter({
      sessionId,
      thresholdBytes: SHELL_SPILL_THRESHOLD_BYTES,
      capping: DEFAULT_ARTIFACT_CAPPING,
    });
  }
  const dir = nodePath.join(workspaceRoot, SHELL_SPILL_REL_DIR);
  // info 会话内单调编号：扫描既有 <id>.<type>.log 求最大编号 + 1（恢复时不覆盖旧文件）
  const id = allocatorForDir(dir).reserveSync();
  const fileName = `${id}.${sanitizeArtifactToolType('shell')}.log`;
  const logPath = nodePath.join(dir, fileName);
  const logRelPath = `${SHELL_SPILL_REL_DIR}/${fileName}`;
  let created = false;
  let totalBytes = 0;
  return {
    append(chunk: Buffer): void {
      totalBytes += chunk.length;
      if (!created) {
        // info 同步追加（chunk 级开销可忽略，规避 WriteStream 异步 open 的目录时序坑）；目录懒创建
        mkdirSync(nodePath.dirname(logPath), { recursive: true });
        created = true;
      }
      appendFileSync(logPath, chunk);
    },
    finalize(): {
      spilled: boolean;
      logRelPath: string;
      totalBytes: number;
      elidedBytes: number;
      inMemory?: boolean;
    } {
      let size = 0;
      try {
        size = statSync(logPath).size;
      } catch {
        size = totalBytes;
      }
      const spilled = size > SHELL_SPILL_THRESHOLD_BYTES;
      if (!spilled) {
        // info 未溢出即删，零残留
        if (created) {
          rmSync(logPath, { force: true });
        }
        return { spilled: false, logRelPath, totalBytes: size, elidedBytes: 0 };
      }
      let elidedBytes = 0;
      if (DEFAULT_ARTIFACT_CAPPING.maxBytes > 0 && size > DEFAULT_ARTIFACT_CAPPING.maxBytes) {
        // info 超上限：保留头窗口 + 滚动尾部，中间插入截断提示，并上报被裁字节
        const capped = readCappedArtifactFile(logPath);
        writeFileSync(logPath, capped.buffer);
        elidedBytes = capped.elidedBytes;
      }
      // info 顺带清理历史日志（同步小目录遍历，开销可忽略）
      pruneShellSpillLogs(workspaceRoot);
      return { spilled: true, logRelPath, totalBytes: size, elidedBytes };
    },
  };
}

/** 清理历史溢出日志：删除超期文件，超出保留上限时按修改时间删最旧（单遍同步，目录小开销可忽略） */
function pruneShellSpillLogs(workspaceRoot: string): void {
  const dir = nodePath.join(workspaceRoot, SHELL_SPILL_REL_DIR);
  const now = Date.now();
  const items: Array<{ full: string; mtimeMs: number }> = [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    // info 仅清理本模块产出的编号命名文件
    if (parseArtifactFileName(name) === null) {
      continue;
    }
    const full = nodePath.join(dir, name);
    try {
      items.push({ full, mtimeMs: statSync(full).mtimeMs });
    } catch {
      // info 单个文件 stat 失败跳过
    }
  }
  const removals: string[] = [];
  const kept: typeof items = [];
  for (const item of items) {
    if (now - item.mtimeMs > SHELL_SPILL_MAX_AGE_MS) {
      removals.push(item.full);
    } else {
      kept.push(item);
    }
  }
  if (kept.length > SHELL_SPILL_KEEP_COUNT) {
    kept.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const item of kept.slice(SHELL_SPILL_KEEP_COUNT)) {
      removals.push(item.full);
    }
  }
  for (const full of removals) {
    try {
      rmSync(full, { force: true });
    } catch {
      // info 单个删除失败跳过
    }
  }
}
