// info Mastra 标准供应商判断
// info Mastra model router 内置支持主流 AI 供应商（用字符串 'provider/model' 解析）
// info 项目自建/非标准供应商（如 zhipu）需用对象形式 { id, url, apiKey } 走 createOpenAICompatible

// info Mastra model router 内置支持的标准供应商 vendorId 集合
// info 与 @ai-sdk/* 标准包对应，Mastra 1.x model router 可直接按字符串解析
const STANDARD_VENDORS: ReadonlySet<string> = new Set([
  'openai',
  'anthropic',
  'google',
  'google-vertex',
  'deepseek',
  'groq',
  'mistral',
  'xai',
  'cohere',
  'togetherai',
  'perplexity',
  'cerebras',
  'azure',
  'amazon-bedrock',
  'huggingface',
]);

// info 判断 vendorId 是否为 Mastra 标准供应商
// info 标准供应商用字符串 model（Mastra model router 解析），否则用对象形式
export function isStandardVendor(vendorId: string): boolean {
  if (!vendorId) {
    return false;
  }
  const lower = vendorId.toLowerCase();
  // info 精确匹配或前缀匹配（如 'google-gemini' 命中 'google'）
  if (STANDARD_VENDORS.has(lower)) {
    return true;
  }
  for (const standard of STANDARD_VENDORS) {
    if (lower.startsWith(standard)) {
      return true;
    }
  }
  return false;
}
