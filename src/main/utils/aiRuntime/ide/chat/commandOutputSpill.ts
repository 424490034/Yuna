/**
 * commandOutputSpill — 命令输出溢出落盘
 * 长输出（构建/测试日志）超出返回预算时头部被截断丢弃，模型拿不到早期错误上下文；
 * 本模块把完整输出同步落盘到工作区日志目录，超阈值保留并提示路径（模型可 read/grep），
 * 未超阈值即删（不堆积）。文件位于工作区内保证模型读取白名单可达。
 */

import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import * as nodePath from 'node:path';

/** 溢出判定阈值（字节）：与返回文本截断预算（COMMAND_MAX_OUTPUT_CHARS=100k）对齐，字节口径略保守 */
export const SHELL_SPILL_THRESHOLD_BYTES = 100_000;

/** 日志目录（工作区相对路径；.yuna 为工作区元数据目录，不进 git 快照） */
export const SHELL_SPILL_REL_DIR = '.yuna/shell-output';

/** 历史日志保留上限（个）+ 有效期（毫秒），finalize 时顺带清理 */
const SHELL_SPILL_KEEP_COUNT = 50;
const SHELL_SPILL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 溢出落盘写入器（懒创建：首个 chunk 到达才建文件，短输出零落盘开销） */
export interface ShellOutputSpillWriter {
  /** 追加原始字节块（stdout/stderr 合并按到达顺序，对齐 omp 合并流语义） */
  append(chunk: Buffer): void;
  /** 结束写入并判定：超阈值保留返回 spilled=true；未超删除文件 */
  finalize(): { spilled: boolean; logRelPath: string; totalBytes: number };
}

/** 创建落盘写入器（workspaceRoot 缺失时返回 null，调用方跳过落盘） */
export function createShellOutputSpillWriter(workspaceRoot: string | undefined): ShellOutputSpillWriter | null {
  if (!workspaceRoot) {
    return null;
  }
  const logPath = nodePath.join(
    workspaceRoot,
    SHELL_SPILL_REL_DIR,
    `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.log`,
  );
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
    finalize(): { spilled: boolean; logRelPath: string; totalBytes: number } {
      const result = {
        spilled: totalBytes > SHELL_SPILL_THRESHOLD_BYTES,
        logRelPath: `${SHELL_SPILL_REL_DIR}/${nodePath.basename(logPath)}`,
        totalBytes,
      };
      if (result.spilled) {
        // info 顺带清理历史日志（同步小目录遍历，开销可忽略）
        pruneShellSpillLogs(workspaceRoot);
      } else if (created) {
        // info 未溢出即删，零残留
        rmSync(logPath, { force: true });
      }
      return result;
    },
  };
}

/** 清理历史溢出日志：删除超期文件，超出保留上限时按修改时间删最旧（单遍同步，目录小开销可忽略） */
function pruneShellSpillLogs(workspaceRoot: string): void {
  const dir = nodePath.join(workspaceRoot, SHELL_SPILL_REL_DIR);
  const now = Date.now();
  const items: Array<{ full: string; mtimeMs: number }> = [];
  for (const name of readdirSync(dir)) {
    if (!name.startsWith('cmd-') || !name.endsWith('.log')) {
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
