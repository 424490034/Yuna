// info spanTagClassifier — 从 operationId 提取精确的 span tag
// info 按 operationId 精确分类（LLM-GENERATE/LLM-STREAM/PROVIDER-*/TOOL-CALL/IMAGE/EMBEDDING）
// info 对齐 cherry-studio adapters/aiSdk/aiSdkSpanAdapter.ts
// info 差异：全部 any 替换为 unknown + 精确类型断言（yuan-platform 禁止 any）
// info 从 aiSdkSpanAdapter.ts 拆分而来，行为与原 extractSpanTag 静态方法完全一致

// info 从 operationId 提取精确的 span tag
export function extractSpanTag(name: string, attributes: Record<string, unknown>): string {
  const operationId = attributes['ai.operationId'] as string | undefined;

  // info 按 operationId 精确分类
  switch (operationId) {
    case 'ai.generateText':
      return 'LLM-GENERATE';
    case 'ai.streamText':
      return 'LLM-STREAM';
    case 'ai.generateText.doGenerate':
      return 'PROVIDER-GENERATE';
    case 'ai.streamText.doStream':
      return 'PROVIDER-STREAM';
    case 'ai.toolCall':
      return 'TOOL-CALL';
    case 'ai.generateImage':
      return 'IMAGE';
    case 'ai.embed':
      return 'EMBEDDING';
    default: {
      // info 回退：基于 span 名
      if (name.includes('generateText') || name.includes('streamText')) {
        return 'LLM';
      }
      if (name.includes('generateImage')) {
        return 'IMAGE';
      }
      if (name.includes('embed')) {
        return 'EMBEDDING';
      }
      if (name.includes('toolCall')) {
        return 'TOOL';
      }

      // info 最终回退
      const opType = attributes['ai.operationType'] ?? attributes['operation.type'];
      return typeof opType === 'string' ? opType : 'AI_SDK';
    }
  }
}
