/**
 * commandOutputSpill — 命令输出溢出落盘到会话 local:// 根。
 *
 * 长输出（构建/测试日志）超出返回预算时头部被截断丢弃，模型拿不到早期错误上下文；
 * 本模块把完整输出写入会话 local:// 根，超阈值保留并以 `local://<N>.log` 提示
 *（模型可 read/grep 回读），未超阈值即删（不堆积）。
 *
 * 文件名采用会话内单调编号 `<N>.log`：编号由扫描既有 `<N>.log` 求 max + 1，
 * 并以排他创建认领，恢复（resume）不会覆盖旧文件，模型写的同名文件也不会被覆盖。
 * 单文件超过 16MiB 上限时保留头窗口加滚动尾部，中间以截断提示连接，
 * 裁剪字节数经 elidedBytes 上报。
 */

import { appendFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as nodePath from 'node:path';
import {
  DEFAULT_ARTIFACT_CAPPING,
  readCappedArtifactFile,
} from './artifactOverflowCore';
import { resolveLocalRoot, type IdeLocalProtocolOptions } from './ideLocalUrlCore';
import {
  createLocalSpillAllocator,
  spillUrl,
  type LocalSpillAllocator,
} from './localSpillCore';

/** 溢出判定阈值（字节）：与返回文本截断预算（COMMAND_MAX_OUTPUT_CHARS=100k）一致，字节口径略保守 */
export const SHELL_SPILL_THRESHOLD_BYTES = 100_000;

/** 溢出写入器创建选项 */
export interface CreateShellOutputSpillWriterOptions {
  /** 稳定会话 id（local:// 根派生源；缺失时不保留溢出） */
  sessionId?: string;
  /** 会话工件目录（local:// 根首选父目录；缺省退临时短根） */
  artifactsDir?: string;
  /** 显式 local:// 根覆盖（测试注入） */
  localRootOverride?: string;
}

/** 溢出写入结果（未保留时 logRelPath 为空串） */
export interface ShellOutputSpillResult {
  /** 是否超阈值保留 */
  spilled: boolean;
  /** 回读位置（`local://<id>.log`；未保留时为空串） */
  logRelPath: string;
  /** 累计输出字节数 */
  totalBytes: number;
  /** 被裁掉的字节数 */
  elidedBytes: number;
  /** 兼容字段：产物恒落 local:// 根，不再有内存产物分支 */
  inMemory?: boolean;
}

/** 溢出落盘写入器（懒创建：首个 chunk 到达才认领编号并建文件，短输出零落盘开销） */
export interface ShellOutputSpillWriter {
  /** 追加原始字节块（stdout/stderr 合并按到达顺序） */
  append(chunk: Buffer): void;
  /** 结束写入并判定：超阈值保留返回 spilled=true；未超删除文件 */
  finalize(): ShellOutputSpillResult;
}

/** 每个 local:// 根共享一个编号分配器（父子会话同根即同一编号空间） */
const allocatorByRoot = new Map<string, LocalSpillAllocator>();

/** 取（或创建）指定根的编号分配器 */
function allocatorForRoot(root: string): LocalSpillAllocator {
  let allocator = allocatorByRoot.get(root);
  if (!allocator) {
    allocator = createLocalSpillAllocator(root);
    allocatorByRoot.set(root, allocator);
  }
  return allocator;
}

/**
 * 创建溢出写入器：新产物统一写入会话 local:// 根，回读地址 `local://<N>.log`。
 * 无会话 id 时返回 null（无 local:// 根，调用方跳过保留）。
 * @param options 会话身份与可选根覆盖
 * @returns 写入器；无会话 null
 */
export function createShellOutputSpillWriter(
  options?: CreateShellOutputSpillWriterOptions,
): ShellOutputSpillWriter | null {
  const sessionId = options?.sessionId;
  if (!sessionId) {
    return null;
  }
  const localOptions: IdeLocalProtocolOptions = {
    sessionId,
    ...(options?.artifactsDir ? { artifactsDir: options.artifactsDir } : {}),
    ...(options?.localRootOverride ? { overrideRoot: options.localRootOverride } : {}),
  };
  const root = nodePath.resolve(resolveLocalRoot(localOptions));
  const allocator = allocatorForRoot(root);
  // info 首个 chunk 到达才认领编号并建文件（短输出零落盘开销）
  let id = '';
  let logPath = '';
  let created = false;
  let totalBytes = 0;
  return {
    append(chunk: Buffer): void {
      totalBytes += chunk.length;
      if (chunk.length === 0) {
        return;
      }
      if (!created) {
        const reserved = allocator.reserve();
        id = reserved.id;
        logPath = reserved.path;
        created = true;
      }
      appendFileSync(logPath, chunk);
    },
    finalize(): ShellOutputSpillResult {
      if (!created) {
        return { spilled: false, logRelPath: '', totalBytes: 0, elidedBytes: 0 };
      }
      let size = 0;
      try {
        size = statSync(logPath).size;
      } catch {
        size = totalBytes;
      }
      const spilled = size > SHELL_SPILL_THRESHOLD_BYTES;
      if (!spilled) {
        // info 未溢出即删，零残留
        rmSync(logPath, { force: true });
        return { spilled: false, logRelPath: '', totalBytes: size, elidedBytes: 0 };
      }
      let elidedBytes = 0;
      if (DEFAULT_ARTIFACT_CAPPING.maxBytes > 0 && size > DEFAULT_ARTIFACT_CAPPING.maxBytes) {
        // info 超上限：保留头窗口 + 滚动尾部，中间插入截断提示，并上报被裁字节
        const capped = readCappedArtifactFile(logPath);
        writeFileSync(logPath, capped.buffer);
        elidedBytes = capped.elidedBytes;
      }
      return { spilled: true, logRelPath: spillUrl(id), totalBytes: size, elidedBytes };
    },
  };
}
