// info MessageMenuBar — 消息菜单栏组件
// info 使用 ActionRegistry 解析工具栏和菜单操作，渲染操作按钮

import React, { useCallback, useMemo } from 'react';
import { Actions } from '@ant-design/x';
import type { ActionsProps } from '@ant-design/x';
import {
  CopyOutlined,
  EditOutlined,
  ReloadOutlined,
  DeleteOutlined,
  EllipsisOutlined,
  ExportOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import type { YuanUIMessage } from '../../../types/message';
import type { XBubbleFooterActions } from '../XBubble/XBubbleFooterActionContext';
import { getMessageMenuBarConfig } from './messageMenuBarConfig';
import type { MessageMenuBarScope } from './messageMenuBarConfig';
import {
  resolveMessageMenuBarMenuActions,
  resolveMessageMenuBarToolbarActions,
  executeMessageMenuBarAction,
} from './messageMenuBarActions';
import type { MessageMenuBarActionContext } from './messageMenuBarActions';

// info 菜单栏容器
const MenuBarContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 时间戳
const Timestamp = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-tertiary);
  margin-left: auto;
  white-space: nowrap;
`;

// info 更多菜单图标
const MoreMenuIcon = styled(EllipsisOutlined)`
  font-size: 16px;
`;

// info MessageMenuBar Props
export interface MessageMenuBarProps {
  message: YuanUIMessage;
  actions: XBubbleFooterActions;
  isProcessing?: boolean;
  isLastMessage?: boolean;
  isTranslating?: boolean;
  hasTranslationBlocks?: boolean;
  scope?: MessageMenuBarScope;
  startEditingMessage?: (messageId: string) => void;
  // info 导出 Markdown 回调
  onExportMarkdown?: (message: YuanUIMessage) => void;
  // info 导出 Markdown（含思维链）回调
  onExportMarkdownWithReasoning?: (message: YuanUIMessage) => void;
}

// info 格式化时间戳为 HH:mm
function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// info 图标映射表
const TOOLBAR_ICON_MAP: Record<string, React.ReactNode> = {
  copy: <CopyOutlined />,
  'user-edit': <EditOutlined />,
  'assistant-regenerate': <ReloadOutlined />,
  delete: <DeleteOutlined />,
  'export-markdown': <ExportOutlined />,
  'more-menu': <MoreMenuIcon />,
};

/**
 * MessageMenuBar — 消息菜单栏组件。
 *
 * 使用 ActionRegistry 解析并渲染操作按钮。
 * 支持 Toolbar 和 Menu 两种表面。
 */
export const MessageMenuBar: React.FC<MessageMenuBarProps> = ({
  message,
  actions,
  isProcessing = false,
  isLastMessage = false,
  isTranslating = false,
  hasTranslationBlocks = false,
  scope = 'chat',
  startEditingMessage,
  onExportMarkdown,
  onExportMarkdownWithReasoning,
}) => {
  const isUserMessage = message.role === 'user';
  const isAssistantMessage = message.role === 'assistant';
  const timeStr = useMemo(
    () => formatTimestamp(message.createdAt),
    [message.createdAt],
  );

  // info 获取 scope 配置
  const scopeConfig = useMemo(() => getMessageMenuBarConfig(scope), [scope]);

  // info 构建 ActionContext
  const actionContext = useMemo<MessageMenuBarActionContext>(
    () => ({
      actions,
      message,
      isProcessing,
      isUserMessage,
      isAssistantMessage,
      isLastMessage,
      isTranslating,
      toolbarButtonIds: new Set(scopeConfig.buttonIds),
      hasTranslationBlocks,
      startEditingMessage,
      setCopied: () => {},
      onExportMarkdown,
      onExportMarkdownWithReasoning,
    }),
    [
      actions,
      message,
      isProcessing,
      isUserMessage,
      isAssistantMessage,
      isLastMessage,
      isTranslating,
      scopeConfig.buttonIds,
      hasTranslationBlocks,
      startEditingMessage,
      onExportMarkdown,
      onExportMarkdownWithReasoning,
    ],
  );

  // info 解析工具栏操作
  const toolbarActions = useMemo(
    () => resolveMessageMenuBarToolbarActions(actionContext),
    [actionContext],
  );

  // info 解析菜单操作
  const menuActions = useMemo(
    () => resolveMessageMenuBarMenuActions(actionContext),
    [actionContext],
  );

  // info 构建 Actions 组件 items
  const items = useMemo<ActionsProps['items'][number][]>(() => {
    const result: ActionsProps['items'][number][] = [];

    for (const action of toolbarActions) {
      if (action.id === 'more-menu') {
        // info 更多菜单按钮 — 如果有菜单项则渲染
        if (menuActions.length > 0) {
          result.push({
            key: 'more-menu',
            icon: <MoreMenuIcon />,
            label: '更多',
            subItems: menuActions.map((menuAction) => ({
              key: menuAction.id,
              label: menuAction.label,
            })),
          });
        }
        continue;
      }

      result.push({
        key: action.id,
        icon: TOOLBAR_ICON_MAP[action.id],
        label: action.label,
        danger: action.danger,
      });
    }

    return result;
  }, [toolbarActions, menuActions]);

  // info 操作点击处理
  const handleClick = useCallback(
    (info: { key: string }) => {
      const { key } = info;

      // info 检查是否为菜单子项
      const menuAction = menuActions.find((a) => a.id === key);
      if (menuAction) {
        executeMessageMenuBarAction(key, actionContext);
        return;
      }

      // info 执行工具栏操作
      executeMessageMenuBarAction(key, actionContext);
    },
    [menuActions, actionContext],
  );

  return (
    <MenuBarContainer>
      <Actions items={items} onClick={handleClick} />
      {timeStr && <Timestamp>{timeStr}</Timestamp>}
    </MenuBarContainer>
  );
};
