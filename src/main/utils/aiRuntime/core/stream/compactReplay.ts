// info TD4: buildCompactReplay 独立模块 - 从 StreamManager.ts 拆分出来
// info StreamManager.ts 已超 700 行，提取纯工具函数降低文件复杂度
// info 函数无 this 依赖，纯输入->输出，适合独立维护

import type { StreamChunkPayload, ChatChunk } from './types';

// info 合并候选 chunk 类型 - 连续同类型可合并的 chunk
// info text-delta 合并 content；think 合并 content；tool-input-delta 合并 inputTextDelta
type MergeableChunk =
  | Extract<ChatChunk, { type: 'text-delta' }>
  | Extract<ChatChunk, { type: 'think' }>
  | Extract<ChatChunk, { type: 'tool-input-delta' }>;

// info 待合并的 pending 项 - 携带原始 payload 元信息用于匹配条件判定
interface PendingMerge {
  // info 原始 payload（含 topicId/executionId/chunk）
  payload: StreamChunkPayload;
  // info 可合并的 chunk 数据
  chunk: MergeableChunk;
}

// info 判定两个 chunk 是否属于同一 part（用于 tool-input-delta 合并匹配）
// info 匹配规则：toolCallId 相同，且 partId 相同时才合并（partId 均为 undefined 也视为同 part）
function isSameToolInputPart(
  a: Extract<ChatChunk, { type: 'tool-input-delta' }>,
  b: Extract<ChatChunk, { type: 'tool-input-delta' }>,
): boolean {
  if (a.toolCallId !== b.toolCallId) return false;
  // info partId 均存在时必须相同；任一缺失时按 toolCallId 匹配（向后兼容）
  if (a.partId !== undefined && b.partId !== undefined) {
    return a.partId === b.partId;
  }
  return true;
}

// info M2: buildCompactReplay - 合并连续同类型 chunk 减少 late-attach 重放量
// info 策略：
// info   - 连续 text-delta 合并 content
// info   - 连续 think 合并 content
// info   - 连续 tool-input-delta 合并 inputTextDelta（匹配 toolCallId + partId）
// info   - tool-input-start 原样保留（渲染端需 part 声明建立容器才能应用 delta）
// info   - 其他类型（tool-call/tool-result/done/error 等）保持原样
// info TD4: 从 StreamManager.ts 迁移至此，逻辑保持不变
// info 改进：除 executionId 外，tool-input-delta 还匹配 toolCallId + partId
export function buildCompactReplay(
  payloads: StreamChunkPayload[],
): StreamChunkPayload[] {
  if (payloads.length <= 1) {
    return payloads;
  }

  const result: StreamChunkPayload[] = [];
  let pending: PendingMerge | undefined;

  // info 刷新 pending - 将累积的合并项推入结果
  const flushPending = () => {
    if (!pending) return;
    result.push(pending.payload);
    pending = undefined;
  };

  for (const payload of payloads) {
    const chunk = payload.chunk;

    switch (chunk.type) {
      case 'text-delta': {
        // info 连续 text-delta 合并 - 匹配 executionId
        if (
          pending?.chunk.type === 'text-delta' &&
          pending.payload.executionId === payload.executionId
        ) {
          pending = {
            payload: {
              ...pending.payload,
              chunk: {
                type: 'text-delta',
                content: pending.chunk.content + chunk.content,
              },
            },
            chunk: {
              type: 'text-delta',
              content: pending.chunk.content + chunk.content,
            },
          };
        } else {
          flushPending();
          pending = { payload, chunk };
        }
        break;
      }

      case 'think': {
        // info 连续 think 合并 - 匹配 executionId
        if (
          pending?.chunk.type === 'think' &&
          pending.payload.executionId === payload.executionId
        ) {
          pending = {
            payload: {
              ...pending.payload,
              chunk: {
                type: 'think',
                content: pending.chunk.content + chunk.content,
              },
            },
            chunk: {
              type: 'think',
              content: pending.chunk.content + chunk.content,
            },
          };
        } else {
          flushPending();
          pending = { payload, chunk };
        }
        break;
      }

      case 'tool-input-delta': {
        // info 连续 tool-input-delta 合并 - 匹配 executionId + toolCallId + partId
        if (
          pending?.chunk.type === 'tool-input-delta' &&
          pending.payload.executionId === payload.executionId &&
          isSameToolInputPart(pending.chunk, chunk)
        ) {
          const mergedDelta =
            pending.chunk.inputTextDelta + chunk.inputTextDelta;
          pending = {
            payload: {
              ...pending.payload,
              chunk: {
                type: 'tool-input-delta',
                toolCallId: pending.chunk.toolCallId,
                inputTextDelta: mergedDelta,
                // info partId 存在时保留，确保下游可识别 part 边界
                ...(pending.chunk.partId !== undefined
                  ? { partId: pending.chunk.partId }
                  : {}),
              },
            },
            chunk: {
              type: 'tool-input-delta',
              toolCallId: pending.chunk.toolCallId,
              inputTextDelta: mergedDelta,
              ...(pending.chunk.partId !== undefined
                ? { partId: pending.chunk.partId }
                : {}),
            },
          };
        } else {
          flushPending();
          pending = { payload, chunk };
        }
        break;
      }

      case 'tool-input-start': {
        // info tool-input-start 原样保留 - 渲染端需 part 声明建立容器
        // info 不合并 part 声明，避免渲染端无法应用后续 delta
        flushPending();
        result.push(payload);
        break;
      }

      default:
        // info 其他类型直接保留
        flushPending();
        result.push(payload);
        break;
    }
  }

  flushPending();

  return result;
}
