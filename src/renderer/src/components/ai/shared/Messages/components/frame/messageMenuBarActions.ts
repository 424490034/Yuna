// info 注册所有 Command 和 Action，提供解析/执行函数

import { ActionRegistry } from '../../actions/actionRegistry';
import type { ActionAvailabilityInput, ResolvedAction } from '../../actions/actionTypes';
import { STREAMING_DISABLED_BUTTON_IDS } from './messageMenuBarConfig';
import type { MessageMenuBarButtonId } from './messageMenuBarConfig';
import type { YuanUIMessage } from '../../../types/message';
import type { XBubbleFooterActions } from '../XBubble/XBubbleFooterActionContext';

// info 消息菜单栏操作上下文
export interface MessageMenuBarActionContext {
  actions: XBubbleFooterActions;
  message: YuanUIMessage;
  isProcessing: boolean;
  isUserMessage: boolean;
  isAssistantMessage: boolean;
  isLastMessage: boolean;
  isTranslating: boolean;
  toolbarButtonIds: ReadonlySet<MessageMenuBarButtonId>;
  hasTranslationBlocks: boolean;
  startEditingMessage?: (messageId: string) => void;
  setCopied?: (value: boolean) => void;
  // info 进入多选模式回调
  enterMultiSelectMode?: () => void;
  // info 导出 Markdown 回调
  onExportMarkdown?: (message: YuanUIMessage) => void;
  // info 导出 Markdown（含思维链）回调
  onExportMarkdownWithReasoning?: (message: YuanUIMessage) => void;
}

// info 解析后的操作类型
export type MessageMenuBarResolvedAction = ResolvedAction<MessageMenuBarActionContext>;

// info 创建 ActionRegistry 实例
const messageMenuBarActionRegistry = new ActionRegistry<MessageMenuBarActionContext>();

// info 工具栏按钮可用性辅助函数
function toolbarAvailability(
  id: MessageMenuBarButtonId,
  isVisible: (context: MessageMenuBarActionContext) => boolean = () => true,
) {
  return (context: MessageMenuBarActionContext): ActionAvailabilityInput => {
    const visible = context.toolbarButtonIds.has(id) && isVisible(context);
    return {
      visible,
      enabled: visible && !(context.isProcessing && STREAMING_DISABLED_BUTTON_IDS.has(id)),
    };
  };
}

// ========== Command 注册 ==========

// info 复制消息
messageMenuBarActionRegistry.registerCommand({
  id: 'message.copy',
  run: async (context) => {
    const { message, actions } = context;
    await navigator.clipboard?.writeText(message.content);
    actions.onCopy?.(message);
    context.setCopied?.(true);
  },
});

// info 编辑消息
messageMenuBarActionRegistry.registerCommand({
  id: 'message.edit',
  run: (context) => {
    context.startEditingMessage?.(context.message.id);
  },
});

// info 重新生成
messageMenuBarActionRegistry.registerCommand({
  id: 'message.regenerate',
  run: (context) => {
    context.actions.onRegenerate?.(context.message);
  },
});

// info 删除消息
messageMenuBarActionRegistry.registerCommand({
  id: 'message.delete',
  run: (context) => {
    context.actions.onDelete?.(context.message);
  },
});

// info 多选模式
messageMenuBarActionRegistry.registerCommand({
  id: 'message.multiSelect',
  run: (context) => {
    context.enterMultiSelectMode?.();
  },
});

// info 导出 Markdown
messageMenuBarActionRegistry.registerCommand({
  id: 'message.exportMarkdown',
  run: (context) => {
    context.onExportMarkdown?.(context.message);
  },
});

// info 导出 Markdown（含思维链）
messageMenuBarActionRegistry.registerCommand({
  id: 'message.exportMarkdownReason',
  run: (context) => {
    context.onExportMarkdownWithReasoning?.(context.message);
  },
});

// ========== Toolbar Action 注册 ==========

// info 复制按钮
messageMenuBarActionRegistry.registerAction({
  id: 'copy',
  commandId: 'message.copy',
  label: '复制',
  order: 10,
  surface: 'toolbar',
  availability: toolbarAvailability('copy', ({ actions }) => !!actions.onCopy),
});

