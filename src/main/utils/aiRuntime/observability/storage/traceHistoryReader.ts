// info traceHistoryReader — trace 历史文件读取工具
// info 读取 NDJSON 格式的 trace 文件并解析为 SpanEntity 数组
// info 容错每行 JSON 错误，跳过解析失败的行
// info 路径计算复用 traceFileWriter.getTraceFilePath，确保读写路径一致

import fs from 'node:fs/promises';

import { aiLogger } from '../../../logger';
import type { SpanEntity } from '../traceCore/types/config';
import { getTraceFilePath } from './traceFileWriter';

// info 检查文件是否存在 — ENOENT 返回 false，其他错误抛出
// info 不使用 fs.exists（已废弃），用 fs.access + 错误码判断
export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch (err) {
    // info 仅文件不存在返回 false — EACCES 等错误需抛出
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false;
    throw err;
  }
}

// info 解析 NDJSON 文本为 SpanEntity 数组 — 容错每行 JSON 错误
// info 空行跳过，解析失败的行记日志后跳过，不影响其他行
export function parseSpanLines(text: string): SpanEntity[] {
  const spans: SpanEntity[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      spans.push(JSON.parse(trimmed) as SpanEntity);
    } catch (err) {
      aiLogger.error('[traceHistoryReader] JSON 解析失败', err as Error);
    }
  }
  return spans;
}

// info 读取历史 trace 文件 — 返回匹配 topicId/traceId 的 span
// info 文件不存在返回空数组，读取失败抛出错误
// info 二次过滤 topicId/traceId 防御文件被外部污染导致跨 trace 数据混入
export async function getHistoryData(
  traceRootDir: string,
  topicId: string,
  traceId: string
): Promise<SpanEntity[]> {
  const filePath = getTraceFilePath(traceRootDir, topicId, traceId);

  if (!(await fileExists(filePath))) {
    return [];
  }

  try {
    const text = await fs.readFile(filePath, 'utf8');
    return parseSpanLines(text).filter((span) => span.topicId === topicId && span.traceId === traceId);
  } catch (err) {
    aiLogger.error('[traceHistoryReader] 读取历史文件失败', err as Error);
    throw err;
  }
}
