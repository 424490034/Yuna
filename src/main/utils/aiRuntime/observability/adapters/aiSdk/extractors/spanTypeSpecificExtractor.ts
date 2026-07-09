// info spanTypeSpecificExtractor — 提取 span 类型特定的额外数据 + 模型名
// info 按 operationId 分类提取（LLM/provider/toolCall 各自的特有字段）
// info 对齐 cherry-studio adapters/aiSdk/aiSdkSpanAdapter.ts
// info 差异：全部 any 替换为 unknown + 精确类型断言（yuan-platform 禁止 any）
// info 从 aiSdkSpanAdapter.ts 拆分而来，行为与原 extractSpanTypeSpecificData/extractModelFromAttributes 静态方法完全一致

import { parseAttributeValue } from './inputsOutputsExtractor';

// info 提取 span 类型特定的额外数据
export function extractSpanTypeSpecificData(attributes: Record<string, unknown>): Record<string, unknown> {
  const operationId = attributes['ai.operationId'] as string | undefined;
  const specificData: Record<string, unknown> = {};

  switch (operationId) {
    case 'ai.generateText':
    case 'ai.streamText':
      // info 顶层 LLM span 特有数据
      if (attributes['ai.settings.maxOutputTokens'] !== undefined) {
        specificData.maxOutputTokens = attributes['ai.settings.maxOutputTokens'];
      }
      if (attributes['resource.name'] !== undefined) {
        specificData.functionId = attributes['resource.name'];
      }
      break;

    case 'ai.generateText.doGenerate':
    case 'ai.streamText.doStream':
      // info provider span 特有数据
      if (attributes['ai.model.id'] !== undefined) {
        specificData.providerId = attributes['ai.model.provider'] ?? 'unknown';
        specificData.modelId = attributes['ai.model.id'];
      }

      // info doStream 特有的性能数据
      if (operationId === 'ai.streamText.doStream') {
        if (attributes['ai.response.msToFirstChunk'] !== undefined) {
          specificData.msToFirstChunk = attributes['ai.response.msToFirstChunk'];
        }
        if (attributes['ai.response.msToFinish'] !== undefined) {
          specificData.msToFinish = attributes['ai.response.msToFinish'];
        }
        if (attributes['ai.response.avgCompletionTokensPerSecond'] !== undefined) {
          specificData.tokensPerSecond = attributes['ai.response.avgCompletionTokensPerSecond'];
        }
      }
      break;

    case 'ai.toolCall':
      // info tool call span 特有数据
      specificData.toolName = attributes['ai.toolCall.name'];
      specificData.toolId = attributes['ai.toolCall.id'];

      // info tool call 可能有不同的 operation type
      if (attributes['operation.name'] !== undefined) {
        specificData.operationName = attributes['operation.name'];
      }
      break;

    default:
      // info 通用 AI SDK attributes
      if (attributes['ai.telemetry.functionId'] !== undefined) {
        specificData.telemetryFunctionId = attributes['ai.telemetry.functionId'];
      }
      if (attributes['ai.telemetry.metadata'] !== undefined) {
        specificData.telemetryMetadata = parseAttributeValue(attributes['ai.telemetry.metadata']);
      }
      break;
  }

  // info 添加通用 operation 标识
  if (operationId) {
    specificData.operationType = operationId;
  }
  if (attributes['operation.name'] !== undefined) {
    specificData.operationName = attributes['operation.name'];
  }

  return specificData;
}

// info 从 attributes 提取模型名
export function extractModelFromAttributes(attributes: Record<string, unknown>): string | undefined {
  const keys = ['ai.model.id', 'ai.model', 'model.id', 'model', 'modelName'];
  for (const key of keys) {
    const value = attributes[key];
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
  }
  return undefined;
}
