import fs from 'node:fs/promises';
import {
  resolveChannelTarget,
  rootKeyFromOptions,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { EXTERNAL_ROOT_KEY, resolveExternalAbsPath } from './workspacePath';
import { isLikelyBinaryBuffer } from './workspaceGuardCore';
import { decodeTextBuffer } from '../../../aiRuntime/core/textEncoding';
import { alignUtf8Prefix, resolveByteRange } from './workspaceByteReadCore';

/**
 * 读取文件指定字节窗口（open + read 定位读取，不将整文件读入内存）。
 * @param abs 绝对路径
 * @param offset 起始字节
 * @param length 读取字节数
 * @returns 实际读到的字节（可能短于 length）
 */
export async function readFileWindow(abs: string, offset: number, length: number): Promise<Buffer> {
  if (length <= 0) {
    return Buffer.alloc(0);
  }
  const handle = await fs.open(abs, 'r');
  try {
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** 字节区间读取动作 */
export const fsRangeHandlers: WorkspaceHandlerMap = {
  // info 按字节区间/长度读取文件（大文本/附件分块），避免整文件字符串或 base64 物化
  'fs:readFileRange': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0));
    const options = asRecord(argAt(args, 1));
    const readRootKey = rootKeyFromOptions(options);
    const isExternalRead = readRootKey === EXTERNAL_ROOT_KEY;
    let abs = resolveExternalAbsPath(readRootKey, rel);
    if (!abs) {
      if (isExternalRead) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      abs = resolveChannelTarget(folders, readRootKey, rel)?.abs ?? null;
    }
    if (!abs) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    try {
      const stat = await fs.stat(abs);
      if (!stat.isFile()) {
        return { ok: false, error: 'not-a-file' };
      }
      const range = resolveByteRange(stat.size, options);
      const raw = await readFileWindow(abs, range.offset, range.length);
      // info 二进制模式按原始字节回 base64；文本模式做 UTF-8 边界校正后解码
      const mode = options.mode === 'base64' ? 'base64' : 'text';
      const binary = isLikelyBinaryBuffer(raw);
      const meta = {
        ok: true,
        mode,
        offset: range.offset,
        bytesRead: raw.byteLength,
        totalBytes: stat.size,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        truncated: range.hasMore,
        capped: range.capped,
        binary,
        canReadText: !binary,
      };
      if (mode === 'base64') {
        return {
          ...meta,
          content: raw.toString('base64'),
          encoding: 'base64',
          nextOffset: range.offset + raw.byteLength,
        };
      }
      if (binary) {
        return { ...meta, content: '', encoding: 'binary', nextOffset: range.offset };
      }
      // info 文本模式剔除跨越 length 的半个字符：nextOffset 指向该字符首字节，调用方继续读不丢字节
      const aligned = alignUtf8Prefix(raw, range.length);
      const decoded = decodeTextBuffer(raw.subarray(aligned.start, aligned.end));
      const contentOffset = range.offset + aligned.start;
      const nextOffset = range.offset + aligned.end;
      return {
        ...meta,
        offset: contentOffset,
        bytesRead: aligned.end,
        content: decoded.text,
        encoding: decoded.encoding,
        nextOffset,
        truncated: nextOffset < stat.size,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },
};
