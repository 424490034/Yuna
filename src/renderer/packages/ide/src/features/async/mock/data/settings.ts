/** mock 数据 — 应用设置（形状对齐应用 ShellSettings 结构） */

/** mock 用户模型提供商（models.providers 返回值，通用模型提供商列表） */
export const mockModelProviders = [
  { id: 'provider-deepseek', displayName: 'DeepSeek', paradigm: 'openai-compatible', baseURL: 'https://api.deepseek.com' },
  { id: 'provider-poe', displayName: 'Poe', paradigm: 'openai-compatible', baseURL: 'https://api.poe.com' },
  { id: 'provider-anthropic', displayName: 'Anthropic', paradigm: 'anthropic', baseURL: 'https://api.anthropic.com' },
] as const;

/** mock 用户模型条目（models.entries 返回值，每个提供商一个示例模型） */
export const mockModelEntries = [
  { id: 'model-deepseek-chat', providerId: 'provider-deepseek', displayName: 'DeepSeek Chat', requestName: 'deepseek-chat' },
  { id: 'model-poe-llama', providerId: 'provider-poe', displayName: 'Poe Llama', requestName: 'llama-3-70b' },
  { id: 'model-claude-sonnet', providerId: 'provider-anthropic', displayName: 'Claude Sonnet', requestName: 'claude-sonnet-4' },
] as const;

/** mock 设置快照（settings:get 返回值） */
export const mockSettings = {
  /** 界面语言（zh-CN 简体中文默认、en 英文） */
  language: 'zh-CN',
  /** 窗口布局等纯界面状态 */
  ui: {
    /** 配色模式：默认深色体验 */
    colorMode: 'dark',
    /** 主题预设：Async 默认 */
    themePresetId: 'async',
  },
  /** 默认选中的模型 id（composer 发送按钮可用性依赖此值） */
  defaultModel: 'model-deepseek-chat',
  /** 模型配置 */
  models: {
    providers: mockModelProviders.map((provider) => ({ ...provider })),
    entries: mockModelEntries.map((entry) => ({ ...entry })),
    enabledIds: mockModelProviders.map((provider) => provider.id),
  },
  /** Rules / Skills / Subagents / Commands（对话注入） */
  agent: {},
  /** Bot 集成 */
  bots: { integrations: [] },
  /** 编辑器设置 */
  editor: {
    fontSize: 14,
    tabSize: 2,
    wordWrap: true,
    minimap: false,
  },
  /** 自动更新设置（SettingsAutoUpdatePanel 消费） */
  autoUpdate: {
    enabled: true,
    allowDifferential: true,
  },
};
