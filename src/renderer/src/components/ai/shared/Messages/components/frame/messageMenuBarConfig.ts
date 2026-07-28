// info 定义按钮 ID、scope 配置、注册表等

// info 菜单栏作用域
export type MessageMenuBarScope = 'chat' | 'session';

// info 菜单栏按钮 ID
export type MessageMenuBarButtonId =
  | 'copy'
  | 'user-edit'
  | 'assistant-regenerate'
  | 'translate'
  | 'delete'
  | 'export-markdown'
  | 'more-menu';

// info 作用域配置
export interface MessageMenuBarScopeConfig {
  buttonIds: MessageMenuBarButtonId[];
  dropdownRootAllowKeys?: string[];
}

// info 默认按钮 ID 列表
export const DEFAULT_MESSAGE_MENUBAR_BUTTON_IDS: MessageMenuBarButtonId[] = [
  'copy',
  'user-edit',
  'assistant-regenerate',
  'translate',
  'delete',
  'export-markdown',
  'more-menu',
];

// info Session 模式按钮列表（精简版）
export const SESSION_MESSAGE_MENUBAR_BUTTON_IDS: MessageMenuBarButtonId[] = [
  'copy',
  'delete',
  'export-markdown',
  'more-menu',
];

// info 流式期间禁用的按钮
export const STREAMING_DISABLED_BUTTON_IDS: ReadonlySet<MessageMenuBarButtonId> =
  new Set(['user-edit', 'delete', 'assistant-regenerate']);

// info 默认作用域
export const DEFAULT_MESSAGE_MENUBAR_SCOPE: MessageMenuBarScope = 'chat';

// info 作用域注册表
const messageMenuBarRegistry = new Map<
  MessageMenuBarScope,
  MessageMenuBarScopeConfig
>([
  ['chat', { buttonIds: [...DEFAULT_MESSAGE_MENUBAR_BUTTON_IDS] }],
  [
    'session',
    {
      buttonIds: [...SESSION_MESSAGE_MENUBAR_BUTTON_IDS],
      dropdownRootAllowKeys: ['save', 'export'],
    },
  ],
]);

/**
 * 注册 scope 配置。
 */
export function registerMessageMenuBarConfig(
  scope: MessageMenuBarScope,
  config: MessageMenuBarScopeConfig,
): void {
  messageMenuBarRegistry.set(scope, {
    buttonIds: [...config.buttonIds],
    dropdownRootAllowKeys: config.dropdownRootAllowKeys
      ? [...config.dropdownRootAllowKeys]
      : undefined,
  });
}

/**
 * 获取 scope 配置。
 */
export function getMessageMenuBarConfig(
  scope: MessageMenuBarScope,
): MessageMenuBarScopeConfig {
  const config = messageMenuBarRegistry.get(scope);
  if (config) return config;
  return messageMenuBarRegistry.get(
    DEFAULT_MESSAGE_MENUBAR_SCOPE,
  ) as MessageMenuBarScopeConfig;
}