// info 用户编辑按钮
messageMenuBarActionRegistry.registerAction({
  id: 'user-edit',
  commandId: 'message.edit',
  label: '编辑',
  order: 20,
  surface: 'toolbar',
  availability: toolbarAvailability(
    'user-edit',
    ({ isUserMessage, startEditingMessage }) => isUserMessage && !!startEditingMessage,
  ),
});

// info 助手重新生成按钮
messageMenuBarActionRegistry.registerAction({
  id: 'assistant-regenerate',
  commandId: 'message.regenerate',
  label: '重新生成',
  order: 30,
  surface: 'toolbar',
  availability: toolbarAvailability(
    'assistant-regenerate',
    ({ isAssistantMessage, actions }) => isAssistantMessage && !!actions.onRegenerate,
  ),
});

// info 删除按钮
messageMenuBarActionRegistry.registerAction({
  id: 'delete',
  commandId: 'message.delete',
  label: '删除',
  order: 40,
  surface: 'toolbar',
  danger: true,
  availability: ({ actions, isProcessing, toolbarButtonIds }) => {
    const visible = toolbarButtonIds.has('delete') && !!actions.onDelete;
    return {
      visible,
      enabled: visible && !isProcessing,
    };
  },
});

// info 导出 Markdown 按钮
messageMenuBarActionRegistry.registerAction({
  id: 'export-markdown',
  commandId: 'message.exportMarkdown',
  label: '导出',
  order: 45,
  surface: 'toolbar',
  availability: ({ onExportMarkdown, toolbarButtonIds }) => {
    const visible = toolbarButtonIds.has('export-markdown') && !!onExportMarkdown;
    return {
      visible,
      enabled: visible,
    };
  },
});

// info 更多菜单按钮
messageMenuBarActionRegistry.registerAction({
  id: 'more-menu',
  label: '更多',
  order: 50,
  surface: 'toolbar',
  availability: toolbarAvailability('more-menu'),
});

// ========== Menu Action 注册 ==========

// info 编辑菜单项
messageMenuBarActionRegistry.registerAction({
  id: 'edit',
  commandId: 'message.edit',
  label: '编辑',
  group: 'write',
  order: 10,
  surface: 'menu',
  availability: ({ isUserMessage, startEditingMessage }) =>
    isUserMessage && !!startEditingMessage,
});

// info 多选菜单项
messageMenuBarActionRegistry.registerAction({
  id: 'multi-select',
  commandId: 'message.multiSelect',
  label: '多选',
  group: 'write',
  order: 20,
  surface: 'menu',
  availability: () => true,
});

// info 导出 Markdown 菜单项
messageMenuBarActionRegistry.registerAction({
  id: 'export-markdown-menu',
  commandId: 'message.exportMarkdown',
  label: '导出 Markdown',
  group: 'export',
  order: 10,
  surface: 'menu',
  availability: ({ onExportMarkdown }) => !!onExportMarkdown,
});

// info 导出 Markdown（含思维链）菜单项
messageMenuBarActionRegistry.registerAction({
  id: 'export-markdown-reason-menu',
  commandId: 'message.exportMarkdownReason',
  label: '导出 Markdown（含思维链）',
  group: 'export',
  order: 20,
  surface: 'menu',
  availability: ({ onExportMarkdownWithReasoning }) => !!onExportMarkdownWithReasoning,
});

// ========== 解析函数 ==========

/**
 * 解析工具栏操作列表。
 */
export function resolveMessageMenuBarToolbarActions(
  context: MessageMenuBarActionContext,
): MessageMenuBarResolvedAction[] {
  return messageMenuBarActionRegistry.resolve(context, 'toolbar')
    .filter((action) => action.availability.visible);
}

/**
 * 解析菜单操作列表。
 */
export function resolveMessageMenuBarMenuActions(
  context: MessageMenuBarActionContext,
): MessageMenuBarResolvedAction[] {
  return messageMenuBarActionRegistry.resolve(context, 'menu')
    .filter((action) => action.availability.visible && (!!action.commandId || action.children.length > 0));
}

/**
 * 执行指定操作。
 */
export async function executeMessageMenuBarAction(
  actionId: string,
  context: MessageMenuBarActionContext,
): Promise<void> {
  await messageMenuBarActionRegistry.execute(actionId, context);
}