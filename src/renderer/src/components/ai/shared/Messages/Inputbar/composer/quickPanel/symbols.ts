// info QuickPanel 触发符号常量
// info 定义 Composer 中各类面板的触发字符
// info 基于 Cherry Studio quickPanel/symbols.ts 设计迁移

export const ComposerPanelSymbol = {
  // info 根面板触发符号（/+、）
  Root: '/',
  // info 知识库面板触发符号（#）
  KnowledgeBase: '#',
  // info 快捷短语面板符号
  QuickPhrases: 'quick-phrases',
  // info MCP 状态面板符号
  McpStatus: 'mcp-status',
} as const;