// info traceHistoryStream — trace 历史 NDJSON 流式读取
// info 逐行解析并让调用方按需中断，避免一次性把大文件读入内存
// info 文件缺失或读取失败时静默降级，不阻塞主流程

import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { createInterface } from 'node:readline';

import { aiLogger } from '../../../logger';
import type { SpanEntity } from '../traceCore/types/config';
import { getTraceFilePath } from './traceFileWriter';

// info 文件可读性检查 — 缺失返回 false
async function isReadable(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

// info 逐条产出历史 span — 调用方可提前 break 释放文件句柄
export async function* iterateHistorySpans(
  traceRootDir: string,
  topicId: string,
  traceId: string,
): AsyncGenerator<SpanEntity> {
  const filePath = getTraceFilePath(traceRootDir, topicId, traceId);
  if (!(await isReadable(filePath))) return;

  const input = createReadStream(filePath, { encoding: 'utf8' });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        yield JSON.parse(trimmed) as SpanEntity;
      } catch (err) {
        aiLogger.error('[traceHistoryStream] JSON 解析失败', err as Error);
      }
    }
  } catch (err) {
    // info 读取中途失败（如文件被清理）静默降级，仅记录非缺失错误
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      aiLogger.error('[traceHistoryStream] 读取历史文件失败', err as Error);
    }
  } finally {
    lines.close();
    input.destroy();
  }
}
