// info inputsOutputsExtractor — 从 AI SDK attributes 提取 inputs/outputs
// info 按 span 类型（operationId）精确映射 prompt/messages/toolCall 等到 inputs/outputs
// info 对齐 cherry-studio adapters/aiSdk/aiSdkSpanAdapter.ts
// info 差异：全部 any 替换为 unknown + 精确类型断言（yuan-platform 禁止 any）
// info 从 aiSdkSpanAdapter.ts 拆分而来，行为与原 extractInputsOutputs 等静态方法完全一致

// info 从 AI SDK attributes 提取 inputs/outputs — 按 span 类型精确映射
export function extractInputsOutputs(
  attributes: Record<string, unknown>,
): { inputs?: unknown; outputs?: unknown } {
  const operationId = attributes['ai.operationId'] as string | undefined;
  let inputs: unknown = undefined;
  let outputs: unknown = undefined;

  // info 按 operationId 精确分类提取
  switch (operationId) {
    case 'ai.generateText':
    case 'ai.streamText':
      // info 顶层 LLM span：ai.prompt 持有输入
      inputs = {
        prompt: parseAttributeValue(attributes['ai.prompt']),
      };
      outputs = extractLLMOutputs(attributes);
      break;

    case 'ai.generateText.doGenerate':
    case 'ai.streamText.doStream':
      // info provider span：ai.prompt.messages 持有详细输入
      inputs = {
        messages: parseAttributeValue(attributes['ai.prompt.messages']),
        tools: parseAttributeValue(attributes['ai.prompt.tools']),
        toolChoice: parseAttributeValue(attributes['ai.prompt.toolChoice']),
      };
      outputs = extractProviderOutputs(attributes);
      break;

    case 'ai.toolCall':
      // info tool call span：工具参数和结果
      inputs = {
        toolName: attributes['ai.toolCall.name'],
        toolId: attributes['ai.toolCall.id'],
        args: parseAttributeValue(attributes['ai.toolCall.args']),
      };
      outputs = {
        result: parseAttributeValue(attributes['ai.toolCall.result']),
      };
      break;

    default:
      // info 回退到通用逻辑
      inputs = extractGenericInputs(attributes);
      outputs = extractGenericOutputs(attributes);
      break;
  }

  return { inputs, outputs };
}

// info 提取顶层 LLM span 的 outputs
function extractLLMOutputs(attributes: Record<string, unknown>): Record<string, unknown> | undefined {
  const outputs: Record<string, unknown> = {};

  if (attributes['ai.response.text'] !== undefined) {
    outputs.text = attributes['ai.response.text'];
  }
  if (attributes['ai.response.toolCalls'] !== undefined) {
    outputs.toolCalls = parseAttributeValue(attributes['ai.response.toolCalls']);
  }
  if (attributes['ai.response.finishReason'] !== undefined) {
    outputs.finishReason = attributes['ai.response.finishReason'];
  }
  if (attributes['ai.settings.maxOutputTokens'] !== undefined) {
    outputs.maxOutputTokens = attributes['ai.settings.maxOutputTokens'];
  }

  return Object.keys(outputs).length > 0 ? outputs : undefined;
}

// info 提取 provider span 的 outputs
function extractProviderOutputs(attributes: Record<string, unknown>): Record<string, unknown> | undefined {
  const outputs: Record<string, unknown> = {};

  if (attributes['ai.response.text'] !== undefined) {
    outputs.text = attributes['ai.response.text'];
  }
  if (attributes['ai.response.toolCalls'] !== undefined) {
    outputs.toolCalls = parseAttributeValue(attributes['ai.response.toolCalls']);
  }
  if (attributes['ai.response.finishReason'] !== undefined) {
    outputs.finishReason = attributes['ai.response.finishReason'];
  }

  // info doStream 特有的性能指标
  if (attributes['ai.response.msToFirstChunk'] !== undefined) {
    outputs.msToFirstChunk = attributes['ai.response.msToFirstChunk'];
  }
  if (attributes['ai.response.msToFinish'] !== undefined) {
    outputs.msToFinish = attributes['ai.response.msToFinish'];
  }
  if (attributes['ai.response.avgCompletionTokensPerSecond'] !== undefined) {
    outputs.avgCompletionTokensPerSecond = attributes['ai.response.avgCompletionTokensPerSecond'];
  }

  return Object.keys(outputs).length > 0 ? outputs : undefined;
}

// info 通用 input 提取（回退逻辑）
function extractGenericInputs(attributes: Record<string, unknown>): unknown {
  const inputKeys = ['ai.prompt', 'ai.prompt.messages', 'ai.request', 'inputs'];

  for (const key of inputKeys) {
    if (attributes[key] !== undefined) {
      return parseAttributeValue(attributes[key]);
    }
  }
  return undefined;
}

// info 通用 output 提取（回退逻辑）
function extractGenericOutputs(attributes: Record<string, unknown>): unknown {
  const outputKeys = ['ai.response.text', 'ai.response', 'ai.output', 'outputs'];

  for (const key of outputKeys) {
    if (attributes[key] !== undefined) {
      return parseAttributeValue(attributes[key]);
    }
  }
  return undefined;
}

// info 解析属性值 — 处理字符串化的 JSON
// info 暴露为 export 以便 spanTypeSpecificExtractor 等模块复用
export function parseAttributeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}
