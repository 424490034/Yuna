// info Feature 描述映射（用于 settings UI 展示）
export const FEATURE_DESCRIPTIONS: Record<string, { name: string; description: string; defaultEnabled: boolean }> = {
  'ai-sdk-devtools': {
    name: '开发者工具',
    description: '调试日志、性能追踪（仅开发环境）',
    defaultEnabled: false,
  },
  'gateway-usage-normalize': {
    name: '网关 Usage 标准化',
    description: '统一网关类 Provider（OpenRouter、aihubmix）的 token 计费字段',
    defaultEnabled: true,
  },
  'model-params': {
    name: '模型参数处理',
    description: '处理 temperature、maxTokens 等模型参数',
    defaultEnabled: true,
  },
  'pdf-compatibility': {
    name: 'PDF 兼容',
    description: '将 PDF 文件转换为文本（不支持原生 PDF 的 Provider）',
    defaultEnabled: true,
  },
  'deepseek-dsml-parser': {
    name: 'DeepSeek DSML 解析',
    description: '重新提取 DeepSeek DSML 标记的工具调用',
    defaultEnabled: true,
  },
  'reasoning-extraction': {
    name: '推理内容提取',
    description: '从 <think>/<thinking> 标签提取推理过程到 reasoning-delta',
    defaultEnabled: true,
  },
  'simulate-streaming': {
    name: '模拟流式输出',
    description: '将非流式响应转换为流式输出',
    defaultEnabled: true,
  },
  'anthropic-cache': {
    name: 'Anthropic Prompt Cache',
    description: '为 Anthropic 消息添加 cacheControl 标记，降低长对话成本',
    defaultEnabled: true,
  },
  'anthropic-headers': {
    name: 'Anthropic 自定义头',
    description: '为 Anthropic Provider 注入自定义请求头',
    defaultEnabled: true,
  },
  'openrouter-reasoning': {
    name: 'OpenRouter 推理清理',
    description: '移除 OpenRouter 推理内容中的 [REDACTED] 块',
    defaultEnabled: true,
  },
  'no-think': {
    name: 'OVMS No-Think',
    description: '为 OVMS 后端 + MCP 工具追加 /no_think 后缀',
    defaultEnabled: true,
  },
  'qwen-thinking': {
    name: 'Qwen 思考模式',
    description: '通过 /think 或 /no_think 控制 Qwen 模型思考行为',
    defaultEnabled: true,
  },
  'skip-gemini-thought-signature': {
    name: 'Gemini Thought Signature 跳过',
    description: '跳过 Gemini thought signature 校验',
    defaultEnabled: true,
  },
  'provider-web-search': {
    name: 'Provider 原生网络搜索',
    description: '启用 Anthropic/Gemini 原生 web_search 插件',
    defaultEnabled: true,
  },
  'provider-url-context': {
    name: 'Provider URL 上下文',
    description: '启用 Gemini URL context 自动抓取',
    defaultEnabled: true,
  },
};
