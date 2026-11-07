import type { StreamTextResult, ToolSet } from 'ai';
import type { AiRuntimeStreamResult, AiRuntimeToolCallRecord } from './types';

// info 将 StreamTextResult 的流式输出转换为 AiRuntimeStreamResult
export async function collectStreamResult(
  streamResult: StreamTextResult<ToolSet, never>,
): Promise<AiRuntimeStreamResult> {
  const toolCallRecords: AiRuntimeToolCallRecord[] = [];

  const steps = await streamResult.steps;

  if (steps) {
    for (const step of steps) {
      if (step.toolCalls) {
        for (const tc of step.toolCalls) {
          toolCallRecords.push({
            toolName: tc.toolName,
            args: (tc as { args?: Record<string, unknown> }).args ?? {},
            result: undefined,
            timestamp: Date.now(),
            // info a7: 透传 toolCallId 供审批按调用粒度去重
            toolCallId: (tc as { toolCallId?: string }).toolCallId,
          });
        }
      }

      if (step.toolResults) {
        for (const tr of step.toolResults) {
          // info B-P1-2: 优先按唯一 toolCallId 匹配，避免同一 step 内同名工具
          // info 多次调用且完成顺序不一致时结果错配（此前仅按 toolName 匹配）
          const trId = (tr as { toolCallId?: string }).toolCallId;
          const existing =
            (trId
              ? toolCallRecords.find((r) => r.toolCallId === trId)
              : undefined) ??
            toolCallRecords.find(
              (r) => r.toolName === tr.toolName && r.result === undefined,
            );
          if (existing) {
            // info S3: 修复字段名 result → output（AI SDK 6.x 运行时字段为 output）
            // info 旧代码访问 tr.result 一直为 undefined，导致 toolCall 记录缺失结果
            existing.result = tr.output as Record<string, unknown> | undefined;
          }
        }
      }
    }
  }

  const text = await streamResult.text;

  // info provider 原始结束原因（pause_turn 等统一原因无法区分的场景）
  let rawFinishReason: string | undefined;
  try {
    rawFinishReason = await streamResult.rawFinishReason;
  } catch {
    rawFinishReason = undefined;
  }

  return {
    text,
    toolCalls: toolCallRecords,
    finishReason: (await streamResult.finishReason) as AiRuntimeStreamResult['finishReason'],
    ...(rawFinishReason ? { rawFinishReason } : {}),
  };
}
