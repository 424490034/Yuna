/**
 * 本地 LLM 模块日志尾部读取。
 *
 * 选择日志目录中最近修改的 .log 文件，仅读取尾部窗口，避免把大日志整体读入内存。
 */
import fs from 'node:fs';
import path from 'node:path';

// 单次尾部读取的最大字节数
const MAX_TAIL_BYTES = 128 * 1024;

// 日志尾部读取结果
export interface LocalLlmLogTailFile {
  // 日志文件名（不含目录）
  file: string;
  // 按时间顺序排列的尾部行
  lines: string[];
}

// 读取日志目录中最近修改的 .log 文件的尾部；没有日志时返回 null
export async function readLatestLocalLlmLogTail(
  logsDir: string,
  maxLines = 200,
): Promise<LocalLlmLogTailFile | null> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(logsDir, { withFileTypes: true });
  } catch {
    return null;
  }
  const candidates: Array<{ name: string; mtimeMs: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.log')) {
      continue;
    }
    try {
      const stat = await fs.promises.stat(path.join(logsDir, entry.name));
      candidates.push({ name: entry.name, mtimeMs: stat.mtimeMs });
    } catch {
      // 单个日志消失或不可读时忽略，继续尝试其他文件
    }
  }
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs);
  const latest = candidates[0];
  if (!latest) {
    return null;
  }
  const filePath = path.join(logsDir, latest.name);
  let handle: fs.promises.FileHandle;
  try {
    handle = await fs.promises.open(filePath, 'r');
  } catch {
    return null;
  }
  try {
    const stat = await handle.stat();
    const length = Math.min(stat.size, MAX_TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    if (length > 0) {
      await handle.read(buffer, 0, length, stat.size - length);
    }
    const text = buffer.toString('utf8').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    if (lines.length > 0 && lines[lines.length - 1] === '') {
      lines.pop();
    }
    return {
      file: latest.name,
      lines: lines.slice(-Math.max(1, Math.min(maxLines, 1000))),
    };
  } finally {
    await handle.close().catch(() => undefined);
  }
}
