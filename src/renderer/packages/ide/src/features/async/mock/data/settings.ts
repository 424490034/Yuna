/** mock 数据 — 应用设置（形状对齐 Async main-src/settingsStore.ts 的 ShellSettings） */

/** mock 用户模型提供商（models.providers 返回值，对齐演示图的通用模型列表） */
export const mockModelProviders = [
  { id: 'provider-deepseek', displayName: 'DeepSeek', paradigm: 'openai-compatible', baseURL: 'https://api.deepseek.com' },
  { id: 'provider-poe', displayName: 'Poe', paradigm: 'openai-compatible', baseURL: 'https://api.poe.com' },
  { id: 'provider-anthropic', displayName: 'Anthropic', paradigm: 'anthropic', baseURL: 'https://api.anthropic.com' },
] as const;

/** mock 设置快照（settings:get 返回值） */
export const mockSettings = {
  /** 界面语言（zh-CN 简体中文默认、en 英文） */
  language: 'zh-CN',
  /** 窗口布局等纯界面状态 */
  ui: {
    /** 配色模式：对齐 Async 桌面演示图的深色体验 */
    colorMode: 'dark',
    /** 主题预设：Async 默认 */
    themePresetId: 'async',
  },
  /** 模型配置 */
  models: {
    providers: mockModelProviders.map((provider) => ({ ...provider })),
    entries: [],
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
