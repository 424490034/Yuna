// info traceFileWriter — trace 文件写入工具
// info NDJSON 格式原子写入（temp + rename），防止崩溃截断已有历史
// info 路径安全检查 — 拒绝非单段路径（防 ../../../etc 逃逸）
// info topicId/traceId 来自渲染进程 IPC，需防 XSS pivot 任意读/删

import fs from 'node:fs/promises';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import type { SpanEntity } from '../traceCore/types/config';

// info writeTraceFile 入参对象 — 4 个参数超过 3 个限制，按规则改为对象入参
export interface WriteTraceFileParams {
  // info trace 根目录
  traceRootDir: string;
  // info 待写入的 span 列表
  spans: SpanEntity[];
  // info 会话标识
  topicId: string;
  // info trace ID
  traceId: string;
}

// info 路径安全检查 — 拒绝非单段路径（防 ../../../etc 逃逸）
// info 空字符串、当前目录、上级目录、含分隔符、绝对路径均视为非法
export function assertSafeSegment(value: string, label: string): void {
  if (
    !value ||
    value === '.' ||
    value === '..' ||
    value.includes('/') ||
    value.includes('\\') ||
    path.isAbsolute(value)
  ) {
    throw new Error(`traceFileWriter: 无效的 ${label} 路径段`);
  }
}

// info topic 目录路径 — 安全检查后拼接根目录与 topicId
export function getTraceTopicDir(traceRootDir: string, topicId: string): string {
  assertSafeSegment(topicId, 'topicId');
  return path.join(traceRootDir, topicId);
}

// info trace 文件路径 — topic 目录下追加 traceId（同时安全检查 traceId）
export function getTraceFilePath(traceRootDir: string, topicId: string, traceId: string): string {
  assertSafeSegment(traceId, 'traceId');
  return path.join(getTraceTopicDir(traceRootDir, topicId), traceId);
}

// info 写 trace 文件 — NDJSON 格式，原子写入（temp + rename）
// info 仅写入有 topicId 的 span，每行一个 JSON 对象
// info 写临时文件后 rename（同文件系统原子操作）— 防止崩溃截断已有历史
// info 失败时清理临时文件，避免遗留垃圾
export async function writeTraceFile(params: WriteTraceFileParams): Promise<void> {
  const { traceRootDir, spans, topicId, traceId } = params;
  const dirPath = getTraceTopicDir(traceRootDir, topicId);
  await fs.mkdir(dirPath, { recursive: true });
  const content = spans
    .filter((span) => span.topicId)
    .map((span) => JSON.stringify(span))
    .join('\n');
  const filePath = getTraceFilePath(traceRootDir, topicId, traceId);
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tmpPath, content ? `${content}\n` : '');
    await fs.rename(tmpPath, filePath);
  } catch (error) {
    // info 写入/重命名失败时清理临时文件
    await fs.unlink(tmpPath).catch(() => {});
    throw error;
  }
}

// info 清空 trace 根目录 — 递归删除整个目录树（含所有 topic 子目录与 trace 文件）
// info 失败时记日志后抛出，调用方按需处理（如 cleanLocalData 转发给上层）
export async function cleanTraceDir(traceRootDir: string): Promise<void> {
  try {
    await fs.rm(traceRootDir, { recursive: true, force: true });
  } catch (err) {
    aiLogger.error('[traceFileWriter] 清空 trace 目录失败', err as Error);
    throw err;
  }
}
