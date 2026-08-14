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
          const existing = toolCallRecords.find(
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

  return {
    text,
    toolCalls: toolCallRecords,
    finishReason: (await streamResult.finishReason) as AiRuntimeStreamResult['finishReason'],
  };
}
