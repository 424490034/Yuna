// info XBubble 底部组件 — Actions 操作按钮（复制/目录/重新生成/编辑/删除 + 自定义操作项）
import React, { useMemo, useCallback } from 'react';
// Actions 操作栏组件
import { Actions } from '@ant-design/x';
// Actions 组件 Props 类型（用于派生 ActionType）
import type { ActionsProps } from '@ant-design/x';
// Ant Design 图标
import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  ReloadOutlined,
  PauseCircleOutlined,
  ExportOutlined,
} from '@ant-design/icons';
// 消息类型
import type { YuanUIMessage } from '../../../types/message';
// info 自定义操作项类型
import type { XBubbleExtraAction } from './XBubble.types';
// 兄弟消息导航器组件
import { SiblingNavigator } from '../SiblingNavigator/SiblingNavigator';
// 横向滚动容器 — Actions 按钮溢出处理
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';
// 样式组件
import {
  FooterContainer,
  FooterActions,
  FooterTimestamp,
} from './XBubble.styles';
// info 操作回调 Context — 替代 props 传递
import { useXBubbleFooterActions } from './XBubbleFooterActionContext';

// info 从 ActionsProps 派生操作项类型
type ActionType = ActionsProps['items'][number];

// info Actions 点击回调信息
interface ActionClickInfo {
  // info 操作项 key
  key: string;
}

// info XBubbleFooter Props 定义
interface XBubbleFooterProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 是否为最后一条 assistant 消息（控制 Actions 是否常显）
  isLastAssistant?: boolean;
  // info 外部自定义操作项
  extraActions?: XBubbleExtraAction[];
  // info 新建分支回调（透传给 SiblingNavigator，传递 messageId）
  onNewBranch?: (messageId: string) => void;
  /** 导出单条消息为 Markdown */
  onExportMarkdown?: (message: YuanUIMessage) => void;
  /** 导出单条消息为 Markdown（含思维链） */
  onExportMarkdownWithReasoning?: (message: YuanUIMessage) => void;
}

// info 格式化时间戳为 HH:mm 字符串
function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// info XBubbleFooter 组件 — 渲染操作按钮列表 + 时间戳
// info 操作回调通过 XBubbleFooterActionContext 获取，不再通过 props 传递
export const XBubbleFooter: React.FC<XBubbleFooterProps> = ({
  message,
  isLastAssistant = false,
  extraActions,
  onNewBranch,
  onExportMarkdown,
  onExportMarkdownWithReasoning,
}) => {
  // info 从 Context 获取所有操作回调
  const contextActions = useXBubbleFooterActions();
  // info 格式化时间戳
  const timeStr = useMemo(
    () => formatTimestamp(message.createdAt),
    [message.createdAt],
  );
  // info 构建操作项列表 — 根据角色区分可用操作
  const items = useMemo<ActionType[]>(() => {
    const actionItems: ActionType[] = [];

    // info 复制操作 — 所有角色共用，常规操作项（不使用 actionRender 以保证 onClick 触发）
    actionItems.push({
      key: 'copy',
      icon: <CopyOutlined />,
      label: '复制',
    });

    // info 导出操作 — 根据回调有无控制显隐
    if (onExportMarkdown) {
      actionItems.push({
        key: 'export',
        icon: <ExportOutlined />,
        label: '导出',
      });
    }
    if (onExportMarkdownWithReasoning) {
      actionItems.push({
        key: 'export_with_reasoning',
        icon: <ExportOutlined />,
        label: '导出（含思维链）',
      });
    }

    // info assistant 特有操作 — 重新生成 + 暂停
    if (message.role === 'assistant') {
      actionItems.push({
        key: 'regenerate',
        icon: <ReloadOutlined />,
        label: '重新生成',
      });
      actionItems.push({
        key: 'pause',
        icon: <PauseCircleOutlined />,
        label: '暂停',
      });
    }

    // info user 特有操作 — 编辑
    if (message.role === 'user') {
      actionItems.push({
        key: 'edit',
        icon: <EditOutlined />,
        label: '编辑',
      });
    }

    // info 删除操作 — 所有角色共用，标记为危险操作
    actionItems.push({
      key: 'delete',
      icon: <DeleteOutlined />,
      label: '删除',
      danger: true,
    });

    // info 追加外部自定义操作项
    if (extraActions) {
      for (const action of extraActions) {
        actionItems.push({
          key: action.key,
          icon: action.icon,
          label: action.label,
          danger: action.danger,
        });
      }
    }

    return actionItems;
  }, [message.role, extraActions, onExportMarkdown, onExportMarkdownWithReasoning]);

  // info 处理操作按钮点击 — 根据 key 路由到对应回调
  const handleClick = useCallback(
    (info: ActionClickInfo) => {
      switch (info.key) {
        case 'copy':
          // info 执行剪贴板复制 + 触发外部回调
          navigator.clipboard?.writeText(message.content);
          contextActions.onCopy?.(message);
          break;
        case 'regenerate':
          contextActions.onRegenerate?.(message);
          break;
        case 'edit':
          contextActions.onEdit?.(message);
          break;
        case 'delete':
          contextActions.onDelete?.(message);
          break;
        case 'pause':
          contextActions.onPause?.(message);
          break;
        case 'export':
          // info 导出单条消息为 Markdown
          onExportMarkdown?.(message);
          break;
        case 'export_with_reasoning':
          // info 导出单条消息为 Markdown（含思维链）
          onExportMarkdownWithReasoning?.(message);
          break;
        default:
          // info 非内置 key — 路由到自定义操作回调
          contextActions.onCustomAction?.(info.key, message);
          break;
      }
    },
    [message, contextActions, onExportMarkdown, onExportMarkdownWithReasoning],
  );

  return (
    <FooterContainer>
      {/* info 兄弟消息导航器（仅当消息有兄弟时渲染） */}
      <SiblingNavigator message={message} onNewBranch={onNewBranch} />
      {/* info Actions 操作按钮组 — hover 显隐 + 横向滚动溢出处理 */}
      <FooterActions $alwaysVisible={isLastAssistant}>
        <HorizontalScrollContainer>
          <Actions items={items} onClick={handleClick} />
        </HorizontalScrollContainer>
      </FooterActions>
      {/* info 时间戳 — 显示在操作按钮右侧 */}
      {timeStr && <FooterTimestamp>{timeStr}</FooterTimestamp>}
    </FooterContainer>
  );
};
