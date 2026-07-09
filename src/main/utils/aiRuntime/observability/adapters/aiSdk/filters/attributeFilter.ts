// info attributeFilter — 过滤相关 attributes，移除已单独处理的系统 attributes
// info Y3 修复：前缀匹配替代精确匹配，避免 ai.usage.inputTokens 等子层级 key 泄漏到 filtered
// info 对齐 cherry-studio adapters/aiSdk/aiSdkSpanAdapter.ts
// info 差异：全部 any 替换为 unknown + 精确类型断言（yuan-platform 禁止 any）
// info 从 aiSdkSpanAdapter.ts 拆分而来，行为与原 filterRelevantAttributes 静态方法完全一致

// info 过滤相关 attributes — 移除已单独处理的系统 attributes
// info Y3 修复：前缀匹配替代精确匹配，避免 ai.usage.inputTokens 等子层级 key 泄漏到 filtered
export function filterRelevantAttributes(attributes: Record<string, unknown>): Record<string, unknown> {
  const filtered: Record<string, unknown> = {};

  // info 精确排除的 key（无子层级的顶层 key）
  const excludeExact = new Set([
    'ai.usage',
    'ai.prompt',
    'ai.response',
    'ai.input',
    'ai.output',
    'inputs',
    'outputs',
  ]);

  // info 前缀排除的 key（AI SDK 层级 key 的所有子项）
  const excludePrefixes = [
    'ai.usage.',
    'ai.prompt.',
    'ai.response.',
    'ai.input.',
    'ai.output.',
  ];

  Object.entries(attributes).forEach(([key, value]) => {
    // info 精确匹配排除
    if (excludeExact.has(key)) return;
    // info 前缀匹配排除（ai.usage.inputTokens 等子层级 key）
    if (excludePrefixes.some((prefix) => key.startsWith(prefix))) return;
    filtered[key] = value;
  });

  return filtered;
}
