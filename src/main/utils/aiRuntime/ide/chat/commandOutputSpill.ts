/**
 * commandOutputSpill — 命令输出溢出落盘到会话 local:// 根。
 *
 * 长输出（构建/测试日志）超出返回预算时头部被截断丢弃，模型拿不到早期错误上下文；
 * 本模块把完整输出写入会话 local:// 根，超阈值保留并以 `local://<N>.log` 提示
 *（模型可 read/grep 回读），未超阈值即删（不堆积）。
 *
 * 落盘策略：阈值前只在内存保留小型前缀（不建文件、不产生 IO）；
 * 超过阈值才认领编号并用异步写流持续追加，写入按 64KiB 合并，避免每个
 * 输出分块都触发一次同步系统调用。finalize 返回同步结果供既有调用点使用，
 * 文件冲刷与 >16MiB 头尾裁剪在后台完成，需要确定完成时使用 finalizeAsync。
 *
 * 文件名采用会话内单调编号 `<N>.log`：编号由扫描既有 `<N>.log` 求 max + 1，
 * 并以排他创建认领，恢复（resume）不会覆盖旧文件，模型写的同名文件也不会被覆盖。
 */

import { createWriteStream, statSync } from 'node:fs';
import type { WriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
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

/** 写入合并块大小（字节）：小于该值的连续输出先合并再一次交给写流 */
export const SHELL_SPILL_WRITE_CHUNK_BYTES = 64 * 1024;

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

/** 溢出落盘写入器（懒创建：累计输出超过阈值才认领编号并建文件） */
export interface ShellOutputSpillWriter {
  /** 追加原始字节块（stdout/stderr 合并按到达顺序） */
  append(chunk: Buffer): void;
  /** 结束写入并返回同步结果；超阈值后台继续冲刷与裁剪 */
  finalize(): ShellOutputSpillResult;
  /** 结束写入并等待文件冲刷/裁剪完成后的最终结果 */
  finalizeAsync(): Promise<ShellOutputSpillResult>;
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
  // info 阈值前的内存前缀（不建文件，短命令零落盘开销）
  let prefixChunks: Buffer[] = [];
  let prefixBytes = 0;
  // info 编号/文件/写流（首次超阈值才创建）
  let id = '';
  let logPath = '';
  let created = false;
  let stream: WriteStream | undefined;
  // info 写合并缓冲（减少每 chunk 一次系统调用）
  let writeChunks: Buffer[] = [];
  let writeBytes = 0;
  // info 累计接收字节（含阈值前与已落盘部分）
  let totalBytes = 0;
  // info 结束状态与最终结果缓存
  let ended = false;
  let syncResult: ShellOutputSpillResult | undefined;
  let finalResult: ShellOutputSpillResult | undefined;
  let completion: Promise<ShellOutputSpillResult> | undefined;

  /** 合并缓冲写入写流（空缓冲无操作） */
  const flushWriteBuffer = (): void => {
    if (!stream || writeBytes === 0) {
      return;
    }
    const merged = writeChunks.length === 1 ? writeChunks[0]! : Buffer.concat(writeChunks, writeBytes);
    writeChunks = [];
    writeBytes = 0;
    stream.write(merged);
  };

  /** 把字节块放入写合并缓冲，达到块大小即落盘 */
  const enqueueWrite = (chunk: Buffer): void => {
    if (chunk.length === 0) {
      return;
    }
    writeChunks.push(chunk);
    writeBytes += chunk.length;
    if (writeBytes >= SHELL_SPILL_WRITE_CHUNK_BYTES) {
      flushWriteBuffer();
    }
  };

  /** 超过阈值：认领编号、建文件并异步写入前缀 */
  const beginSpill = (): void => {
    if (created) {
      return;
    }
    const reserved = allocator.reserve();
    id = reserved.id;
    logPath = reserved.path;
    created = true;
    // info 分配器以 wx 创建空文件；这里改为可写流持续追加
    stream = createWriteStream(logPath, { flags: 'w' });
    // info 写盘异常（磁盘满/权限）不得成为未处理 error 事件；结算时按现有文件回读
    stream.on('error', () => undefined);
    // info 前缀一次性交给写合并缓冲（阈值约 100KiB，最多两次 64KiB 写）
    for (const chunk of prefixChunks) {
      enqueueWrite(chunk);
    }
    prefixChunks = [];
    prefixBytes = 0;
    flushWriteBuffer();
  };

  /** 结束写流并等待关闭 */
  const closeStream = async (): Promise<void> => {
    if (!stream) {
      return;
    }
    const current = stream;
    flushWriteBuffer();
    stream = undefined;
    // info 写流关闭/出错都视为落盘结束；后续 stat 决定是否保留
    await new Promise<void>((resolve) => {
      const done = (): void => resolve();
      current.once('close', done);
      current.once('error', done);
      current.end();
    });
  };

  /** 超上限时按头尾窗口裁剪（只读头尾，不再整文件载入） */
  const capIfNeeded = async (): Promise<number> => {
    const size = statSync(logPath).size;
    if (DEFAULT_ARTIFACT_CAPPING.maxBytes <= 0 || size <= DEFAULT_ARTIFACT_CAPPING.maxBytes) {
      return 0;
    }
    const capped = readCappedArtifactFile(logPath);
    await writeFile(logPath, capped.buffer);
    return capped.elidedBytes;
  };

  /** 结算文件：创建即代表已超阈值，按需裁剪并缓存最终结果 */
  const settle = async (): Promise<ShellOutputSpillResult> => {
    let elidedBytes = 0;
    try {
      elidedBytes = await capIfNeeded();
    } catch {
      // info 裁剪失败保留原文件，不影响回读
    }
    finalResult = { spilled: true, logRelPath: spillUrl(id), totalBytes, elidedBytes };
    return finalResult;
  };

  /** 启动后台结算（只执行一次） */
  const startCompletion = (): Promise<ShellOutputSpillResult> => {
    if (!completion) {
      completion = closeStream().then(settle);
    }
    return completion;
  };

  /** 同步结束写入（重复调用返回同一结果） */
  const finalizeSync = (): ShellOutputSpillResult => {
    if (syncResult) {
      return syncResult;
    }
    ended = true;
    if (!created) {
      // info 未超阈值：丢弃内存前缀，不建文件
      prefixChunks = [];
      prefixBytes = 0;
      syncResult = { spilled: false, logRelPath: '', totalBytes: 0, elidedBytes: 0 };
      finalResult = syncResult;
      return syncResult;
    }
    syncResult = { spilled: true, logRelPath: spillUrl(id), totalBytes, elidedBytes: 0 };
    // info 后台冲刷与裁剪；调用点无需等待，模型稍后 read/grep 时可读到完整文件
    void startCompletion();
    return syncResult;
  };

  return {
    append(chunk: Buffer): void {
      if (ended) {
        return;
      }
      totalBytes += chunk.length;
      if (chunk.length === 0) {
        return;
      }
      if (!created) {
        const remaining = SHELL_SPILL_THRESHOLD_BYTES - prefixBytes;
        if (chunk.length <= remaining) {
          // info 阈值内仅内存保留，不产生文件
          prefixChunks.push(chunk);
          prefixBytes += chunk.length;
          return;
        }
        if (remaining > 0) {
          prefixChunks.push(chunk.subarray(0, remaining));
          prefixBytes += remaining;
        }
        beginSpill();
        enqueueWrite(chunk.subarray(Math.max(0, remaining)));
        return;
      }
      enqueueWrite(chunk);
    },
    finalize: finalizeSync,
    finalizeAsync(): Promise<ShellOutputSpillResult> {
      finalizeSync();
      if (!created) {
        return Promise.resolve(finalResult ?? syncResult!);
      }
      return startCompletion();
    },
  };
}
