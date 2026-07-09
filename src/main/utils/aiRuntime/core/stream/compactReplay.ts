// info TD4: buildCompactReplay 独立模块 — 从 StreamManager.ts 拆分出来
// info StreamManager.ts 已超 700 行，提取纯工具函数降低文件复杂度
// info 函数无 this 依赖，纯输入→输出，适合独立维护

import type { StreamChunkPayload } from './types';

// info M2: buildCompactReplay — 合并连续同类型 chunk 减少 late-attach 重放量
// info 策略：连续的 text-delta 合并 content；连续的 think/reasoning-delta 合并 content
// info 其他类型（tool-call/tool-result/done/error 等）保持原样
// info TD4: 从 StreamManager.ts 迁移至此，逻辑保持不变
export function buildCompactReplay(
  payloads: StreamChunkPayload[],
): StreamChunkPayload[] {
  if (payloads.length <= 1) {
    return payloads;
  }

  const result: StreamChunkPayload[] = [];
  let i = 0;

  while (i < payloads.length) {
    const current = payloads[i];
    const chunk = current.chunk;

    // info 合并连续 text-delta
    if (chunk.type === 'text-delta') {
      const mergedContent: string[] = [chunk.content];
      let j = i + 1;
      while (
        j < payloads.length &&
        payloads[j].chunk.type === 'text-delta' &&
        payloads[j].executionId === current.executionId
      ) {
        mergedContent.push((payloads[j].chunk as { content: string }).content);
        j++;
      }
      if (mergedContent.length > 1) {
        result.push({
          ...current,
          chunk: {
            type: 'text-delta',
            content: mergedContent.join(''),
          },
        });
      } else {
        result.push(current);
      }
      i = j;
      continue;
    }

    // info 合并连续 think（推理）chunk
    if (chunk.type === 'think') {
      const mergedContent: string[] = [chunk.content];
      let j = i + 1;
      while (
        j < payloads.length &&
        payloads[j].chunk.type === 'think' &&
        payloads[j].executionId === current.executionId
      ) {
        mergedContent.push((payloads[j].chunk as { content: string }).content);
        j++;
      }
      if (mergedContent.length > 1) {
        result.push({
          ...current,
          chunk: {
            type: 'think',
            content: mergedContent.join(''),
          },
        });
      } else {
        result.push(current);
      }
      i = j;
      continue;
    }

    // info 其他类型直接保留
    result.push(current);
    i++;
  }

  return result;
}

